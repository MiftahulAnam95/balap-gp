import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { opaqueBoxWalls, wallOccludesBox, StaticOcclusionCuller, splitTrackRibbon, configureTreeShadowCulling, SHADOW_TREE_LAYER } from '../src/game/occlusionCulling.js';

const box = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(
  new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));

// Tembok lebar 12 m, tinggi 8 m, dengan arah pandang sepanjang -Z.
const wall = { ax: -6, az: 0, bx: 6, bz: 0, bottom: 0, top: 8 };
const camera = new THREE.Vector3(0, 2, -10);

test('hanya AABB yang SEPENUHNYA tertutup dinding padat yang ditolak', () => {
  assert.equal(wallOccludesBox(camera, wall, box(-1, 0, 8, 1, 2, 10)), true);
  for (const candidate of [
    box(-1, 7, 8, 1, 18, 10), // ujung pohon terlihat di atas atap
    box(9, 0, 8, 11, 2, 10), // ujung samping terlihat
    box(-1, 0, -6, 1, 2, -4), // satu sisi dengan kamera
    box(-12, 0, 8, 12, 2, 10), // hanya tengah yang tersembunyi
  ]) assert.equal(wallOccludesBox(camera, wall, candidate), false);
  assert.equal(wallOccludesBox(new THREE.Vector3(0, 2, 0.2), wall, box(-1, 0, 8, 1, 2, 10)), false,
    'kamera menempel tembok tidak memunculkan pop-in');
  assert.equal(wallOccludesBox(new THREE.Vector3(0, 2, 10), wall, box(-1, 0, -10, 1, 2, -8)), true,
    'wajah belakang beton juga menutupi objek');
  assert.equal(wallOccludesBox(camera, wall, box(-1, 0, 8, 1, 2, 10)), true,
    'kembali ke kamera awal tidak meninggalkan state');
});

test('celah antara dua bangunan tidak dianggap tembok utuh; kamera samping/atas terbuka', () => {
  const left = { ...wall, ax: -6, bx: -0.4 };
  const right = { ...wall, ax: 0.4, bx: 6 };
  const throughGap = box(-0.3, 0, 8, 0.3, 2, 10);
  assert.equal([left, right].some((w) => wallOccludesBox(camera, w, throughGap)), false);
  assert.equal(wallOccludesBox(new THREE.Vector3(10, 2, -2), wall, box(9, 0, 8, 11, 2, 10)), false);
  assert.equal(wallOccludesBox(new THREE.Vector3(0, 12, -10), wall, box(-1, 8, 8, 1, 10, 10)), false);
});

test('registrasi kotak konkret menghasilkan empat muka dalam koordinat dunia', () => {
  const geometry = new THREE.BoxGeometry(12, 8, 0.4).translate(0, 4, 0);
  const matrix = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(5, 0, 10);
  const walls = opaqueBoxWalls(geometry, matrix);
  assert.equal(walls.length, 4);
  assert.ok(walls.every((w) => w.bottom === 0 && w.top === 8));
  assert.ok(walls.some((w) => wallOccludesBox(new THREE.Vector3(-5, 2, 10), w,
    box(14, 0, 9, 16, 2, 11))));
});

test('culler memulihkan benda saat kamera pindah, tier naik, dan foto/replay membutuhkan semua benda', () => {
  const root = new THREE.Group();
  const road = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 2));
  road.position.set(0, 1, 45);
  road.castShadow = false;
  root.add(road);
  const cam = new THREE.PerspectiveCamera(65, 1.8, 0.1, 500);
  cam.position.set(0, 2, -10);
  cam.lookAt(0, 1, 45);
  const culler = new StaticOcclusionCuller(root, [wall], [road]);
  culler.update(cam, true);
  assert.equal(road.visible, false);
  cam.position.set(15, 2, -10);
  cam.lookAt(0, 1, 45);
  culler.update(cam, true);
  assert.equal(road.visible, true);
  cam.position.set(0, 2, -10);
  cam.lookAt(0, 1, 45);
  culler.update(cam, true);
  assert.equal(road.visible, false);
  culler.update(cam, false);
  assert.equal(road.visible, true, 'perubahan mode langsung mengembalikan objek');
});

test('tier mobile memilih tepat satu sumber bayangan; mesh halus tidak masuk kamera utama/refleksi', () => {
  const shadowCamera = new THREE.OrthographicCamera();
  const mainCamera = new THREE.PerspectiveCamera();
  const reflectionCamera = new THREE.PerspectiveCamera();
  reflectionCamera.layers.set(1);
  const coarse = [new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 5)];
  const fine = new THREE.InstancedMesh(coarse[0].geometry, coarse[0].material, 5);
  fine.castShadow = true;
  fine.layers.set(SHADOW_TREE_LAYER);
  assert.equal(mainCamera.layers.test(fine.layers), false);
  assert.equal(reflectionCamera.layers.test(fine.layers), false);
  configureTreeShadowCulling(shadowCamera, coarse, true);
  assert.equal(coarse[0].castShadow, false);
  assert.equal(shadowCamera.layers.test(fine.layers), true);
  configureTreeShadowCulling(shadowCamera, coarse, false);
  assert.equal(coarse[0].castShadow, true);
  assert.equal(shadowCamera.layers.test(fine.layers), false);
  coarse[0].geometry.dispose();
  coarse[0].material.dispose();
  coarse[0].dispose();
  fine.dispose();
});

test('sektor ribbon menyimpan semua segitiga, UV, warna dan normal tanpa jahitan', () => {
  const columns = 3;
  const rows = 8;
  const g = new THREE.BufferGeometry();
  const positions = [];
  const uv = [];
  const color = [];
  const normal = [];
  const idx = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    positions.push(c, r * 2, r % 2);
    uv.push(c / 3, r / rows);
    color.push(r / rows, c / 3, 1);
    normal.push(0, 1, 0);
  }
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < columns - 1; c++) {
    const a = r * columns + c;
    idx.push(a, a + 1, a + columns, a + 1, a + columns + 1, a + columns);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(idx);
  const chunks = splitTrackRibbon(g, columns, 2);
  assert.equal(chunks.length, 4);
  assert.equal(chunks.reduce((sum, chunk) => sum + chunk.index.count, 0), g.index.count);
  const original = [];
  const split = [];
  const read = (geometry, out) => {
    for (let i = 0; i < geometry.index.count; i++) {
      const n = geometry.index.getX(i);
      for (const key of ['position', 'uv', 'color', 'normal']) {
        const a = geometry.attributes[key];
        for (let k = 0; k < a.itemSize; k++) out.push(a.array[n * a.itemSize + k]);
      }
    }
  };
  read(g, original);
  chunks.forEach((chunk) => read(chunk, split));
  assert.deepEqual(split, original);
  assert.throws(() => splitTrackRibbon(new THREE.BufferGeometry(), 3, 2));
  g.dispose();
  chunks.forEach((chunk) => chunk.dispose());
});
