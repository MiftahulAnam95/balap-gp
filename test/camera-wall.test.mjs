import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTrack } from '../src/game/track.js';
import { CameraRig } from '../src/game/cameraRig.js';
import { Sightline } from '../src/game/sightline.js';
import { BikePhysics } from '../src/game/physics.js';
import { mockImageElement } from './helpers/mockImageElement.mjs';

const dt = 1 / 60;
const bike = { chassis: new THREE.Object3D() };
const ids = ['tanjung', 'samudra', 'sentul'];

function chase(track, distance, d, lean, sight = null) {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.12, 4200);
  const rig = new CameraRig(camera);
  rig.setTrack(track, sight);
  const pose = track.pose(distance, d);
  const sample = { x: pose.x, z: pose.z, s: distance % track.length, course: pose.heading, speed: 65, lean, accel: 0, brake: 0, yawRate: 0 };
  for (let k = 0; k < 120; k++) rig.update(dt, sample, bike);
  const loc = track.locate(camera.position.x, camera.position.z, Math.floor(sample.s / track.ds), {});
  return { camera, rig, sample, loc };
}

test('kamera chase tidak masuk dinding pitwall atau pagar luar ketika motor rebah, di semua sirkuit', () => {
  for (const id of ids) {
    const track = createTrack(id);
    const s = (track.pit.sGar0 + track.pit.sGar1) / 2;
    const i = Math.floor((s % track.length) / track.ds) % track.N;
    // Pagar luar di depan garasi memang sengaja terbuka. Ambil ruas lurus lain
    // yang benar-benar memiliki pagar pada kedua sisi.
    const outerI = Array.from({ length: track.N }, (_, n) => n).find((n) =>
      !track.pit.active[n] &&
      !track.pit.active[(n + 20) % track.N] && !track.pit.active[(n + track.N - 20) % track.N] &&
      Math.abs(track.k[n]) < 0.0006 &&
      track.sides.every((sd) => [n, (n + 1) % track.N, (n + 2) % track.N].every((q) => sd.visible[q])));
    assert.notEqual(outerI, undefined, `${id}: ruas pagar luar tersedia`);
    const outerS = outerI * track.ds;
    const D = track.pit.side;
    const cases = [
      ['sisi trek pitwall', s, track.pit.wallIn[i] - D * 0.77, D * 1.1,
        D < 0 ? 'min' : 'max', (loc) => track.pit.wallIn[loc.i]],
      ['sisi jalan pit', s, track.pit.wallOut[i] + D * 0.77, -D * 1.1,
        D < 0 ? 'max' : 'min', (loc) => track.pit.wallOut[loc.i]],
      ['pagar sisi luar kiri', outerS, -track.sides[0].wall[outerI] + 0.77, -1.1, 'min', (loc) => -track.sides[0].wall[loc.i]],
      ['pagar sisi luar kanan', outerS, track.sides[1].wall[outerI] - 0.77, 1.1, 'max', (loc) => track.sides[1].wall[loc.i]],
    ];
    for (const [name, position, d, lean, side, wallAt] of cases) {
      const { camera, sample, loc } = chase(track, position, d, lean);
      const wall = wallAt(loc);
      const gap = side === 'min' ? loc.d - wall : wall - loc.d;
      assert.ok(gap > 0.42, `${id} ${name}: lensa terlalu dekat wall (${gap.toFixed(3)} m)`);
      assert.ok(gap < 2, `${id} ${name}: lensa terlalu jauh dari motor`);
      assert.ok(Math.hypot(camera.position.x - sample.x, camera.position.z - sample.z) > 2,
        `${id} ${name}: rider masih terlihat dari belakang`);
    }
  }
});

test('helmet cam tidak masuk pitwall; arah pandang kepala tetap sama setelah digeser', () => {
  const track = createTrack('tanjung');
  const s = (track.pit.sGar0 + track.pit.sGar1) / 2;
  const i = Math.floor((s % track.length) / track.ds) % track.N;
  for (const [d, lean, wall, direction] of [
    [track.pit.wallIn[i] + 0.76, -1.1, track.pit.wallIn[i], 1],
    [track.pit.wallOut[i] - 0.76, 1.1, track.pit.wallOut[i], -1],
  ]) {
    const pose = track.pose(s, d);
    const helmet = { chassis: new THREE.Object3D() };
    helmet.chassis.position.set(pose.x, 0, pose.z);
    helmet.chassis.rotation.order = 'YXZ';
    helmet.chassis.rotation.y = pose.heading;
    helmet.chassis.rotation.z = lean;
    const sample = { x: pose.x, z: pose.z, s: s % track.length, course: pose.heading, speed: 65, lean, brake: 0, yawRate: 0, accel: 0 };
    const outsideCamera = new THREE.PerspectiveCamera(60, 16 / 9, 0.12, 4200);
    const outsideRig = new CameraRig(outsideCamera);
    outsideRig.mode = 'first';
    outsideRig.update(dt, sample, helmet);
    const outside = track.locate(outsideCamera.position.x, outsideCamera.position.z, i, {});
    assert.ok(direction * (outside.d - wall) < 0, 'skenario harus menembus dinding sebelum koreksi');

    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.12, 4200);
    const rig = new CameraRig(camera);
    rig.setTrack(track, null);
    rig.mode = 'first';
    rig.update(dt, sample, helmet);
    const loc = track.locate(camera.position.x, camera.position.z, i, {});
    assert.ok(direction * (loc.d - wall) >= 0.49, 'lensa helm dijauhkan dari wall');
    assert.ok(camera.position.y - outsideCamera.position.y > 0.5, 'lensa terangkat di atas cockpit, bukan masuk ke dalam rider');
    const originalDirection = outsideCamera.getWorldDirection(new THREE.Vector3());
    const newDirection = camera.getWorldDirection(new THREE.Vector3());
    assert.ok(originalDirection.dot(newDirection) > 0.99999, 'pandangan tetap mengarah sesuai kepala');
  }
});

test('koreksi kamera pulih perlahan saat motor tidak lagi condong ke pitwall', () => {
  const track = createTrack('tanjung');
  const s = (track.pit.sGar0 + track.pit.sGar1) / 2;
  const i = Math.floor((s % track.length) / track.ds) % track.N;
  const { camera, rig, sample } = chase(track, s, track.pit.wallIn[i] + 0.76, -1.1);
  assert.ok(rig.wallOffset > 0.4);
  const offsets = [];
  sample.lean = 0;
  for (let k = 0; k < 90; k++) {
    rig.update(dt, sample, bike);
    offsets.push(rig.wallOffset);
    const loc = track.locate(camera.position.x, camera.position.z, i, {});
    assert.ok(loc.d >= track.pit.wallIn[loc.i] + 0.47, `frame ${k}: kamera melintasi pitwall`);
  }
  assert.ok(offsets[1] < offsets[0], 'offset mengecil segera setelah menjauh');
  assert.ok(offsets.every((v, k) => k === 0 || v <= offsets[k - 1] + 0.0001), 'offset tidak memompa');
  assert.ok(offsets.at(-1) < 0.01, 'offset kembali nol dengan mulus');
});

test('kamera tetap mulus saat motor bergerak dan terus bersentuhan dengan pitwall', () => {
  for (const id of ids) {
    const track = createTrack(id);
    const bikePhysics = new BikePhysics(track);
    const s = (track.pit.sGar0 + track.pit.sGar1) / 2;
    const i = Math.floor((s % track.length) / track.ds) % track.N;
    const D = track.pit.side;
    bikePhysics.placeAt(s, track.pit.wallIn[i] - D * 0.77);
    bikePhysics.v = 18;
    bikePhysics.lean = D * 0.65;
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.12, 4200);
    const rig = new CameraRig(camera);
    rig.setTrack(track, null);
    let minGap = Infinity;
    let maxJump = 0;
    let wallFrames = 0;
    const last = new THREE.Vector3();
    for (let k = 0; k < 600; k++) {
      bikePhysics.step(1 / 120, { throttle: 0.25, brake: 0, rearBrake: 0, steer: D * 0.65 });
      if (k % 2 === 0) continue;
      const p = bikePhysics;
      rig.update(dt, { x: p.x, z: p.z, s: p.loc.s, course: p.course, speed: p.v, lean: p.lean,
        brake: p.brakeF, accel: p.accel, yawRate: p.yawRate }, bike);
      const loc = track.locate(camera.position.x, camera.position.z, p.loc.i, {});
      if (track.pit.wall[loc.i]) {
        minGap = Math.min(minGap, (track.pit.wallIn[loc.i] - loc.d) * D);
        wallFrames++;
      }
      if (k > 1) maxJump = Math.max(maxJump, camera.position.distanceTo(last));
      last.copy(camera.position);
    }
    assert.ok(bikePhysics.wallTouch > 0 && wallFrames > 250, `${id}: motor benar-benar menempel dinding`);
    assert.ok(minGap >= 0.48, `${id}: kamera menembus pitwall saat bergerak (${minGap.toFixed(3)} m)`);
    assert.ok(maxJump < 0.5, `${id}: kamera tersentak ${maxJump.toFixed(3)} m dalam 1 frame`);
  }
});

test('raycast geometri nyata memastikan kamera dan rider tetap di sisi pitwall yang sama', async () => {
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
  const originalDocument = globalThis.document;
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
  let env;
  try {
    const { buildEnvironment } = await import('../src/game/environment.js');
    const track = createTrack('tanjung');
    env = buildEnvironment(track, {}, new THREE.Scene());
    const sight = new Sightline(env.root);
    const s = (track.pit.sGar0 + track.pit.sGar1) / 2;
    const i = Math.floor((s % track.length) / track.ds) % track.N;
    for (const [d, lean] of [[track.pit.wallIn[i] + 0.77, -1.1], [track.pit.wallOut[i] - 0.77, 1.1]]) {
      const { camera, sample } = chase(track, s, d, lean, sight);
      assert.equal(sight.cast(sample.x, 0.75, sample.z, camera.position.x, 0.75, camera.position.z), 1,
        `d=${d}: kamera tidak lagi tersembunyi di balik permukaan pitwall`);
    }
  } finally {
    env?.dispose();
    globalThis.document = originalDocument;
    THREE.CubeCamera.prototype.update = originalUpdate;
    THREE.PMREMGenerator.prototype.fromScene = originalFromScene;
    THREE.PMREMGenerator.prototype.dispose = originalDispose;
  }
});
