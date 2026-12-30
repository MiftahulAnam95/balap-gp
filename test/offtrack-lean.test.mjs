import test from 'node:test';
import assert from 'node:assert/strict';
import { BikePhysics, OFF_TRACK_LEAN_CAP } from '../src/game/physics.js';
import { SURFACE } from '../src/game/track.js';

/** Stub lintasan lurus yang cukup untuk menjalankan Physics.step di Node. */
function makeTrack(initialSurface) {
  const N = 200;
  let surface = initialSurface;
  return {
    N,
    ds: 4,
    corners: [],
    lineSpeed: new Array(N).fill(40),
    k: new Array(N).fill(0),
    pit: null,
    pose: () => ({ x: 0, z: 0, heading: 0 }),
    locate: (_x, _z, _i, loc) => {
      loc.i = 0;
      loc.d = 0;
      loc.s = 0;
      loc.tx = 1;
      loc.tz = 0;
      loc.k = 0;
    },
    surfaceAt: () => surface,
    setSurface: (next) => {
      surface = next;
    },
    wallAt: () => 99,
  };
}

function run(surface, { startLean = 0, seconds = 3 } = {}) {
  const physics = new BikePhysics(makeTrack(surface));
  physics.v = 18; // 65 km/jam
  physics.lean = startLean;
  for (let f = 0; f < seconds * 60; f++) {
    physics.step(1 / 60, { throttle: 0, brake: 0, rearBrake: 0, steer: 1 });
    physics.v = 18; // isolasi perilaku lean dari perlambatan permukaan
  }
  return physics;
}

test('grass/gravel membatasi lean ke sudut kecil meski setir penuh', () => {
  for (const surface of [SURFACE.GRASS, SURFACE.GRAVEL]) {
    const p = run(surface);
    const cap = OFF_TRACK_LEAN_CAP[surface];
    assert.ok(Math.abs(p.lean) <= cap + 0.03, `surface ${surface}: lean=${p.lean.toFixed(3)} <= ${cap + 0.03}`);
    assert.ok(Math.abs(p.lean) > 0.05, `surface ${surface}: tetap ada rebah kecil, lean=${p.lean.toFixed(3)}`);
  }
});

test('aspal lintasan boleh rebah jauh lebih dalam daripada gravel', () => {
  const track = run(SURFACE.TRACK);
  const gravel = run(SURFACE.GRAVEL);
  assert.ok(Math.abs(track.lean) > 0.5, `lean lintasan=${track.lean.toFixed(3)}`);
  assert.ok(Math.abs(gravel.lean) < 0.35, `lean gravel=${gravel.lean.toFixed(3)}`);
});

test('runoff tidak dibatasi: boleh rebah dalam seperti di aspal', () => {
  const runoff = run(SURFACE.RUNOFF);
  assert.ok(Math.abs(runoff.lean) > 0.5, `lean runoff=${runoff.lean.toFixed(3)}`);
});

test('hard braking di kecepatan tinggi membuat ban belakang selip dan motor oleng', () => {
  const p = new BikePhysics(makeTrack(SURFACE.TRACK));
  p.v = 32;
  let maxSlip = 0;
  for (let f = 0; f < 90; f++) {
    p.step(1 / 60, { throttle: 0, brake: 1, rearBrake: 0, steer: 0 });
    p.v = 32; // isolasi dari perlambatan agar kondisi hard braking bertahan
    maxSlip = Math.max(maxSlip, Math.abs(p.slip));
  }
  assert.ok(p.rearSlide > 0.5, `rearSlide=${p.rearSlide.toFixed(2)}`);
  assert.ok(maxSlip > 0.02, `slip maksimum=${maxSlip.toFixed(3)}`);
  // Tanpa rem keras, tidak ada selip ban belakang.
  const q = new BikePhysics(makeTrack(SURFACE.TRACK));
  q.v = 32;
  for (let f = 0; f < 90; f++) {
    q.step(1 / 60, { throttle: 0.3, brake: 0, rearBrake: 0, steer: 0 });
    q.v = 32;
  }
  assert.ok(q.rearSlide < 0.02, `rearSlide tanpa rem=${q.rearSlide.toFixed(3)}`);
});

test('masuk gravel saat menikung: lean turun perlahan dan mulus, bukan terangkat seketika', () => {
  const track = makeTrack(SURFACE.TRACK);
  const p = new BikePhysics(track);
  p.v = 18;
  const dt = 1 / 60;
  // Bangun rebah dalam di aspal dulu.
  for (let f = 0; f < 150; f++) {
    p.step(dt, { throttle: 0.3, brake: 0, rearBrake: 0, steer: 1 });
    p.v = 18;
  }
  const leanBefore = Math.abs(p.lean);
  assert.ok(leanBefore > 0.4, `lean aspal=${leanBefore.toFixed(3)}`);

  // Pindah ke gravel di tengah tikungan.
  track.setSurface(SURFACE.GRAVEL);
  const cap = OFF_TRACK_LEAN_CAP[SURFACE.GRAVEL];
  let maxStep = 0;
  let leanAt02 = leanBefore;
  for (let f = 0; f < 180; f++) {
    const before = p.lean;
    p.step(dt, { throttle: 0.3, brake: 0, rearBrake: 0, steer: 1 });
    p.v = 18;
    maxStep = Math.max(maxStep, Math.abs(p.lean - before));
    if (f === 11) leanAt02 = Math.abs(p.lean);
  }
  // 0,2 detik pertama motor belum tegak seketika: masih jauh di atas batas gravel.
  assert.ok(leanAt02 > cap + 0.12, `lean 0,2dtk=${leanAt02.toFixed(3)} masih bertahap`);
  // Tidak ada lompatan sudut per frame (mulus).
  assert.ok(maxStep < 0.06, `perubahan lean terbesar per frame=${maxStep.toFixed(4)}`);
  // Setelah 3 detik akhirnya menetap di batas kecil.
  assert.ok(Math.abs(p.lean) <= cap + 0.05, `lean akhir=${p.lean.toFixed(3)}`);
});

test('kembali ke aspal setelah gravel: pembatasan dilonggarkan dengan mulus', () => {
  const track = makeTrack(SURFACE.GRAVEL);
  const p = new BikePhysics(track);
  p.v = 18;
  const dt = 1 / 60;
  for (let f = 0; f < 180; f++) {
    p.step(dt, { throttle: 0.3, brake: 0, rearBrake: 0, steer: 1 });
    p.v = 18;
  }
  assert.ok(Math.abs(p.lean) < 0.35);
  track.setSurface(SURFACE.TRACK);
  let maxStep = 0;
  for (let f = 0; f < 180; f++) {
    const before = p.lean;
    p.step(dt, { throttle: 0.3, brake: 0, rearBrake: 0, steer: 1 });
    p.v = 18;
    maxStep = Math.max(maxStep, Math.abs(p.lean - before));
  }
  assert.ok(maxStep < 0.06, `perubahan lean terbesar per frame=${maxStep.toFixed(4)}`);
  assert.ok(Math.abs(p.lean) > 0.45, `lean aspal kembali=${p.lean.toFixed(3)}`);
});
