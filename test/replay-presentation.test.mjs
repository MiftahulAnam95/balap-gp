import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { replayPoseInterval } from '../src/game/replayPose.js';

// Pemilihan LOD memakai ukuran proyeksi, bukan jarak meter saja: motor yang
// berada dalam bidikan telephoto juga perlu roda, rider, dan suspensi 60 Hz.
test('pose AI yang terlihat di replay TV diperbarui tiap frame; di luar layar tetap hemat', () => {
  const camera = new THREE.PerspectiveCamera(7, 16 / 9, 0.12, 4200);
  camera.position.set(0, 2.5, 0);
  camera.lookAt(0, 0.8, -220);
  camera.updateMatrixWorld();
  const fwd = camera.getWorldDirection(new THREE.Vector3());
  const cadence = (x, z, v = 45) => {
    const sample = { x, z, v };
    const dist = camera.position.distanceTo(new THREE.Vector3(x, 0, z));
    const ahead = x * fwd.x + z * fwd.z;
    return replayPoseInterval(camera, sample, dist, ahead);
  };
  assert.equal(cadence(3, -180), 1, 'lensa TV sempit masih memperlihatkan motor jauh');
  assert.ok(cadence(130, -180) > 1, 'motor di luar layar tidak membebani IK setiap frame');
  assert.equal(cadence(2, -180, 0), 1, 'saat grid diam rider dalam frame tetap halus');

  camera.fov = 75;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  assert.equal(cadence(1, -14), 1, 'motor dekat di chase cam tetap mulus');
  assert.equal(cadence(0, -100), 1, 'AI kecil di layar (sekitar 1% tinggi) tetap 60 Hz saat chicane');
  assert.ok(cadence(0, -350) > 1, 'silhouette hanya beberapa piksel tetap memakai LOD');
});
