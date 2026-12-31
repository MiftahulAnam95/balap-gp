import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyRiderVisibility } from '../src/game/riderVisibility.js';
import { CameraRig } from '../src/game/cameraRig.js';

// Hanya uji state visibilitas; tidak perlu membuat renderer atau mengunduh glTF.
function bikeStub(withAsset) {
  const bike = { presenting: true };
  const pair = () => [new THREE.Group(), new THREE.Group()];
  for (const key of ['upper', 'fore', 'hands', 'thigh', 'shin', 'knee', 'boots']) bike[key] = pair();
  for (const key of ['head', 'torso', 'screen', 'rider']) bike[key] = new THREE.Group();
  bike.assetRider = withAsset ? { root: new THREE.Group() } : null;
  bike.motorAsset = withAsset ? { root: new THREE.Group() } : null;
  return bike;
}

test('helmet cam menampilkan dua sarung tangan dan forearm setelah keluar dari menu, tanpa helm di depan lensa', () => {
  for (const withAsset of [false, true]) {
    const bike = bikeStub(withAsset);
    applyRiderVisibility(bike, false); // panggung menu
    assert.equal(bike.rider.visible, false);
    bike.presenting = false; // endPresent() memanggil setFirstPerson() sesudah ini
    applyRiderVisibility(bike, true);
    assert.equal(bike.rider.visible, true, 'root rider hidup lagi saat balapan dimulai');
    assert.ok([...bike.fore, ...bike.hands].every((mesh) => mesh.visible), 'kedua tangan/forearm terlihat');
    assert.ok([...bike.upper, bike.head, bike.torso, ...bike.boots].every((mesh) => !mesh.visible),
      'upper arm dekat lensa, helm, torso, dan kaki tidak menutupi pandangan');
    if (withAsset) assert.equal(bike.assetRider.root.visible, false, 'kepala rider aset disembunyikan');

    applyRiderVisibility(bike, false);
    if (withAsset) {
      assert.equal(bike.assetRider.root.visible, true, 'chase cam kembali ke rider aset');
      assert.ok([...bike.upper, ...bike.fore, ...bike.hands].every((mesh) => !mesh.visible),
        'tidak ada lengan duplikat di chase cam');
    } else {
      assert.ok([...bike.upper, ...bike.fore, ...bike.hands, bike.head].every((mesh) => mesh.visible),
        'fallback prosedural tetap utuh di chase cam');
    }
  }
});

test('lensa kelas MotoGP dan Moto3 membingkai kedua tangan di atas grip', () => {
  const sample = { x: 0, z: 0, course: 0, speed: 0, lean: 0, accel: 0, brake: 0, yawRate: 0 };
  for (const [classId, hand] of [
    ['motogp', new THREE.Vector3(0.24, 0.915, 0.55)],
    ['moto3', new THREE.Vector3(0.21, 0.76, 0.34)],
  ]) {
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.12, 4200);
    const rig = new CameraRig(camera);
    rig.mode = 'first';
    const bike = { classId, chassis: new THREE.Group() };
    for (let i = 0; i < 120; i++) rig.update(1 / 60, sample, bike);
    camera.updateMatrixWorld(true);
    for (const side of [-1, 1]) {
      const p = hand.clone().setX(side * hand.x).project(camera);
      assert.ok(Math.abs(p.x) < 0.8 && p.y > -0.92 && p.y < 0.15 && p.z < 1,
        `${classId}: tangan sisi ${side} harus di dalam bingkai, bukan di bawah viewport`);
    }
  }
});
