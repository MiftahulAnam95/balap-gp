import test from 'node:test';
import assert from 'node:assert/strict';
import { BikePhysics } from '../src/game/physics.js';
import { SURFACE } from '../src/game/track.js';
import { stepVisualLean } from '../src/game/steerPresentation.js';

const STEP = 1 / 120;
const straight = {
  N: 1200, ds: 5, length: 6000, corners: [], pit: null,
  k: new Float32Array(1200), lineSpeed: new Float32Array(1200).fill(90),
  pose(s, d, out) { return Object.assign(out, { x: d, z: s, heading: 0, i: 0 }); },
  locate(x, z, _hint, out) { return Object.assign(out, { i: 0, s: z, d: x, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 10000; },
};

// Implementasi sebelum pegas, untuk membandingkan transisi di atas *fisika
// yang sama*, bukan membandingkan dua versi handling berbeda.
function previousLean(current, target, dt) {
  const magnitude = Math.max(Math.abs(current), Math.abs(target));
  const t = Math.max(0, Math.min(1, (magnitude - 0.09) / 0.24));
  const gap = Math.max(0, Math.min(1, (Math.abs(target - current) - 0.04) / 0.12));
  const rate = 6 + 16 * t * t * (3 - 2 * t) + 40 * gap * gap * (3 - 2 * gap);
  return target + (current - target) * Math.exp(-rate * dt);
}

function trace(classId, speed, from, to, fps) {
  const p = new BikePhysics(straight, classId);
  p.assist = false;
  p.auto = false;
  p.v = speed;
  p.gear = 3;
  p.rpm = p.gearRpm(3);
  const pose = { visualLean: 0, visualLeanVelocity: 0, visualLeanTarget: 0 };
  const result = [];
  let old = 0, frame = 0;
  for (let i = -(from ? 180 : 60); i < 210; i++) {
    p.step(STEP, { steer: i < 0 ? from : to, throttle: 0.25, brake: 0, rearBrake: 0 });
    p.v = speed; // ukur roll saja; kecepatan mesin/akselerasi tidak diuji atau diubah
    if (++frame % (120 / fps) !== 0) continue;
    const angle = stepVisualLean(pose, p.lean, 1 / fps);
    old = previousLean(old, p.lean, 1 / fps);
    if (i >= 0) result.push({ time: (i + 1) * STEP, angle, old, physical: p.lean,
      velocity: pose.visualLeanVelocity, yaw: p.yawRate });
  }
  return result;
}

const at = (samples, time) => samples.find((s) => s.time >= time - 1e-9);
const peakAcceleration = (samples, key) => Math.max(...samples.slice(3).map((s, j) => {
  const i = j + 3, dt = s.time - samples[i - 1].time;
  return Math.abs((s[key] - 2 * samples[i - 1][key] + samples[i - 2][key]) / dt ** 2);
}));
const modes = [
  ['tegak → kanan', 0, 1, 'entry'], ['tegak → kiri', 0, -1, 'entry'],
  ['kanan → tegak', 1, 0, 'exit'], ['kiri → tegak', -1, 0, 'exit'],
  ['kanan → kiri', 1, -1, 'reverse'], ['kiri → kanan', -1, 1, 'reverse'],
];

for (const [classId, speed] of [['motogp', 42], ['moto2', 42], ['moto3', 28]]) {
  for (const [name, from, to, mode] of modes) {
    test(`${classId} ${name}: lean lebih bertahap dari sebelumnya, tanpa mengubah yaw (30/60/120 Hz)`, () => {
      const results = new Map();
      for (const fps of [30, 60, 120]) {
        const samples = trace(classId, speed, from, to, fps);
        results.set(fps, samples);
        // Pada awal turn-in kedua kurva masih dekat nol; bandingkan 0,4 dtk
        // saat keduanya benar-benar sedang membangun lean, bukan hasil snap.
        const middle = at(samples, mode === 'entry' ? 0.4 : 0.3);
        const firstSide = Math.sign(from || to);
        const former = middle.old * firstSide, present = middle.angle * firstSide;
        if (mode === 'entry') {
          assert.ok(present < former - 0.009 && present > former - 0.08,
            `${fps} Hz: masuk tikungan sedikit lebih gradual (${present.toFixed(3)} vs ${former.toFixed(3)})`);
          assert.ok(at(samples, 0.6).angle * firstSide > 0.75, 'belokan panjang tetap responsif');
        } else {
          assert.ok(present > former + 0.008 && present < former + 0.08,
            `${fps} Hz: ${mode} sedikit lebih bermomentum (${present.toFixed(3)} vs ${former.toFixed(3)})`);
          if (mode === 'exit') {
            assert.ok(Math.abs(at(samples, 1).angle) < 0.05, 'motor akhirnya tegak');
            assert.ok(samples.every((s) => s.angle * firstSide > -0.002),
              'saat setir dilepas motor tidak rebah ke sisi berlawanan');
          } else {
            const crossed = samples.find((s) => s.angle * firstSide <= 0);
            assert.ok(crossed && crossed.time >= 0.43 && crossed.time <= 0.55,
              `perpindahan sisi lewat tegak, bukan snap (${crossed?.time})`);
            assert.ok(at(samples, 0.6).angle * to > 0.25,
              'lean di sisi berikutnya mulai terbentuk tanpa lamban');
          }
        }
        const maxGap = Math.max(...samples.map((s) => Math.abs(s.physical - s.angle)));
        assert.ok(maxGap < 0.095, `${fps} Hz: siluet tetap dekat lean yang menghasilkan yaw (${maxGap.toFixed(3)} rad)`);
        const maxSpeed = Math.max(...samples.map((s) => Math.abs(s.velocity)));
        assert.ok(maxSpeed < 3.4, `${fps} Hz: laju sudut tidak meledak (${maxSpeed.toFixed(2)} rad/dtk)`);
        const before = peakAcceleration(samples, 'old');
        const after = peakAcceleration(samples, 'angle');
        assert.ok(after < before * 0.8,
          `${fps} Hz: perubahan laju sudut lebih halus (${after.toFixed(1)} vs ${before.toFixed(1)} rad/dtk²)`);
      }
      for (const time of [0.2, 0.3, 0.5, 0.8, 1]) {
        const angles = [...results.values()].map((samples) => at(samples, time).angle);
        assert.ok(Math.max(...angles) - Math.min(...angles) < 0.018,
          `${time} dtk: lean konsisten pada 30/60/120 Hz (${angles.map((a) => a.toFixed(3))})`);
      }
    });
  }
}
