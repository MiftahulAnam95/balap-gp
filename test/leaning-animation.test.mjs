import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createLeaningLayer, LEAN_BONES, parseLeaningAnimation, sampleLeaningDelta, sampleLeaningPelvisX, sampleLeaningReposition } from '../src/game/leaningAnimation.js';

const source = readFileSync(new URL('../rider animation/leaning.anm', import.meta.url));
const buffer = source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
const clip = parseLeaningAnimation(buffer);
const suit = JSON.parse(readFileSync(new URL('../bahan 3d/shared/suit/alpinestars/suit001_male.gltf', import.meta.url), 'utf8'));
const angle = (a, b) => a.clone().normalize().angleTo(b.clone().normalize());

test('supplied leaning.anm is 41 left/upright/right poses of the existing rig', () => {
  assert.equal(clip.frameCount, 41);
  assert.equal(clip.deltas.size, LEAN_BONES.length);
  const secondHeader = 116 + 79 * 1252;
  assert.equal(source.toString('ascii', secondHeader, secondHeader + 8), 'headlean');
  for (let i = 0; i < 79; i++) {
    const firstKeys = 116 + i * 1252 + 100;
    const secondKeys = secondHeader + 108 + i * 1252 + 100;
    assert.ok(source.subarray(firstKeys, firstKeys + 41 * 28)
      .equals(source.subarray(secondKeys, secondKeys + 41 * 28)),
    `track ${i}: second section repeats the same pose keys, not another motion`);
  }
  const names = new Set(suit.nodes.map((node) => node.name));
  assert.ok(LEAN_BONES.every((name) => names.has(name)));
  assert.ok(Math.abs(sampleLeaningPelvisX(clip, 0)) < 1e-7);
  assert.ok(Math.abs(sampleLeaningPelvisX(clip, 1) + 0.211) < 0.002);
  assert.ok(Math.abs(sampleLeaningPelvisX(clip, -1) - 0.211) < 0.002);
  const identity = new THREE.Quaternion();
  for (const name of LEAN_BONES) {
    assert.ok(angle(sampleLeaningDelta(clip, name, 0, new THREE.Quaternion()), identity) < 1e-6,
      `${name}: the neutral sample must preserve the current procedural pose`);
    for (const lean of [-1, -0.6, -0.01, 0.01, 0.6, 1]) {
      const q = sampleLeaningDelta(clip, name, lean, new THREE.Quaternion());
      assert.ok(Math.abs(q.lengthSq() - 1) < 1e-5, `${name}: interpolated quaternion stays normalized`);
    }
  }
  assert.ok(angle(sampleLeaningDelta(clip, 'spine_03', 1, new THREE.Quaternion()), identity) > 0.15,
    'the imported animation actually changes the rider upper body');
  assert.ok(angle(sampleLeaningDelta(clip, 'spine_03', -1, new THREE.Quaternion()), identity) > 0.15);
});

test('sampling is bounded, continuous through upright, and does not mutate shared frames', () => {
  for (const amount of [-1, 1]) {
    const outside = sampleLeaningDelta(clip, 'spine_03', amount * 4, new THREE.Quaternion());
    const edge = sampleLeaningDelta(clip, 'spine_03', amount, new THREE.Quaternion());
    assert.ok(angle(outside, edge) < 1e-6);
    assert.equal(sampleLeaningPelvisX(clip, amount * 4), sampleLeaningPelvisX(clip, amount));
  }
  for (let i = -99; i <= 99; i++) {
    const a = i / 100;
    const b = (i + 1) / 100;
    assert.ok(Math.abs(sampleLeaningPelvisX(clip, a) - sampleLeaningPelvisX(clip, b)) < 0.015);
    for (const name of LEAN_BONES) {
      assert.ok(angle(
        sampleLeaningDelta(clip, name, a, new THREE.Quaternion()),
        sampleLeaningDelta(clip, name, b, new THREE.Quaternion()),
      ) < 0.1, `${name}: no quaternion jump at ${a}`);
    }
  }
  const before = sampleLeaningDelta(clip, 'pelvis', 0.3, new THREE.Quaternion());
  sampleLeaningDelta(clip, 'pelvis', -0.8, new THREE.Quaternion());
  assert.ok(angle(before, sampleLeaningDelta(clip, 'pelvis', 0.3, new THREE.Quaternion())) < 1e-6);
});

test('pelvis lift, fore/aft motion, and opposite knee preparation follow the original 41 pose keys', () => {
  assert.ok(clip.seatRise > 0.025 && clip.seatRise < 0.027, 'pelvis rises ~2.6 cm at upright');
  const neutral = sampleLeaningReposition(clip, 0, 0);
  assert.ok(neutral.hipLift > 0.99 && neutral.hipLift <= 1);
  assert.equal(neutral.hipForeAft, 0);
  assert.equal(neutral.leftKnee, 0);
  assert.equal(neutral.rightKnee, 0);
  for (const amount of [0.05, 0.2, 0.5, 1]) {
    const left = sampleLeaningReposition(clip, -amount, -amount);
    const right = sampleLeaningReposition(clip, amount, amount);
    assert.ok(Math.abs(left.hipLift - right.hipLift) < 1e-5);
    assert.ok(Math.abs(left.hipForeAft - right.hipForeAft) < 1e-5);
    assert.ok(Math.abs(left.leftKnee - right.rightKnee) < 0.002,
      'lutut sisi dalam mengikuti kurva kunci yang dicerminkan');
    assert.ok(left.rightKnee < 0.02 && right.leftKnee < 0.02,
      'lutut sisi luar kembali ke target pole normal');
  }
  const entering = sampleLeaningReposition(clip, 0.2, 0.2);
  assert.ok(entering.hipLift > 0.75 && entering.hipLift < 0.82);
  assert.ok(entering.rightKnee > 0.34 && entering.rightKnee < 0.37,
    'target PV_leg menyiapkan lutut lebih awal dari interpolasi lean linier 0.2');
  const apex = sampleLeaningReposition(clip, 1, 1);
  assert.equal(apex.hipLift, 0);
  assert.ok(apex.hipForeAft > 0.03 && apex.hipForeAft < 0.035);
  assert.equal(apex.rightKnee, 1);
  const outside = sampleLeaningReposition(clip, 8, -8);
  assert.deepEqual(outside, sampleLeaningReposition(clip, 1, -1),
    'baik posisi pinggul maupun pole lutut tidak melampaui key sumber');
  for (let i = -99; i <= 99; i++) {
    const a = i / 100, b = (i + 1) / 100;
    const x0 = sampleLeaningPelvisX(clip, a), x1 = sampleLeaningPelvisX(clip, b);
    const rise0 = sampleLeaningReposition(clip, a, a);
    const rise1 = sampleLeaningReposition(clip, b, b);
    assert.ok(Math.abs(x0 - x1) < 0.015 && Math.abs(rise0.hipLift - rise1.hipLift) < 0.08,
      `pergantian sampel di ${a} tidak memotong lintasan pinggul`);
    assert.ok(Math.abs(rise0.leftKnee - rise1.leftKnee) < 0.07
      && Math.abs(rise0.rightKnee - rise1.rightKnee) < 0.07,
      `pole lutut tidak meloncat pada key ${a}`);
  }
});

test('bad/truncated data is rejected instead of animating an inverted skeleton', () => {
  assert.throws(() => parseLeaningAnimation(buffer.slice(0, 2000)), /truncated/);
  const badHeader = buffer.slice(0);
  new DataView(badHeader).setUint32(108, 400000, true);
  assert.throws(() => parseLeaningAnimation(badHeader), /Unsupported/);
  const badQuat = buffer.slice(0);
  const pelvisFrame = 116 + 3 * 1252 + 100;
  new DataView(badQuat).setFloat32(pelvisFrame, NaN, true);
  assert.throws(() => parseLeaningAnimation(badQuat), /Invalid .anm quaternion/);
  const missingTrack = buffer.slice(0);
  new Uint8Array(missingTrack).fill(0, 116 + 3 * 1252, 116 + 3 * 1252 + 64);
  assert.throws(() => parseLeaningAnimation(missingTrack), /Missing .anm torso track/);
  const badHeight = buffer.slice(0);
  new DataView(badHeight).setFloat32(pelvisFrame + 20, NaN, true);
  assert.throws(() => parseLeaningAnimation(badHeight), /Invalid .anm pelvis position/);
  const missingPole = buffer.slice(0);
  new Uint8Array(missingPole).fill(0, 116 + 77 * 1252, 116 + 77 * 1252 + 64);
  assert.throws(() => parseLeaningAnimation(missingPole), /Missing .anm knee target/);
  const badPole = buffer.slice(0);
  new DataView(badPole).setFloat32(116 + 78 * 1252 + 100 + 24, NaN, true);
  assert.throws(() => parseLeaningAnimation(badPole), /Invalid .anm knee target/);
});

function makeRig() {
  const nodes = suit.nodes.map((entry) => {
    const bone = new THREE.Bone();
    bone.name = entry.name;
    bone.position.fromArray(entry.translation ?? [0, 0, 0]);
    bone.quaternion.fromArray(entry.rotation ?? [0, 0, 0, 1]);
    return bone;
  });
  for (let i = 0; i < nodes.length; i++) {
    for (const child of suit.nodes[i].children ?? []) nodes[i].add(nodes[child]);
  }
  const root = new THREE.Group();
  root.scale.setScalar(1.05);
  root.quaternion.setFromEuler(new THREE.Euler(1.1, 0.02, 0.12));
  root.add(nodes[0]);
  const rest = nodes.map((bone) => ({ pos: bone.position.clone(), quat: bone.quaternion.clone() }));
  const reset = () => {
    nodes.forEach((bone, i) => {
      bone.position.copy(rest[i].pos);
      bone.quaternion.copy(rest[i].quat);
    });
    root.updateWorldMatrix(true, true);
  };
  return { root, nodes, rest, reset };
}

test('relative retarget shifts suit into both corners without overriding wrists/feet or straight pose', () => {
  const { root, nodes, rest, reset } = makeRig();
  const layer = createLeaningLayer(clip, root.children[0], root);
  const pelvis = nodes.find((bone) => bone.name === 'pelvis');
  const head = nodes.find((bone) => bone.name === 'head');
  const shoulder = nodes.find((bone) => bone.name === 'clavicle_l');
  const hand = nodes.find((bone) => bone.name === 'hand_l');
  const foot = nodes.find((bone) => bone.name === 'foot_l');
  const snapshot = (hip, upper) => {
    reset();
    layer(hip, upper);
    const headLocal = root.worldToLocal(head.getWorldPosition(new THREE.Vector3()));
    return { headX: headLocal.x, hipX: pelvis.position.x, shoulderQ: shoulder.quaternion.clone() };
  };
  const straight = snapshot(0, 0);
  const right = snapshot(1, 1);
  const left = snapshot(-1, -1);
  assert.ok(right.hipX < straight.hipX - 0.03 && left.hipX > straight.hipX + 0.03);
  assert.ok(right.headX < straight.headX - 0.015 && left.headX > straight.headX + 0.015);
  assert.ok(angle(right.shoulderQ, left.shoulderQ) > 0.05, 'shoulders carry authored lean motion');
  for (const bone of [hand, foot]) {
    assert.ok(angle(bone.quaternion, rest[nodes.indexOf(bone)].quat) < 1e-6,
      `${bone.name}: grip and peg orientations stay under IK control`);
  }
  snapshot(0, 0);
  for (const bone of nodes) {
    const initial = rest[nodes.indexOf(bone)];
    assert.ok(angle(bone.quaternion, initial.quat) < 1e-6, `${bone.name}: no previous lean survives reset`);
    assert.ok(bone.position.distanceTo(initial.pos) < 1e-6);
  }
});
