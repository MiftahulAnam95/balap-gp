import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Input } from '../src/game/input.js';
import { CameraRig } from '../src/game/cameraRig.js';

test('orbit sentuh mengesampingkan J/K/L dan bersih saat lepas, pause, atau blur', () => {
  const oldWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const input = new Input(() => {}, () => 'running');
  try {
    const key = new Event('keydown', { cancelable: true });
    Object.defineProperty(key, 'code', { value: 'KeyJ' });
    Object.defineProperty(key, 'repeat', { value: false });
    window.dispatchEvent(key);
    assert.equal(input.read().look, 'left');

    input.setTouchLook(-Math.PI / 3);
    assert.equal(input.read().look, -Math.PI / 3, 'gestur punya prioritas atas tombol');
    input.setTouchLook(0);
    assert.equal(input.read().look, 0, 'sudut nol tidak dianggap lepas');
    input.setTouchLook(9);
    assert.equal(input.read().look, Math.PI, 'drag dibatasi ke belakang');
    input.setTouchLook(null);
    assert.equal(input.read().look, 'left', 'lepas gestur kembali ke keyboard yang masih ditahan');
    input.setTouchLook(Math.PI / 2);
    input.clear();
    assert.equal(input.read().look, null, 'pause/rotasi membersihkan orbit');
    input.setTouchLook(-Math.PI / 2);
    window.dispatchEvent(new Event('blur'));
    assert.equal(input.read().look, null, 'keluar dari tab juga melepas orbit');
  } finally {
    input.dispose();
    globalThis.window = oldWindow;
  }
});

test('sudut sentuh memutar chase cam dan pandangan helmet, lalu kembali ke depan', () => {
  const camera = new THREE.PerspectiveCamera(60, 2, 0.1, 1000);
  const rig = new CameraRig(camera);
  const bike = { chassis: new THREE.Object3D() };
  const s = { x: 0, z: 0, course: 0, speed: 0, lean: 0, brake: 0, yawRate: 0, accel: 0 };
  rig.setLook(Math.PI / 2);
  rig.update(1, s, bike);
  assert.ok(camera.position.x < -2.5, 'chase cam berpindah ke kiri rider');
  rig.setLook(-Math.PI / 2);
  rig.update(1, s, bike);
  assert.ok(camera.position.x > 2.5, 'chase cam dapat digeser ke kanan');
  rig.setLook(null);
  rig.update(1, s, bike);
  assert.ok(Math.abs(camera.position.x) < 0.1, 'chase cam kembali ke belakang');

  rig.toggle();
  rig.setLook(-Math.PI / 2);
  rig.update(1, s, bike);
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).x > 0.9, 'helmet melihat kanan tanpa berpindah dari kokpit');
  rig.setLook(null);
  rig.update(1, s, bike);
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).z > 0.9, 'helmet kembali menghadap depan');
});
