import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BikePhysics } from '../src/game/physics.js';
import { applyBrakeDiscGlow, brakeDiscGlow } from '../src/game/brakeDisc.js';
import { createReplaySample, REPLAY_STRIDE, ReplaySystem, writeReplaySample } from '../src/game/replay.js';
import { SURFACE } from '../src/game/track.js';

const STEP = 1 / 120;
const straight = {
  N: 100, ds: 4, length: 400, corners: [], pit: null,
  k: new Float32Array(100), lineSpeed: new Float32Array(100).fill(40),
  pose(_s, _d, out) { return Object.assign(out, { x: 0, z: 0, heading: 0, i: 0 }); },
  locate(_x, _z, _i, out) { return Object.assign(out, { i: 0, s: 0, d: 0, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 100; },
};

function exitTrace(classId, side, gas) {
  const p = new BikePhysics(straight, classId);
  p.assist = false;
  p.auto = false;
  const v = classId === 'moto3' ? 28 : 44;
  p.v = v;
  p.gear = 3;
  p.rpm = p.gearRpm(3);
  const step = (steer, throttle) => {
    p.step(STEP, { steer, throttle, brake: 0, rearBrake: 0 });
    p.v = v; // isolasi respons roll dari akselerasi dan drag
  };
  for (let i = 0; i < 200; i++) step(side, 0.2);
  const trace = [];
  for (let i = 0; i < 125; i++) {
    step(i < 70 ? 0 : -side, gas);
    trace.push({ lean: p.lean, rate: p.leanRate, yaw: p.yawRate });
  }
  return trace;
}

test('fisika exit: gas menahan pick-up sedikit, roll dan yaw mulus saat berganti sisi chicane di tiga kelas', () => {
  for (const classId of ['motogp', 'moto2', 'moto3']) {
    const gas = exitTrace(classId, 1, 0.9);
    const coast = exitTrace(classId, 1, 0);
    const left = exitTrace(classId, -1, 0.9);
    assert.ok(gas[24].lean > coast[24].lean + 0.012,
      `${classId}: pick-up dengan gas lebih tenang daripada coasting`);
    assert.ok(gas[100].lean < -0.2, `${classId}: motor sudah masuk belokan kedua`);
    let crossings = 0;
    for (let i = 1; i < gas.length; i++) {
      const a = gas[i - 1], b = gas[i];
      if (a.lean * b.lean < 0) crossings++;
      assert.ok(Math.abs(b.lean - a.lean) < 0.03, `${classId}: sudut tidak patah pada frame ${i}`);
      assert.ok(Math.abs(b.rate - a.rate) < 0.145, `${classId}: kecepatan roll tidak meloncat pada frame ${i}`);
      assert.ok(Math.abs(b.yaw - a.yaw) < 0.02, `${classId}: arah belok tidak tersentak`);
      assert.ok(Math.abs(b.lean + left[i].lean) < 1e-8, `${classId}: simetris kiri/kanan`);
    }
    assert.equal(crossings, 1, `${classId}: hanya satu peralihan sisi`);
  }
});

test('pijar rem depan langsung padam saat tuas dilepas meski tekanan fisika belum nol', () => {
  for (const classId of ['motogp', 'moto2', 'moto3']) {
    const p = new BikePhysics(straight, classId);
    p.v = 50;
    for (let i = 0; i < 160; i++) {
      p.step(STEP, { steer: 0, throttle: 0, brake: 1, rearBrake: 0 });
      p.v = 50;
    }
    assert.ok(p.discHeat > 0.4, `${classId}: pengereman panjang menyalakan piringan`);
    assert.ok(brakeDiscGlow(p.brakeF, p.discHeat) > 0.25);
    const data = new Float32Array(REPLAY_STRIDE * 2);
    writeReplaySample(data, 0, p, 0);
    p.step(STEP, { steer: 0, throttle: 0.8, brake: 0, rearBrake: 1 });
    assert.ok(p.brakeF > 0.8, `${classId}: tekanan mekanis lepas bertahap`);
    assert.equal(p.discHeat, 0, `${classId}: nyala langsung mati saat input rem depan dilepas`);
    writeReplaySample(data, REPLAY_STRIDE, p, STEP);
    const replay = { track: straight };
    const hot = ReplaySystem.prototype.evaluateEntry.call(replay, { data, count: 2, duration: STEP }, 0, createReplaySample());
    assert.ok(brakeDiscGlow(hot.brake, hot.disc) > 0.25);
    const released = ReplaySystem.prototype.evaluateEntry.call(replay, { data, count: 2, duration: data[REPLAY_STRIDE] }, data[REPLAY_STRIDE], createReplaySample());
    assert.equal(brakeDiscGlow(released.brake, released.disc), 0, `${classId}: replay juga padam`);
    assert.ok(released.brakeR > 0, 'rem belakang tidak menyalakan piringan depan');
  }
});

test('material prosedural dan aset mandiri per motor; rekaman lama tanpa rem tetap gelap', () => {
  const rider = {
    procedural: new THREE.MeshStandardMaterial({ emissive: 0xff3a08 }),
    asset: { brakeMaterial: new THREE.MeshStandardMaterial({ emissive: 0xff3a08 }) },
  };
  const rival = {
    procedural: new THREE.MeshStandardMaterial({ emissive: 0xff3a08 }),
    asset: { brakeMaterial: new THREE.MeshStandardMaterial({ emissive: 0xff3a08 }) },
  };
  applyBrakeDiscGlow(rider.procedural, rider.asset, 1, 0.7);
  applyBrakeDiscGlow(rival.procedural, rival.asset, 1, 0.6);
  assert.ok(rider.procedural.emissiveIntensity > 1);
  assert.equal(rider.procedural.emissiveIntensity, rider.asset.brakeMaterial.emissiveIntensity);
  applyBrakeDiscGlow(rider.procedural, rider.asset, 0, 0.7); // sampel lama dengan sisa panas
  assert.equal(rider.procedural.emissiveIntensity, 0);
  assert.equal(rider.asset.brakeMaterial.emissiveIntensity, 0);
  assert.ok(rival.asset.brakeMaterial.emissiveIntensity > 0, 'rival tidak berbagi material');
  applyBrakeDiscGlow(rival.procedural, rival.asset, 0, 0.6);
  assert.equal(rival.procedural.emissiveIntensity, 0);
  assert.equal(rival.asset.brakeMaterial.emissiveIntensity, 0);
  applyBrakeDiscGlow(rival.procedural, null, 1, 0.5); // fallback tanpa aset juga aman
  assert.ok(rival.procedural.emissiveIntensity > 0);
  for (const { procedural, asset } of [rider, rival]) {
    procedural.dispose();
    asset.brakeMaterial.dispose();
  }
});
