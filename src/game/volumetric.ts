// Volumetric light (god rays di layar): memproyeksikan posisi matahari ke UV
// layar untuk dipakai post-process shader memancarkan cahaya langit ke arah
// matahari. Objek di antara piksel dan matahari membentuk shaft cahaya.
import * as THREE from 'three';

const _camPos = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _point = new THREE.Vector3();

/** UV layar matahari + facing (dot arah kamera → matahari; >0 berarti di depan kamera). */
export function sunScreenInfo(camera: THREE.Camera, sunDir: THREE.Vector3): { uv: THREE.Vector2; facing: number } {
  camera.getWorldPosition(_camPos);
  camera.getWorldDirection(_camDir);
  camera.updateMatrixWorld();
  _point.copy(sunDir).multiplyScalar(600).add(_camPos);
  _point.project(camera);
  return {
    uv: new THREE.Vector2(_point.x * 0.5 + 0.5, _point.y * 0.5 + 0.5),
    facing: _camDir.dot(sunDir),
  };
}
