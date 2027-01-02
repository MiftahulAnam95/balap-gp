import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/game/input.js';
import { sliderValueFromY } from '../src/game/analogControl.js';
import { BikePhysics } from '../src/game/physics.js';
import { SURFACE } from '../src/game/track.js';

const track = {
  N: 1200, ds: 5, length: 6000, corners: [], pit: null,
  k: new Float32Array(1200), lineSpeed: new Float32Array(1200).fill(90),
  pose(s, d, out) { return Object.assign(out, { x: d, z: s, heading: 0, i: 0 }); },
  locate(x, z, _hint, out) { return Object.assign(out, { i: 0, s: z, d: x, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 10000; },
};

test('slider menyalurkan angka gas/rem independen ke physics, keyboard tetap biner', () => {
  const saved = globalThis.window;
  globalThis.window = new EventTarget();
  const input = new Input(() => {}, () => 'running');
  try {
    input.setTouchAnalog('throttle', 0.38);
    input.setTouchAnalog('brake', 0.64);
    assert.deepEqual([input.read().throttle, input.read().brake], [0.38, 0.64]);
    const partial = new BikePhysics(track), full = new BikePhysics(track);
    for (let i = 0; i < 60; i++) {
      partial.step(1 / 120, input.read());
      full.step(1 / 120, { ...input.read(), throttle: 1, brake: 1 });
    }
    assert.ok(partial.throttle > 0.2 && partial.throttle < full.throttle);
    assert.ok(partial.brakeF > 0.4 && partial.brakeF < full.brakeF);
    input.setTouchAnalog('brake', 0);
    assert.equal(input.read().throttle, 0.38, 'melepas rem tidak mengurangi gas');
    input.setTouch('rearBrake', true);
    input.setTouch('throttle', true);
    assert.deepEqual([input.read().throttle, input.read().rearBrake], [1, 1]);
    input.setTouch('throttle', false);
    assert.equal(input.read().throttle, 0.38, 'slider kembali bekerja sesudah tombol dilepas');
    const key = new Event('keydown', { cancelable: true });
    Object.defineProperty(key, 'code', { value: 'KeyS' });
    Object.defineProperty(key, 'repeat', { value: false });
    window.dispatchEvent(key);
    assert.equal(input.read().brake, 1, 'rem keyboard tetap penuh');
    input.setTouchAnalog('brake', NaN);
    input.setTouchAnalog('throttle', 3);
    assert.deepEqual([input.read().brake, input.read().throttle], [1, 1], 'angka tidak valid dibatasi');
    input.clear();
    assert.deepEqual([input.read().brake, input.read().throttle, input.read().rearBrake], [0, 0, 0],
      'jeda/blur/ganti kontrol membersihkan semua input');
  } finally {
    input.dispose();
    globalThis.window = saved;
  }
});

test('posisi jari dipetakan mulus bawah ke atas, tidak memakai sensor gesture kamera', () => {
  assert.equal(sliderValueFromY(180, 100, 80), 0);
  assert.equal(sliderValueFromY(140, 100, 80), 0.5);
  assert.equal(sliderValueFromY(100, 100, 80), 1);
  assert.equal(sliderValueFromY(210, 100, 80), 0);
  assert.equal(sliderValueFromY(60, 100, 80), 1);
  assert.equal(sliderValueFromY(NaN, 100, 80), 0);
});
