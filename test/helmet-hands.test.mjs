import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyRiderVisibility } from '../src/game/riderVisibility.js';
import { createHelmetArms } from '../src/game/riderHelmetArms.js';
import { CameraRig } from '../src/game/cameraRig.js';

function bikeStub(withAsset, hasArms = withAsset) {
  const bike = { presenting: true };
  const pair = () => [new THREE.Group(), new THREE.Group()];
  for (const key of ['upper', 'fore', 'hands', 'thigh', 'shin', 'knee', 'boots']) bike[key] = pair();
  for (const key of ['head', 'torso', 'screen', 'rider']) bike[key] = new THREE.Group();
  if (withAsset) {
    const root = new THREE.Group();
    const exterior = ['suit', 'helmet', 'visor', 'boots', 'collar'].map((name) => {
      const mesh = new THREE.Mesh();
      mesh.name = name;
      root.add(mesh);
      return { mesh, visible: true };
    });
    const helmetArms = hasArms ? [new THREE.SkinnedMesh()] : [];
    if (helmetArms.length) root.add(...helmetArms);
    bike.assetRider = { root, exterior, helmetArms };
  } else bike.assetRider = null;
  bike.motorAsset = withAsset ? { root: new THREE.Group() } : null;
  return bike;
}

test('Helmet Cam menggambar suit asli saja; chase memulihkan seluruh rider, tanpa duplikat prosedural', () => {
  const bike = bikeStub(true);
  applyRiderVisibility(bike, false); // panggung menu
  assert.equal(bike.rider.visible, false);
  bike.presenting = false; // endPresent() memanggil setFirstPerson() sesudah ini
  applyRiderVisibility(bike, true);
  assert.equal(bike.rider.visible, true);
  assert.equal(bike.assetRider.root.visible, true, 'skeleton rider tetap aktif saat Helmet Cam');
  assert.ok(bike.assetRider.helmetArms.every((mesh) => mesh.visible), 'lengan asli, bukan replika');
  assert.ok(bike.assetRider.exterior.every(({ mesh }) => !mesh.visible), 'helm/visor/torso/boots tidak menutupi lensa');
  assert.ok([...bike.upper, ...bike.fore, ...bike.hands, bike.head, bike.torso, ...bike.boots].every((mesh) => !mesh.visible),
    'tangan prosedural disembunyikan saat suit asli tersedia');

  applyRiderVisibility(bike, false);
  assert.equal(bike.assetRider.root.visible, true);
  assert.ok(bike.assetRider.exterior.every(({ mesh }) => mesh.visible), 'chase memulihkan suit utuh');
  assert.ok(bike.assetRider.helmetArms.every((mesh) => !mesh.visible), 'subset tidak duplikat di kamera luar');
});

test('fallback kamera helm tetap memperlihatkan tangan bila suit atau subset tangan gagal dimuat', () => {
  for (const withAsset of [false, true]) {
    const bike = bikeStub(withAsset, false);
    bike.presenting = false;
    applyRiderVisibility(bike, true);
    assert.ok([...bike.fore, ...bike.hands].every((mesh) => mesh.visible));
    assert.ok([...bike.upper, bike.head, bike.torso].every((mesh) => !mesh.visible));
    if (withAsset) assert.equal(bike.assetRider.root.visible, false, 'aset tanpa tangan tidak menutupi lensa');
    applyRiderVisibility(bike, false);
    if (withAsset) assert.ok(bike.assetRider.exterior.every(({ mesh }) => mesh.visible));
    else assert.ok([...bike.fore, ...bike.hands, bike.head].every((mesh) => mesh.visible));
  }
});

test('subset Helm Cam mempertahankan skinning dan atlas suit, tanpa segitiga torso/helm', () => {
  // Lengan kiri, lengan kanan, torso, dan sambungan bahu dengan bobot campuran.
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, 0, 0, -1, 1, 0, -2, 0, 0,
    1, 0, 0, 1, 1, 0, 2, 0, 0,
    0, 0, 0, 0, 1, 0, 0, 2, 0,
    0, 0, 1, 0, 1, 1, 0, 2, 1,
  ], 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([
    1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
    2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
  ], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([
    1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
    1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
    1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
    0.5, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0.5, 0.5, 0, 0,
  ], 4));
  geometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const bones = ['spine_03', 'lowerarm_l', 'hand_r'].map((name) => {
    const bone = new THREE.Bone(); bone.name = name; return bone;
  });
  const skeleton = new THREE.Skeleton(bones);
  const material = new THREE.MeshStandardMaterial({ color: 0xdecabc });
  const suit = new THREE.SkinnedMesh(geometry, material);
  suit.bind(skeleton);
  const arms = createHelmetArms(suit);
  try {
    assert.ok(arms?.isSkinnedMesh);
    assert.equal(arms.skeleton, skeleton, 'pose tangan mengikuti bone suit asli');
    assert.equal(arms.material, suit.material, 'atlas/warna rider asli, bukan sarung tangan buatan');
    assert.deepEqual([...arms.geometry.index.array], [0, 1, 2, 3, 4, 5]);
    assert.equal(suit.geometry.index.count, 12, 'suit asli tidak dipotong untuk kamera luar');
    assert.equal(arms.frustumCulled, false);
    assert.equal(createHelmetArms(new THREE.Mesh()), null, 'aset tanpa rig memakai fallback');
  } finally {
    arms?.geometry.dispose();
    geometry.dispose(); material.dispose();
  }
});

test('Helmet Cam langsung membingkai kedua tangan dan lengan di tiga kelas saat ganti kamera/seek', () => {
  const sample = { x: 0, z: 0, course: 0, speed: 0, lean: 0, accel: 0, brake: 0, yawRate: 0 };
  for (const [classId, hand, sleeve] of [
    ['motogp', new THREE.Vector3(0.24, 0.915, 0.55), new THREE.Vector3(0.4, 1, 0.25)],
    ['moto2', new THREE.Vector3(0.23, 0.83, 0.44), new THREE.Vector3(0.36, 0.97, 0.2)],
    ['moto3', new THREE.Vector3(0.21, 0.76, 0.34), new THREE.Vector3(0.32, 0.89, 0.15)],
  ]) {
    for (const speed of [0, 35, 80]) {
      const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.12, 4200);
      const rig = new CameraRig(camera);
      rig.mode = 'first';
      const bike = { classId, chassis: new THREE.Group() };
      // Replay seek/cut bisa memanggil update dengan dt=0; bingkai tidak boleh
      // tetap sempit selama FOV mengejar nilai target beberapa detik kemudian.
      rig.update(0, { ...sample, speed }, bike);
      assert.ok(camera.fov >= 98 && camera.fov <= 106, `${classId}: FOV helm langsung lebar`);
      camera.updateMatrixWorld(true);
      for (const side of [-1, 1]) {
        const p = hand.clone().setX(side * hand.x).project(camera);
        assert.ok(Math.abs(p.x) < 0.8 && p.y > -0.92 && p.y < 0.15 && p.z < 1,
          `${classId} ${speed} m/s: tangan sisi ${side} di dalam bingkai`);
        const edge = sleeve.clone().setX(side * sleeve.x).project(camera);
        assert.ok(Math.abs(edge.x) < 0.98,
          `${classId} ${speed} m/s: lengan sisi ${side} tidak terpotong tepi horizontal`);
      }
    }
  }
});
