import * as THREE from 'three';

const screenPoint = new THREE.Vector3();

/**
 * Pada replay TV lensa tele bisa membesarkan motor yang berjarak ratusan meter.
 * Jarak dunia saja tidak cukup untuk menentukan LOD: roda/rider yang terlihat
 * harus mengikuti sampel 60 Hz setiap frame, sedangkan motor di luar layar
 * tetap boleh bergiliran demi frame rate ponsel.
 */
export function replayPoseInterval(camera, sample, dist, ahead) {
  const heightOnScreen = 1.7 / (Math.max(dist, 1) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  // Siluet AI setinggi beberapa piksel masih memperlihatkan perpindahan badan
  // dalam shot TV/chase. Update pose 60 Hz mulai ~1% tinggi layar, bukan hanya
  // subjek yang sangat dekat; motor di luar frustum tetap memakai LOD murah.
  if (ahead > 0 && heightOnScreen > 0.01) {
    screenPoint.set(sample.x, 0.8, sample.z).project(camera);
    if (screenPoint.z >= -1 && screenPoint.z <= 1
      && Math.abs(screenPoint.x) < 1.1 + heightOnScreen
      && Math.abs(screenPoint.y) < 1.1 + heightOnScreen) return 1;
  }
  return sample.v < 1 || ahead < -0.5 ? 4 : dist < 16 ? 1 : dist < 60 ? 2 : dist < 160 ? 3 : 5;
}
