import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { armTankClearance, stepTankSafePole, tankSafeArmPole } from '../src/game/armTankConstraint.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const tank = (x, z) => Math.abs(x) < .38 && z > -.34 && z < .33
  ? .92 - Math.min(.22, Math.max(0, z - .19) * 2) : -Infinity;
const identity = new THREE.Matrix4();
const orientation = new THREE.Quaternion();
const elbowAt = (a, w, pole, u = .285, l = .275) => {
  const axis = w.clone().sub(a), d = axis.length();
  axis.normalize();
  const x = (u * u - l * l + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, u * u - x * x));
  const bend = pole.clone().addScaledVector(axis, -pole.dot(axis)).normalize();
  return a.clone().addScaledVector(axis, x).addScaledVector(bend, h);
};

for (const side of [1, -1]) {
  test(`IK tangki sisi ${side}: siku membelok aman, bahu dan grip tetap diam`, () => {
    const shoulder = V(-side * .07, 1.11, .12);
    const wrist = V(side * .26, .9, .385);
    const pole = V(side * .44, -.47, .05);
    const original = armTankClearance(shoulder, elbowAt(shoulder, wrist, pole), wrist, identity, tank);
    assert.ok(original < .02, 'sebelum constraint bagian siku/lengan bisa masuk tangki');
    const shoulderBefore = shoulder.clone(), wristBefore = wrist.clone(), poleBefore = pole.clone();
    const fixed = tankSafeArmPole(shoulder, wrist, .285, .275, pole, side, orientation, identity, tank);
    const elbow = elbowAt(shoulder, wrist, fixed);
    assert.ok(armTankClearance(shoulder, elbow, wrist, identity, tank) >= .058,
      'jarak aman meliputi ketebalan sleeve, bukan hanya titik bone');
    assert.ok(elbow.y > elbowAt(shoulder, wrist, pole).y + .03,
      'siku keluar/naik mengikuti tekukan anatomis');
    assert.ok(Math.abs(elbow.distanceTo(shoulder) - .285) < 1e-9);
    assert.ok(Math.abs(elbow.distanceTo(wrist) - .275) < 1e-9);
    assert.deepEqual(shoulder, shoulderBefore);
    assert.deepEqual(wrist, wristBefore);
    assert.deepEqual(pole, poleBefore);
  });
}

test('permukaan dashboard dan grip di depan tangki bukan collision palsu', () => {
  const shoulder = V(.52, 1.15, .4), wrist = V(.28, .88, .48), pole = V(.7, -.3, .2);
  const highDash = () => 1.3;
  assert.equal(armTankClearance(shoulder, elbowAt(shoulder, wrist, pole), wrist, identity, highDash), Infinity);
  assert.equal(tankSafeArmPole(shoulder, wrist, .285, .275, pole, 1, orientation, identity, highDash), pole,
    'jangan gerakkan siku bila lengan di luar tangki');
  const cockpit = V(.17, .88, .31), grip = V(.22, .78, .38);
  assert.equal(armTankClearance(cockpit, V(.19, .82, .32), grip, identity, highDash), Infinity,
    'kaca fairing bisa lebih tinggi dari lengan yang berada di dalam kokpit');
});

test('proksi sisi dalam sleeve menjangkau tangki sebelum garis bone', () => {
  const narrow = (x, z) => Math.abs(x) < .21 && z > -.34 && z < .27 ? .93 : -Infinity;
  const shoulder = V(.245, 1.02, .07), elbow = V(.245, .9, .15), wrist = V(.255, .88, .36);
  assert.ok(armTankClearance(shoulder, elbow, wrist, identity, narrow) < -.02,
    'sleeve bisa menembus tangki walau pusat sendi berada di luar bibir fairing');
});

test('offset pole dibatasi per detik, simetris, tanpa menunda grip, dan di-reset ketika seek', () => {
  const pole = V(.4, -.5, .05), safer = V(.8, .65, -.1);
  const poleBefore = pole.clone(), saferBefore = safer.clone();
  const results = [];
  for (const fps of [30, 60, 120]) {
    const prev = V(0, 0, 0);
    let output = pole.clone(), last = output.clone();
    for (let i = 0; i < fps; i++) {
      output = stepTankSafePole(pole, safer, 1, 1 / fps, prev);
      assert.ok(output.distanceTo(last) <= 6 / fps + 1e-12,
        'pole IK berubah secara kontinu pada setiap FPS');
      last = output;
    }
    results.push(output);
    assert.ok(output.distanceTo(safer) < 1e-10, 'target aman tercapai tanpa mengubah panjang tulang/target grip');
    for (let i = 0; i < fps / 3; i++) {
      const next = stepTankSafePole(pole, pole, 0, 1 / fps, prev);
      assert.ok(next.distanceTo(output) <= 5 / fps + 1e-12,
        'siku pulang pelan tanpa menyentak ketika motor tegak atau kemudi berbalik');
      output = next;
    }
    assert.ok(output.distanceTo(pole) < 1e-10, 'tidak membawa offset siku ke tikungan berikutnya');
    const rightPole = pole.clone().multiply(V(-1, 1, 1));
    const rightSafe = safer.clone().multiply(V(-1, 1, 1));
    const right = stepTankSafePole(rightPole, rightSafe, 1, 0, V(0, 0, 0));
    assert.ok(right.distanceTo(safer.clone().multiply(V(-1, 1, 1))) < 1e-10,
      'kiri dan kanan identik tercermin');
    assert.deepEqual(stepTankSafePole(pole, safer, 0, 0, prev), pole,
      'seek/cut langsung menghapus momentum pole dari tikungan lama');
  }
  assert.ok(results.every(v => v.distanceTo(results[0]) < 1e-10));
  assert.deepEqual(pole, poleBefore);
  assert.deepEqual(safer, saferBefore);
});

test('chicane melepas koreksi lengan lama sebelum sisi baru; seek membuang offset yang tersimpan', () => {
  for (const fps of [30, 60, 120]) {
    const base = [V(.4, -.5, .05), V(-.4, -.5, .05)];
    const safe = [V(.8, .65, -.1), V(-.8, .65, -.1)];
    const offsets = [new THREE.Vector3(), new THREE.Vector3()];
    const dt = 1 / fps;
    for (let frame = 1; frame <= 2 * fps; frame++) {
      const t = frame * dt;
      const active = t <= .65 ? 0 : t <= 1.3 ? 1 : -1;
      for (let side = 0; side < 2; side++) {
        const before = offsets[side].clone();
        const output = stepTankSafePole(base[side], safe[side], +(side === active), dt, offsets[side]);
        assert.ok(offsets[side].distanceTo(before) <= (side === active ? 6 : 5) * dt + 1e-12,
          `${fps} Hz: koreksi tidak meloncat meskipun arah tikungan berbalik`);
        assert.ok(output.distanceTo(base[side].clone().add(offsets[side])) < 1e-10,
          'koreksi siku tidak menggeser target telapak/grip');
      }
      if (t >= 1.02) assert.ok(offsets[0].length() < 1e-10,
        'siku dari tikungan pertama kembali netral sebelum akhir tikungan kedua');
      if (t >= 1.68) assert.ok(offsets[1].length() < 1e-10,
        'siku dari tikungan kedua kembali netral di lintasan lurus');
    }
    // Simulasikan seek/cut DI TENGAH koreksi, bukan sesudah offset sudah netral.
    const carried = V(.25, .35, -.1);
    const snapped = stepTankSafePole(base[0], base[0], 0, 0, carried);
    assert.deepEqual(snapped, base[0]);
    assert.deepEqual(carried, new THREE.Vector3(), 'sesi baru tidak membawa offset pole sebelumnya');
  }
});

test('constraint memakai ruang motor, bukan koordinat dunia atau orientasi kamera', () => {
  const yaw = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), .7);
  const toTank = new THREE.Matrix4().makeRotationY(-.7);
  const shoulder = V(-.07, 1.11, .12).applyQuaternion(yaw);
  const wrist = V(.26, .9, .385).applyQuaternion(yaw);
  const pole = V(.44, -.47, .05);
  const fixed = tankSafeArmPole(shoulder, wrist, .285, .275, pole, 1, yaw, toTank, tank);
  const elbow = elbowAt(shoulder, wrist, fixed.clone().applyQuaternion(yaw));
  assert.ok(armTankClearance(shoulder, elbow, wrist, toTank, tank) >= .058);
});
