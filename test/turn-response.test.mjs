import test from 'node:test';
import assert from 'node:assert/strict';
import { BikePhysics, TURN_RESPONSE_WEIGHT } from '../src/game/physics.js';
import { SURFACE } from '../src/game/track.js';

const STEP = 1 / 120;
const SAMPLE_300_MS = 36;
const straight = {
  N: 100, ds: 4, length: 400, corners: [], pit: null,
  k: new Float32Array(100), lineSpeed: new Float32Array(100).fill(40),
  pose(_s, _d, out) { return Object.assign(out, { x: 0, z: 0, heading: 0, i: 0 }); },
  locate(_x, _z, _i, out) { return Object.assign(out, { i: 0, s: 0, d: 0, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 100; },
};

function bike(classId, speed) {
  const p = new BikePhysics(straight, classId);
  p.assist = false; // ukur pegas fisika tanpa bantuan arah untuk keyboard
  p.auto = false;
  p.v = speed;
  p.gear = 3;
  p.rpm = p.gearRpm(3);
  return p;
}

function trace(p, frames, steer, speed) {
  const samples = [];
  let maxAngleStep = 0;
  let maxRateStep = 0;
  let maxYawStep = 0;
  for (let i = 0; i < frames; i++) {
    const prevLean = p.lean, prevRate = p.leanRate, prevYaw = p.yawRate;
    p.step(STEP, { steer, throttle: 0.25, brake: 0, rearBrake: 0 });
    p.v = speed; // pisahkan respons roll dari akselerasi dan hambatan angin
    maxAngleStep = Math.max(maxAngleStep, Math.abs(p.lean - prevLean));
    maxRateStep = Math.max(maxRateStep, Math.abs(p.leanRate - prevRate));
    maxYawStep = Math.max(maxYawStep, Math.abs(p.yawRate - prevYaw));
    samples.push({ lean: p.lean, rate: p.leanRate });
  }
  return { samples, maxAngleStep, maxRateStep, maxYawStep };
}

// Nilai referensi sebelum uji rasa (TURN_RESPONSE_WEIGHT = 1), diukur pada 42 m/s
// untuk GP/Moto2 dan 28 m/s untuk Moto3. Pertahankan agar efeknya bisa dibandingkan
// dan setelan lama bisa dipulihkan cukup dengan mengganti bobot menjadi 1.
const BEFORE = {
  motogp: { turn: 0.4225, release: 0.5517, reverse: 0.4437, settled: 1.1086 },
  moto2: { turn: 0.4027, release: 0.5258, reverse: 0.4046, settled: 1.0567 },
  moto3: { turn: 0.4015, release: 0.4782, reverse: 0.3504, settled: 1.0047 },
};

test('setelan percobaan sedikit menambah inersia dari lurus, pick-up, dan chicane tanpa patah atau lambat berlebihan', () => {
  assert.ok(TURN_RESPONSE_WEIGHT >= 1 && TURN_RESPONSE_WEIGHT <= 1.05,
    'bobot uji rasa harus ringan; 1 mengembalikan respons lama');
  const extra = TURN_RESPONSE_WEIGHT - 1;
  for (const classId of ['motogp', 'moto2', 'moto3']) {
    const speed = classId === 'moto3' ? 28 : 42;
    const p = bike(classId, speed);
    const turn = trace(p, 240, 1, speed);
    const release = trace(p, 180, 0, speed);
    const q = bike(classId, speed);
    trace(q, 240, 1, speed);
    const reverse = trace(q, 180, -1, speed);
    const old = BEFORE[classId];
    const at300 = (phase) => phase.samples[SAMPLE_300_MS - 1].lean;

    assert.ok(at300(turn) <= old.turn - 0.4 * extra + 0.003,
      `${classId}: dari tegak ke rebah sedikit lebih bertahap`);
    assert.ok(at300(release) >= old.release + 0.3 * extra - 0.003,
      `${classId}: melepas setir tidak langsung menegakkan motor`);
    assert.ok(at300(reverse) >= old.reverse + 0.24 * extra - 0.003,
      `${classId}: berganti sisi butuh waktu, bukan snap ke arah sebaliknya`);
    assert.ok(at300(turn) > old.turn - 0.07,
      `${classId}: pembalap masih bisa mengoreksi racing line`);
    assert.ok(Math.abs(turn.samples.at(-1).lean - old.settled) < 0.008,
      `${classId}: target rebah puncak tidak berubah`);
    assert.ok(Math.abs(reverse.samples.at(-1).lean + old.settled) < 0.012,
      `${classId}: target rebah kedua tetap tercapai`);
    const crossed = reverse.samples.findIndex((s) => s.lean < 0);
    assert.ok(crossed >= 0 && (crossed + 1) * STEP < 0.49,
      `${classId}: perpindahan sisi tetap cepat untuk chicane`);
    assert.ok(release.samples.at(-1).lean >= -0.001 && release.samples.at(-1).lean < 0.005,
      `${classId}: motor kembali tegak tanpa overshoot`);
    for (const phase of [turn, release, reverse]) {
      assert.ok(phase.maxAngleStep < 0.03, `${classId}: sudut roll tidak meloncat per frame`);
      assert.ok(phase.maxRateStep < 0.23, `${classId}: percepatan roll tidak meloncat per frame`);
      assert.ok(phase.maxYawStep < 0.025, `${classId}: yaw tidak tersentak per frame`);
    }
  }
});
