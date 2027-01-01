import test from 'node:test';
import assert from 'node:assert/strict';
import { AIDriver } from '../src/game/ai.js';
import { BikePhysics, engineBrakeDecel } from '../src/game/physics.js';
import { createTrack, SURFACE } from '../src/game/track.js';

const DT = 1 / 120;
const NEUTRAL = { steer: 0, throttle: 0, brake: 0, rearBrake: 0 };
const straight = {
  N: 1000, ds: 10, length: 10000, corners: [], pit: null,
  k: new Float32Array(1000), lineSpeed: new Float32Array(1000).fill(50),
  pose(s, d, out) { return Object.assign(out, { x: d, z: s, heading: 0, i: 0 }); },
  locate(x, z, _i, out) {
    return Object.assign(out, { i: 0, s: z, d: x, tx: 0, tz: 1, k: 0 });
  },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 10000; },
};

function bike(classId = 'motogp', speed = 40, gear = 3, throttle = 0) {
  const p = new BikePhysics(straight, classId);
  p.assist = false;
  p.auto = false;
  p.v = speed;
  p.gear = gear;
  p.rpm = p.gearRpm(gear);
  p.throttle = throttle;
  return p;
}

function run(p, seconds, input, fixedSpeed = false) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    p.step(DT, input);
    if (fixedSpeed) p.v = fixedSpeed;
  }
  return p;
}

test('lurus 300 km/jam: tanpa input tidak berputar, rebah, atau berosilasi', () => {
  const p = bike('motogp', 83, 6, 0.8);
  run(p, 3, { ...NEUTRAL, throttle: 0.8 });
  assert.equal(p.course, 0);
  assert.equal(p.lean, 0);
  assert.equal(p.yawRate, 0);
  assert.equal(p.x, 0);
  assert.ok(p.v > 60 && Number.isFinite(p.v), 'kecepatan tetap masuk akal');
  assert.ok(Math.abs(p.suspF) < 0.08 && Math.abs(p.suspR) < 0.07,
    'suspensi stabil walau ada gelombang aspal');
});

test('entry: lean dan yaw fisika tumbuh progresif; setir ringan tidak memaksa lean maksimum', () => {
  for (const classId of ['motogp', 'moto2', 'moto3']) {
    const v = classId === 'moto3' ? 28 : 42;
    const p = bike(classId, v, 3, 0.25);
    let prevLean = 0, prevYaw = 0, maxLeanStep = 0, maxYawStep = 0;
    const samples = {};
    for (let i = 1; i <= 144; i++) {
      p.step(DT, { ...NEUTRAL, steer: 1, throttle: 0.25 });
      p.v = v; // isolasi roll dari perubahan laju, seperti tes chicane yang ada
      maxLeanStep = Math.max(maxLeanStep, Math.abs(p.lean - prevLean));
      maxYawStep = Math.max(maxYawStep, Math.abs(p.yawRate - prevYaw));
      prevLean = p.lean; prevYaw = p.yawRate;
      if ([12, 36, 96, 144].includes(i)) samples[i] = { lean: p.lean, yaw: p.yawRate };
    }
    assert.ok(samples[12].lean > 0 && samples[12].lean < 0.09,
      `${classId}: belum jatuh ke lean dalam pada 0,1 dtk`);
    assert.ok(samples[36].lean > samples[12].lean + 0.2 && samples[36].lean < 0.5,
      `${classId}: motor dibaringkan bertahap selama entry`);
    assert.ok(samples[96].lean > samples[36].lean + 0.35 && samples[96].lean < 1.12,
      `${classId}: lean puncak memerlukan waktu`);
    assert.ok(samples[12].yaw < samples[36].yaw && samples[36].yaw < samples[96].yaw,
      `${classId}: heading mengikuti yaw berinersia, bukan langsung mengikuti tombol`);
    assert.ok(maxLeanStep < 0.03 && maxYawStep < 0.025,
      `${classId}: tidak ada teleport sudut per tick`);
    const shallow = bike(classId, v, 3, 0.25);
    run(shallow, 1.2, { ...NEUTRAL, steer: 0.45, throttle: 0.25 }, v);
    assert.ok(shallow.lean > 0.2 && shallow.lean < samples[144].lean * 0.55,
      `${classId}: sudut apex bergantung pada input dan radius yang diminta`);
  }
});

test('exit: ketika gas dibuka, lean dan yaw melandai tanpa snap sementara beban kembali ke belakang', () => {
  for (const classId of ['motogp', 'moto2', 'moto3']) {
    const v = classId === 'moto3' ? 28 : 42;
    const p = bike(classId, v, 3, 0.25);
    run(p, 1.7, { ...NEUTRAL, steer: 1, throttle: 0.25 }, v);
    const initial = { lean: p.lean, yaw: p.yawRate, v: p.v };
    const snapshots = [];
    for (let i = 1; i <= 144; i++) {
      p.step(DT, { ...NEUTRAL, steer: 0, throttle: 0.9 });
      if ([12, 36, 120].includes(i)) snapshots.push({ lean: p.lean, yaw: p.yawRate, load: p.frontLoad });
    }
    assert.ok(snapshots[0].lean > initial.lean * 0.87 && snapshots[0].yaw > 0,
      `${classId}: tidak langsung tegak atau berganti arah ketika kemudi dilepas`);
    assert.ok(snapshots[1].lean < snapshots[0].lean && snapshots[1].lean > 0.3,
      `${classId}: motor berangsur pick-up selama exit`);
    assert.ok(snapshots[2].lean >= -0.01 && snapshots[2].lean < 0.07,
      `${classId}: motor kembali tegak tanpa pantulan`);
    assert.ok(snapshots[2].yaw < initial.yaw * 0.1,
      `${classId}: belokan lintasan ikut mereda, bukan hanya model 3D`);
    assert.ok(p.v > initial.v + 2 && p.frontLoad < 0.42 && p.suspF < 0 && p.suspR > 0,
      `${classId}: akselerasi di exit memindahkan traksi dan suspensi ke belakang`);
  }
});

test('lepas gas: engine braking terhubung RPM/rasio gigi dan naik bertahap di ketiga kelas', () => {
  for (const classId of ['motogp', 'moto2', 'moto3']) {
    const v = classId === 'moto3' ? 25 : 40;
    const lowGear = classId === 'moto3' ? 2 : 3;
    assert.ok(engineBrakeDecel(v, lowGear, classId) > engineBrakeDecel(v, 6, classId) + 0.8,
      `${classId}: torsi balik gigi rendah lebih kuat pada kecepatan sama`);
    const low = bike(classId, v, lowGear, 1);
    const high = bike(classId, v, 6, 1);
    run(low, 0.1, NEUTRAL);
    const early = low.engineDrag;
    run(low, 0.9, NEUTRAL);
    run(high, 1, NEUTRAL);
    assert.ok(early > 0 && early < low.engineDrag - 0.6,
      `${classId}: tidak ada lonjakan deselerasi ketika gas baru ditutup`);
    assert.ok(low.engineDrag > high.engineDrag + 0.9 && low.v < high.v - 1,
      `${classId}: perlambatan nyata pada roda belakang lebih kuat di gigi rendah`);
    assert.ok(low.v < v - 2 && low.frontLoad > 0.58,
      `${classId}: engine brake sendiri sudah memperlambat motor dan memindahkan beban ke depan`);
    low.placeAt(0, 0);
    assert.equal(low.engineDrag, 0, 'sesi baru tidak mewarisi torsi balik');
    assert.equal(low.frontLoad, 0.52, 'sesi baru memulihkan distribusi beban statis');
  }
});

test('hard braking: deselerasi melebihi engine brake; ban dan suspensi berbagi transfer beban', () => {
  const coast = bike('motogp', 48, 4, 1);
  const stop = bike('motogp', 48, 4, 1);
  run(coast, 0.8, NEUTRAL);
  let maxSpeedStep = 0, previous = stop.v;
  for (let i = 0; i < 96; i++) {
    stop.step(DT, { ...NEUTRAL, brake: 1 });
    maxSpeedStep = Math.max(maxSpeedStep, Math.abs(stop.v - previous));
    previous = stop.v;
  }
  assert.ok(stop.v < coast.v - 5 && stop.v > 30,
    'rem depan memperkuat deselerasi tanpa mengunci laju seketika');
  assert.ok(maxSpeedStep < 0.18, 'kecepatan tidak meloncat per tick meski rem maksimum');
  assert.ok(stop.frontLoad > 0.8 && stop.suspF > 0.04 && stop.suspR < -0.03,
    'rem menekan garpu dan melepas suspensi belakang melalui beban yang sama');

  // State beban depan bukan dekorasi: pada input rem identik, kapasitas ban
  // depan saat masih ringan (baru membuka gas) lebih kecil dari saat fork sudah loaded.
  const light = bike('motogp', 40, 3);
  const loaded = bike('motogp', 40, 3);
  light.frontLoad = 0.25; loaded.frontLoad = 0.85;
  light.brakeF = loaded.brakeF = 1;
  light.step(DT, { ...NEUTRAL, brake: 1 });
  loaded.step(DT, { ...NEUTRAL, brake: 1 });
  assert.ok(light.v > loaded.v + 0.03, 'beban depan mengubah gaya rem pada gameplay');

  const rearLoaded = bike('motogp', 20, 1, 1);
  const rearLight = bike('motogp', 20, 1, 1);
  rearLoaded.frontLoad = 0.25; rearLight.frontLoad = 0.75;
  rearLoaded.step(DT, { ...NEUTRAL, throttle: 1 });
  rearLight.step(DT, { ...NEUTRAL, throttle: 1 });
  assert.ok(rearLoaded.v > rearLight.v + 0.03,
    'ban belakang mendapat traksi gas sesuai distribusi beban yang sama');
});

test('kombinasi engine brake, rem depan/belakang, dan steering tetap stabil dalam tikungan', () => {
  const turn = bike('motogp', 48, 4, 1);
  const frontOnly = bike('motogp', 48, 4, 1);
  let maxYawStep = 0, previousYaw = 0;
  for (let i = 0; i < 96; i++) {
    turn.step(DT, { steer: 0.7, throttle: 0, brake: 1, rearBrake: 1 });
    frontOnly.step(DT, { steer: 0.7, throttle: 0, brake: 1, rearBrake: 0 });
    maxYawStep = Math.max(maxYawStep, Math.abs(turn.yawRate - previousYaw));
    previousYaw = turn.yawRate;
  }
  assert.ok(turn.v < 40 && turn.v > 32 && turn.lean > 0.45 && turn.yawRate > 0.1,
    'kombinasi input benar-benar mengubah lintasan dan laju');
  assert.ok(frontOnly.v > turn.v + 0.07 && turn.v > frontOnly.v - 0.7
    && turn.rearSlide > frontOnly.rearSlide,
    'rear brake di apex berbagi sisa grip, bukan memberi daya cengkeram tanpa batas');
  assert.ok(turn.engineDrag > 0.5 && turn.frontLoad > 0.8 && maxYawStep < 0.035,
    'engine brake, ban belakang, pitch beban, dan yaw merespons bertahap');
});

test('entry–apex–exit nyata di Sentul: rem, roll, radius, dan transfer beban bertemu dekat apex', () => {
  const track = createTrack('sentul');
  const c = track.corners[0]; // tikungan panjang, diikuti lurusan sebelum tikungan berikutnya
  const start = c.start * track.ds, apex = c.apex * track.ds, end = c.end * track.ds;
  for (const classId of ['motogp', 'moto2', 'moto3']) {
    const p = new BikePhysics(track, classId);
    const ai = new AIDriver(track, p, { percent: 80, seed: 7 });
    p.placeAt(track.length - 20, 0);
    const distances = [start - 110, start, apex, end + 75];
    const samples = Array(distances.length).fill(null);
    const errors = Array(distances.length).fill(Infinity);
    let peak = { s: 0, lean: 0 }, wrapped = false;
    for (let i = 0; i < 3600; i++) {
      p.step(DT, ai.read(DT));
      p.events.length = 0;
      const s = p.loc.s;
      if (s < track.length / 2) wrapped = true;
      if (!wrapped) continue;
      for (let j = 0; j < distances.length; j++) {
        const d = Math.abs(s - distances[j]);
        if (d < errors[j]) {
          errors[j] = d;
          samples[j] = { v: p.v, lean: p.lean, load: p.frontLoad, f: p.suspF, r: p.suspR };
        }
      }
      if (s >= start - 35 && s <= end + 30 && Math.abs(p.lean) > Math.abs(peak.lean)) {
        peak = { s, lean: p.lean };
      }
      if (s > end + 80) break;
    }
    const [before, entry, middle, exit] = samples;
    assert.ok(samples.every(Boolean) && errors.every((d) => d < 1), `${classId}: sampel satu tikungan lengkap`);
    assert.ok(entry.lean > 0.4 && middle.lean > entry.lean + 0.18,
      `${classId}: motor menambah lean saat mendekati apex`);
    assert.ok(peak.s >= apex - 20 && peak.s <= apex + 30 && peak.lean < 1.12,
      `${classId}: lean tertinggi berada dekat apex, sesuai kecepatan dan radius`);
    assert.ok(before.v > middle.v + 4 && middle.v < exit.v - 1,
      `${classId}: roll-off/rem sebelum apex, gas lagi di exit`);
    assert.ok(entry.load > before.load + 0.1 && entry.f > before.f,
      `${classId}: entry memindahkan beban dan kompresi ke depan`);
    assert.ok(exit.lean < middle.lean - 0.3 && exit.load < 0.55 && exit.r > -0.035,
      `${classId}: motor berangsur tegak dan bobot kembali ke belakang`);
    assert.ok(p.surface <= SURFACE.KERB && p.wallTouch === 0,
      `${classId}: tetap di lintasan, tidak menabrak pagar`);
  }
});
