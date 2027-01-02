import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/game/input.js';
import { BikePhysics } from '../src/game/physics.js';
import { SURFACE } from '../src/game/track.js';

const track = {
  N: 1200, ds: 5, length: 6000, corners: [], pit: null,
  k: new Float32Array(1200), lineSpeed: new Float32Array(1200).fill(90),
  pose(s, d, out) { return Object.assign(out, { x: d, z: s, heading: 0, i: 0 }); },
  locate(x, z, _hint, out) { return Object.assign(out, { i: 0, s: z, d: x, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 10000; },
};

test('satu rem sentuh menggerakkan kedua roda; S dan Spasi di keyboard tetap terpisah', () => {
  const saved = globalThis.window;
  globalThis.window = new EventTarget();
  const input = new Input(() => {}, () => 'running');
  try {
    input.setTouch('brake', true);
    input.setTouch('left', true);
    assert.deepEqual([input.read().brake, input.read().rearBrake, input.read().touchBrake, input.read().steer],
      [1, 1, true, -1]);
    input.setTouch('brake', false);
    assert.deepEqual([input.read().brake, input.read().rearBrake, input.read().touchBrake], [0, 0, false]);

    input.setTouchAnalog('brake', 0.45);
    assert.deepEqual([input.read().brake, input.read().rearBrake, input.read().touchBrake],
      [0.45, 0.45, true], 'slider tetap analog, dua poros mengikuti tekanan yang sama');
    input.setTouchAnalog('brake', 0);
    input.setTouchAnalog('throttle', 0.65);
    assert.deepEqual([input.read().brake, input.read().rearBrake, input.read().throttle],
      [0, 0, 0.65], 'peralihan pedal ke gas membersihkan rem tanpa menimpa gas');

    const key = (type, code) => {
      const e = new Event(type, { cancelable: true });
      Object.defineProperty(e, 'code', { value: code });
      window.dispatchEvent(e);
    };
    key('keydown', 'KeyS');
    assert.deepEqual([input.read().brake, input.read().rearBrake, input.read().touchBrake],
      [1, 0, false], 'keyboard S hanya rem depan');
    key('keyup', 'KeyS');
    key('keydown', 'Space');
    assert.deepEqual([input.read().brake, input.read().rearBrake, input.read().touchBrake],
      [0, 1, false], 'keyboard Spasi hanya rem belakang');
    input.clear();
    assert.deepEqual([input.read().brake, input.read().rearBrake, input.read().touchBrake, input.read().throttle],
      [0, 0, false, 0], 'blur/jeda melepas rem gabungan dan slider');
  } finally {
    input.dispose();
    globalThis.window = saved;
  }
});

function stop(classId, speed, input) {
  const p = new BikePhysics(track, classId);
  p.v = speed / 3.6;
  p.gear = classId === 'moto3' ? 3 : 4;
  p.rpm = p.gearRpm(p.gear);
  let ticks = 0, maxSpeedStep = 0, lastSpeed = p.v, maxSlide = 0;
  while (p.v > 0.15 && ticks++ < 1200) {
    p.step(1 / 120, { steer: 0, throttle: 0, ...input });
    maxSpeedStep = Math.max(maxSpeedStep, Math.abs(lastSpeed - p.v));
    lastSpeed = p.v;
    maxSlide = Math.max(maxSlide, p.rearSlide);
  }
  assert.ok(p.v <= 0.15, `${classId} harus berhenti`);
  return { meters: p.loc.s, seconds: ticks / 120, maxSpeedStep, maxSlide };
}

test('rem gabungan mobile berhenti nyata lebih dekat daripada kedua rem lama, tanpa mengunci roda', () => {
  for (const [classId, speed] of [['motogp', 180], ['moto2', 180], ['moto3', 160]]) {
    const front = stop(classId, speed, { brake: 1, rearBrake: 0 });
    const both = stop(classId, speed, { brake: 1, rearBrake: 1 });
    const touch = stop(classId, speed, { brake: 1, rearBrake: 1, touchBrake: true });
    assert.ok(both.meters < front.meters, `${classId}: rem belakang memang menambah daya sedikit`);
    assert.ok(touch.meters < both.meters * 0.88,
      `${classId}: tambahan daya depan diperlukan; ${touch.meters.toFixed(1)}m vs ${both.meters.toFixed(1)}m`);
    assert.ok(touch.maxSpeedStep < 0.18 && touch.maxSlide <= both.maxSlide + 0.02,
      `${classId}: grip tetap membatasi rem; tidak teleport atau menambah selip di atas kombinasi lama`);
    assert.deepEqual(stop(classId, speed, { brake: 1, rearBrake: 0, touchBrake: false }), front,
      `${classId}: desktop/AI tanpa flag tidak berubah`);
  }
});
