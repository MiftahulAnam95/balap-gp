import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTrack } from '../src/game/track.js';
import { BikePhysics } from '../src/game/physics.js';
import { CameraRig } from '../src/game/cameraRig.js';
import { Sightline } from '../src/game/sightline.js';
import { mockImageElement } from './helpers/mockImageElement.mjs';

const gradient = { addColorStop() {} };
const context = new Proxy({}, {
  get: (_, k) => {
    if (k === 'createImageData' || k === 'getImageData') return (a, b, c, d) => ({ data: new Uint8ClampedArray(4 * (c ?? a) * (d ?? b)) });
    if (k === 'measureText') return () => ({ width: 10 });
    if (/Gradient|Pattern/.test(String(k))) return () => gradient;
    return () => {};
  },
  set: () => true,
});

// Sudut menyilang di ujung pitwall, bukan motor yang berjalan sejajar pada
// dinding tengah. Kasus ini menembus bantalan ujung / tiang papan jarak rem
// dan semula membuat ray kamera bernilai hampir nol (kamera masuk ke rider).
test('chase cam Sentul, Samudra, Tanjung aman ketika motor menyilang ujung pitwall', async () => {
  const previousDocument = globalThis.document;
  const originalUpdate = THREE.CubeCamera.prototype.update;
  const originalFromScene = THREE.PMREMGenerator.prototype.fromScene;
  const originalDispose = THREE.PMREMGenerator.prototype.dispose;
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
    createElementNS: (_namespace, tag) => tag === 'img' ? mockImageElement() : null,
  };
  THREE.CubeCamera.prototype.update = () => {};
  THREE.PMREMGenerator.prototype.fromScene = () => ({ texture: null, dispose() {} });
  THREE.PMREMGenerator.prototype.dispose = () => {};
  try {
    const { buildEnvironment } = await import('../src/game/environment.js');
    for (const { id, end, offset, angle, speed } of [
      { id: 'sentul', end: 'sWall0', offset: -15, angle: -0.7, speed: 28 },
      { id: 'samudra', end: 'sWall0', offset: -15, angle: 0.7, speed: 28 },
      { id: 'tanjung', end: 'sWall1', offset: -6, angle: 1.2, speed: 8 },
    ]) {
      const track = createTrack(id);
      const env = buildEnvironment(track, {}, new THREE.Scene());
      try {
        const sight = new Sightline(env.root);
        const s0 = track.pit[end] + offset;
        const index = Math.floor(s0 / track.ds) % track.N;
        const d = track.pit.wallIn[index] - track.pit.side * 0.78;
        const p = new BikePhysics(track);
        p.placeAt(s0, d);
        p.course = track.pose(s0, d).heading + angle;
        p.v = speed;
        const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.12, 4200);
        const rig = new CameraRig(cam);
        rig.setTrack(track, sight);
        const model = { chassis: new THREE.Object3D() };
        const previous = new THREE.Vector2();
        let maxRelativeJump = 0;
        let capGap = Infinity;
        let touches = 0;
        for (let tick = 0; tick < 240; tick++) {
          const x = p.x, z = p.z, before = p.v;
          p.step(1 / 120, { throttle: 0.35, brake: 0, rearBrake: 0, steer: track.pit.side * 0.7 });
          assert.ok(Math.hypot(p.x - x, p.z - z) - before / 120 < 0.25, `${id} tick ${tick}: tidak boleh teleport saat menabrak cap`);
          if (p.wallTouch) touches++;
          for (const cap of track.pit.endCaps) {
            const dx = p.x - cap.x, dz = p.z - cap.z;
            const along = dx * cap.tx + dz * cap.tz;
            const across = -dx * cap.tz + dz * cap.tx;
            capGap = Math.min(capGap, Math.hypot(Math.max(0, Math.abs(along) - 0.6), Math.max(0, Math.abs(across) - 0.425)));
          }
          if (tick % 2 === 0) continue;
          rig.update(1 / 60, { x: p.x, z: p.z, s: p.loc.s, course: p.course,
            speed: p.v, lean: p.lean, brake: p.brakeF, accel: p.accel, yawRate: p.yawRate }, model);
          const xRelative = cam.position.x - p.x, zRelative = cam.position.z - p.z;
          if (tick > 1) maxRelativeJump = Math.max(maxRelativeJump, Math.hypot(xRelative - previous.x, zRelative - previous.y));
          previous.set(xRelative, zRelative);
          assert.ok(Math.hypot(xRelative, zRelative) > 2, `${id} frame ${tick}: kamera tidak menempel pada motor`);
          assert.equal(sight.cast(p.x, 0.75, p.z, cam.position.x, 0.75, cam.position.z), 1,
            `${id} frame ${tick}: rider tetap terlihat dari kamera`);
        }
        assert.ok(touches > 40, `${id}: motor benar-benar membentur wall`);
        assert.ok(capGap >= 0.749, `${id}: motor jangan masuk ke dalam bantalan ujung (${capGap})`);
        assert.ok(maxRelativeJump < 0.25, `${id}: kamera tersentak ${maxRelativeJump.toFixed(3)} m/frame`);
      } finally {
        env.dispose();
      }
    }
  } finally {
    globalThis.document = previousDocument;
    THREE.CubeCamera.prototype.update = originalUpdate;
    THREE.PMREMGenerator.prototype.fromScene = originalFromScene;
    THREE.PMREMGenerator.prototype.dispose = originalDispose;
  }
});
