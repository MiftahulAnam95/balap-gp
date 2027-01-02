import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/game/input.js';
import { driveSliderValueFromY, steeringSliderValueFromX } from '../src/game/analogControl.js';
import { BikePhysics } from '../src/game/physics.js';
import { SURFACE } from '../src/game/track.js';

const track = {
  N: 1200, ds: 5, length: 6000, corners: [], pit: null,
  k: new Float32Array(1200), lineSpeed: new Float32Array(1200).fill(90),
  pose(s, d, out) { return Object.assign(out, { x: d, z: s, heading: 0, i: 0 }); },
  locate(x, z, _hint, out) { return Object.assign(out, { i: 0, s: z, d: x, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 10000; },
};

test('kanal analog mengendalikan fisika tanpa mengubah tombol keyboard dan rem sentuh kedua roda', () => {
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
    assert.equal(input.read().throttle, 0.38, 'membersihkan kanal rem tidak mengurangi gas');
    input.setTouch('rearBrake', true);
    input.setTouch('throttle', true);
    assert.deepEqual([input.read().throttle, input.read().rearBrake], [1, 1]);
    input.setTouch('throttle', false);
    assert.equal(input.read().throttle, 0.38, 'kanal analog kembali bekerja sesudah tombol dilepas');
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

test('slider belok horizontal dan satu pedal vertikal punya pusat netral dan batas simetris', () => {
  const steer = (x) => steeringSliderValueFromX(x, 20, 160);
  const pedal = (y) => driveSliderValueFromY(y, 100, 120);
  assert.equal(steer(100), 0);
  assert.equal(steer(104), 0, 'dead zone mencegah motor membelok tanpa sengaja');
  assert.equal(steer(20), -1);
  assert.equal(steer(180), 1);
  assert.ok(steer(70) < -0.3 && steer(130) > 0.3);
  assert.equal(steer(100 - 30), -steer(100 + 30));
  assert.equal(pedal(100), 1, 'ke atas = gas');
  assert.equal(pedal(160), 0, 'tengah = netral');
  assert.equal(pedal(164), 0, 'dead zone tidak mengerem di dekat tengah');
  assert.equal(pedal(220), -1, 'ke bawah = rem');
  assert.equal(pedal(160 - 30), -pedal(160 + 30));
  for (const point of [-999, 999]) {
    assert.ok(Math.abs(steer(point)) <= 1 && Math.abs(pedal(point)) <= 1);
  }
  assert.equal(steeringSliderValueFromX(NaN, 20, 160), 0);
  assert.equal(driveSliderValueFromY(NaN, 100, 120), 0);
  assert.equal(steeringSliderValueFromX(80, 20, 0), 0);
  assert.equal(driveSliderValueFromY(150, 100, -1), 0);
});

test('slider gabungan tidak memberi gas dan rem bersama; belok/wheelie tetap independen dan blur melepasnya', () => {
  const saved = globalThis.window;
  globalThis.window = new EventTarget();
  const input = new Input(() => {}, () => 'running');
  const pedal = (y) => {
    const value = driveSliderValueFromY(y, 100, 120);
    input.setTouchAnalog('throttle', Math.max(0, value));
    input.setTouchAnalog('brake', Math.max(0, -value));
    return input.read();
  };
  try {
    input.setTouchStick(steeringSliderValueFromX(132, 20, 160), 0);
    assert.ok(input.read().steer > 0.4, 'belok kontinu tidak menjadi tombol digital');
    let state = pedal(125);
    assert.ok(state.throttle > 0.5 && state.brake === 0 && state.rearBrake === 0);
    state = pedal(160);
    assert.deepEqual([state.throttle, state.brake, state.rearBrake], [0, 0, 0]);
    state = pedal(198);
    assert.ok(state.throttle === 0 && state.brake > 0.5 && state.rearBrake === state.brake,
      'satu pedal rem memberi tekanan pada kedua roda');
    // Tombol wheelie terpisah tetap bisa ditahan sambil gas dan belok.
    input.setTouch('wheelie', true);
    state = pedal(120);
    assert.ok(state.throttle > 0.5 && state.wheelie === 1 && state.steer > 0.4);
    // Slider yang terfokus tidak boleh disalip tombol ArrowLeft/Right global.
    input.down({ code: 'ArrowLeft', target: { getAttribute: () => 'slider' }, repeat: false, preventDefault() {} });
    assert.ok(input.read().steer > 0.4);
    assert.equal(input.keys.size, 0);
    window.dispatchEvent(new Event('blur'));
    assert.deepEqual([input.read().throttle, input.read().brake, input.read().steer, input.read().wheelie],
      [0, 0, 0, 0], 'keluar fokus tidak meninggalkan input gas/rem/setir/wheelie');
  } finally {
    input.dispose();
    globalThis.window = saved;
  }
});
