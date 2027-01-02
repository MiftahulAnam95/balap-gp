import test from 'node:test';
import assert from 'node:assert/strict';
import { BikePhysics } from '../src/game/physics.js';
import { syncRollPose } from '../src/game/bikeRollPose.js';
import { stepVisualLean } from '../src/game/steerPresentation.js';
import { SURFACE } from '../src/game/track.js';

const DT = 1 / 120;
const straight = {
  N: 1200, ds: 5, length: 6000, corners: [], pit: null,
  k: new Float32Array(1200), lineSpeed: new Float32Array(1200).fill(90),
  pose(s, d, out) { return Object.assign(out, { x: d, z: s, heading: 0, i: 0 }); },
  locate(x, z, _hint, out) { return Object.assign(out, { i: 0, s: z, d: x, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 10000; },
};
const control = (steer, throttle = 0.3) => ({ steer, throttle, brake: 0, rearBrake: 0 });

function bike(speed) {
  const p = new BikePhysics(straight);
  p.assist = false;
  p.auto = false;
  p.v = speed;
  p.gear = 3;
  p.rpm = p.gearRpm(3);
  return p;
}

function trace(p, steer, steps, speed = p.v) {
  const samples = [];
  for (let i = 0; i < steps; i++) {
    p.step(DT, control(steer));
    p.v = speed; // isolasi respons roll/yaw, bukan perubahan kecepatan mesin
    samples.push({ lean: p.lean, rate: p.leanRate, yaw: p.yawRate, steer: p.steer });
  }
  return samples;
}

for (const [name, sign] of [['kanan', 1], ['kiri', -1]]) {
  test(`lurus ke tikungan ${name}: roll dan yaw fisik bertumbuh tanpa lonjakan`, () => {
    const p = bike(42);
    trace(p, 0, 60);
    const samples = trace(p, sign, 132);
    const angle = (i) => samples[i].lean * sign;
    assert.ok(angle(11) > 0 && angle(11) < 0.09);
    assert.ok(angle(35) > angle(11) + 0.22 && angle(35) < 0.55);
    assert.ok(angle(95) > angle(35) + 0.3 && angle(95) < 1.12);
    assert.ok(samples[35].yaw * sign > 0 && samples[95].yaw * sign > samples[35].yaw * sign);
    assert.ok(Math.max(...samples.slice(1).map((s, i) => Math.abs(s.lean - samples[i].lean))) < 0.03);
  });

  test(`tikungan ${name} ke tegak: momentum hilang bertahap, tanpa balik tanda`, () => {
    const p = bike(42);
    trace(p, sign, 180);
    const initial = Math.abs(p.lean);
    const samples = trace(p, 0, 150);
    assert.ok(Math.abs(samples[11].lean) > initial * 0.8, 'belum snap ke tegak dalam 0,1 dtk');
    assert.ok(Math.abs(samples[35].lean) < Math.abs(samples[11].lean) - 0.2);
    assert.ok(Math.abs(samples[120].lean) < 0.03, 'motor akhirnya tegak');
    assert.ok(samples.every((s) => s.lean * sign >= -0.01), 'tidak rebah ke sisi lain saat dilepas');
    assert.ok(Math.abs(samples[120].yaw) < 0.02, 'arah gerak ikut kembali lurus');
  });
}

for (const speed of [7, 42, 75]) for (const [name, sign] of [['kiri ke kanan', 1], ['kanan ke kiri', -1]]) {
  test(`direction change ${name} pada ${speed} m/s melewati tegak dengan inersia roll`, () => {
    const p = bike(speed);
    trace(p, -sign, 180);
    const samples = trace(p, sign, 150);
    const crossed = samples.findIndex((s) => s.lean * sign >= 0);
    assert.ok(crossed >= 32 && crossed < 68, `transisi lewat tegak setelah ${crossed} tick`);
    assert.ok(samples[crossed - 1].lean * sign < 0 && samples[crossed].lean * sign >= 0);
    assert.ok(Math.abs(samples[crossed].lean - samples[crossed - 1].lean) < 0.03, 'tidak teleport antar sisi');
    assert.ok(samples[0].rate * sign > -0.05, 'kecepatan sudut tetap kontinu tepat saat tombol dibalik');
    assert.ok(samples[120].lean * sign > (speed === 7 ? 0.6 : 1), 'lean berikutnya benar-benar tercapai');
    assert.ok(samples[120].yaw * sign > 0, 'arah lintasan mengikuti rebah baru');
    if (speed >= 42) {
      // Plateau laju roll yang dijepit keras membalik percepatan dalam satu tick;
      // batasi jerk sudut agar perpindahan arah tidak terlihat patah pada 30 Hz.
      const accel = samples.map((s, i) => i ? (s.rate - samples[i - 1].rate) / DT : 0);
      const jerk = Math.max(...accel.slice(5).map((a, i) => Math.abs((a - accel[i + 4]) / DT)));
      assert.ok(jerk < 550, `percepatan roll halus saat melewati batas laju (${jerk.toFixed(0)} rad/s³)`);
    }
  });
}

test('visual lean pemain tetap dekat lean yang menghasilkan yaw saat chicane pada berbagai FPS', () => {
  for (const speed of [7, 42, 75]) for (const fps of [30, 60, 120]) {
    const p = bike(speed);
    const pose = { visualLean: 0, visualLeanVelocity: 0, visualLeanTarget: 0 };
    let worst = 0;
    for (let i = 0; i < 2.7 * 120; i++) {
      const t = i / 120;
      p.step(DT, control(t < 1 ? 1 : t < 1.55 ? 0 : -1));
      p.v = speed;
      if ((i + 1) % (120 / fps) !== 0) continue;
      stepVisualLean(pose, p.lean, 1 / fps);
      worst = Math.max(worst, Math.abs(pose.visualLean - p.lean));
    }
    assert.ok(worst < 0.095, `${speed} m/s ${fps} Hz: pose dan lintasan tidak beda >5° (selisih=${worst.toFixed(3)})`);
  }
});

test('lean dan suspensi AI yang pose detailnya di-skip tetap mengikuti state terinterpolasi setiap frame', () => {
  // Tidak perlu memuat glTF/IK untuk memeriksa transform ringan pada frame yang
  // melewatkan update penuh. Aset 3D tidak diubah oleh metode ini.
  const model = {};
  model.lean = { rotation: { z: 0 }, position: { x: 0, y: 0.08 } };
  model.chassis = { rotation: { x: 0 }, position: { y: 0 } };
  model.contact = { position: { x: 0 } };
  const p = bike(42);
  for (let i = 0; i < 160; i++) {
    p.step(DT, control(i < 60 ? 0.8 : -0.8));
    p.v = 42;
    if (i % 2 !== 0) continue; // pose mahal setiap 2 frame, roll selalu mengikuti
    syncRollPose(model, p, 1.44, 0.1);
    assert.equal(model.lean.rotation.z, p.lean);
    assert.ok(Math.abs(model.lean.position.x + Math.sin(p.lean) * 0.065) < 1e-9);
    assert.ok(Math.abs(model.chassis.position.y + (p.suspF + p.suspR) / 2) < 1e-9);
    assert.ok(Math.abs(model.chassis.rotation.x - Math.atan((p.suspF - p.suspR) / 1.44)) < 1e-9);
    assert.equal(model.lean.position.y, 0.08, 'kontak ban yang terakhir dihitung tidak meloncat vertikal');
  }
});

test('jalur, yaw, dan lean perubahan arah konsisten pada 30/60/120 Hz', () => {
  const snapshots = [];
  for (const fps of [30, 60, 120]) {
    const p = bike(32);
    for (let i = 0; i < 1.5 * fps; i++) {
      const t = i / fps;
      p.step(1 / fps, control(t < 0.55 ? 0.85 : t < 1.05 ? -0.8 : 0, 0.25));
      p.v = 32;
    }
    snapshots.push({ lean: p.lean, yaw: p.yawRate, course: p.course, x: p.x });
  }
  for (const field of ['lean', 'yaw', 'course', 'x']) {
    for (const s of snapshots.slice(0, -1)) {
      assert.ok(Math.abs(s[field] - snapshots[2][field]) < (field === 'x' ? 2 : 0.075),
        `${field} tidak bergantung refresh rate: ${JSON.stringify(snapshots)}`);
    }
  }
});
