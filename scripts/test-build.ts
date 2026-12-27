// Skrip uji (bukan bagian game): memastikan model motor & scenery terbangun tanpa error runtime.
const fakeCtx = () =>
  new Proxy(
    {},
    {
      get: (_t, p) => {
        if (p === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
        if (p === 'createLinearGradient') return () => ({ addColorStop() {} });
        if (p === 'measureText') return () => ({ width: 10 });
        return () => {};
      },
      set: () => true,
    },
  );
(globalThis as any).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx() }),
};
(globalThis as any).window = globalThis;

import * as THREE from 'three';
import { Track } from '../src/game/track';
import { BikeModel } from '../src/game/bikeModel';
import { buildScenery } from '../src/game/scenery';

const t0 = Date.now();
const track = new Track();
const scene = new THREE.Scene();
buildScenery(scene, track);
const t1 = Date.now();
const bike = new BikeModel();
scene.add(bike.root);
bike.update(1 / 60, {
  x: 0,
  z: 0,
  yaw: 0,
  lean: 0.6,
  pitch: 0.03,
  heave: 0,
  steerAngle: 0.05,
  brake: 0,
  throttle: 1,
  brakeHeat: 0.5,
  wheelAngleF: 1,
  wheelAngleR: 1,
});
bike.update(1 / 60, {
  x: 5,
  z: 5,
  yaw: 1,
  lean: -0.9,
  pitch: -0.02,
  heave: 0.01,
  steerAngle: -0.05,
  brake: 1,
  throttle: 0,
  brakeHeat: 1,
  wheelAngleF: 2,
  wheelAngleR: 2,
});
const t2 = Date.now();

let tris = 0;
let meshes = 0;
let bikeTris = 0;
scene.traverse((o) => {
  const m = o as THREE.Mesh;
  if (m.isMesh) {
    meshes++;
    const g = m.geometry;
    const c = (g.index ? g.index.count : g.attributes.position.count) / 3;
    const n = c * ((m as unknown as THREE.InstancedMesh).isInstancedMesh ? (m as unknown as THREE.InstancedMesh).count : 1);
    tris += n;
    let p: THREE.Object3D | null = m;
    while (p) {
      if (p === bike.root) {
        bikeTris += n;
        break;
      }
      p = p.parent;
    }
    if (!g.attributes.normal) console.warn('tanpa normal:', m.name || g.type);
    if (isNaN(g.boundingSphere?.radius ?? 0)) {
      g.computeBoundingSphere();
      if (isNaN(g.boundingSphere!.radius)) console.warn('bounding sphere NaN pada', g.type);
    }
  }
});
console.log('scenery ms:', t1 - t0, '| bike ms:', t2 - t1);
console.log('meshes:', meshes, '| total triangles:', Math.round(tris), '| bike triangles:', Math.round(bikeTris));
// posisi kamera chase untuk sanity check
const yaw = 0.7;
const fx = Math.sin(yaw);
const fz = Math.cos(yaw);
const cam = new THREE.Vector3(10 - fx * 4.5, 1.7, 20 - fz * 4.5);
const tgt = new THREE.Vector3(10 + fx * 3.5, 0.9, 20 + fz * 3.5);
const dist = cam.distanceTo(tgt);
console.log('kamera chase: jarak ke titik pandang', dist.toFixed(2), '| kamera di belakang motor:', (cam.x - 10) * fx + (cam.z - 20) * fz < 0);
// kiri motor = +X lokal → dunia (cos yaw, -sin yaw)
console.log('vektor kiri:', fz.toFixed(3), (-fx).toFixed(3), '(harus cos, -sin =', Math.cos(yaw).toFixed(3), (-Math.sin(yaw)).toFixed(3), ')');
