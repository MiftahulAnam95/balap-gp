import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTrack } from '../src/game/track.js';
import { BikePhysics } from '../src/game/physics.js';
import { Race } from '../src/game/race.js';
import { RaceReplaySystem } from '../src/game/raceReplay.js';
import { buildTvEdit, ReplaySystem } from '../src/game/replay.js';
import { TAIL_MOUNT } from '../src/game/gyroCamera.js';
import { keepRiderVisible } from '../src/game/tvDirector.js';
import { AIDriver } from '../src/game/ai.js';
import { Sightline } from '../src/game/sightline.js';
import { mockImageElement } from './helpers/mockImageElement.mjs';

// Sirkuit dibangun sungguhan di Node: canvas dan pemanggangan langit WebGL diganti tiruan.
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
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  createElementNS: (_namespace, tag) => tag === 'img' ? mockImageElement() : null,
};
THREE.CubeCamera.prototype.update = () => {};
THREE.PMREMGenerator.prototype.fromScene = () => ({ texture: null, dispose() {} });
THREE.PMREMGenerator.prototype.dispose = () => {};
const { buildEnvironment } = await import('../src/game/environment.js');

const STEP = 1 / 120;
const LAPS = 2;
const RIDERS = ['P', 'A', 'B', 'C', 'D', 'E'].map((id, i) => ({ id, name: `Rider ${id}`, number: i + 1, main: '#000000', accent: '#ffffff' }));

function scenario(trackId) {
  const track = createTrack(trackId);
  const env = buildEnvironment(track, {}, new THREE.Scene());
  const sight = new Sightline(env.root);
  const race = new Race(track, new BikePhysics(track), { player: RIDERS[0], rivals: RIDERS.slice(1), laps: LAPS, difficulty: 70, gridPos: 3, seed: 4, autoPlayer: 75 });
  const replay = new RaceReplaySystem(track);
  replay.sight = sight;
  replay.startRaceRecording(race);
  for (let t = 0; !race.done && t < 900; t += STEP) {
    race.step(STEP);
    if (race.state === 'racing') replay.recordRaceStep(race);
    race.events.length = 0;
  }
  const clip = replay.finishRaceRecording(race);
  replay.startRacePlayback();
  return { track, env, sight, replay, clip };
}

/** Putar replay dengan satu mode kamera dan hitung waktu rider tertutup. */
function watch(replay, clip, mode, closeUp = false) {
  replay.setCameraMode(mode);
  const camera = new THREE.PerspectiveCamera(60, closeUp ? 800 / 360 : 16 / 9, 0.1, 4000);
  const dt = 1 / 15;
  let frames = 0;
  let hidden = 0;
  let longest = 0;
  let run = 0;
  let farthest = 0;
  for (let t = 0; t < clip.riders[0].finishTime; t += dt) {
    replay.time = t;
    replay.evaluateAt(t);
    replay.updateCamera(dt, camera, null, null, closeUp);
    const s = replay.sample;
    const p = camera.position;
    frames++;
    farthest = Math.max(farthest, Math.hypot(p.x - s.x, p.z - s.z));
    if (replay.sight.sees(p.x, p.y, p.z, s.x, s.z)) run = 0;
    else {
      hidden++;
      run += dt;
      longest = Math.max(longest, run);
    }
  }
  return { share: hidden / frames, longest, farthest };
}

const scenes = new Map(['tanjung', 'samudra', 'sentul'].map((id) => [id, scenario(id)]));

test('Gyro Onboard melekat pada socket ekor ketiga kelas saat rebah dan wheelie, horizon tetap rata', () => {
  for (const classId of ['motogp', 'moto2', 'moto3']) {
    const root = new THREE.Group();
    const lean = new THREE.Group();
    const chassis = new THREE.Group();
    const asset = new THREE.Group();
    asset.rotation.y = -Math.PI / 2; // +x glTF menjadi +z game
    const socket = new THREE.Object3D();
    socket.position.set(...TAIL_MOUNT[classId]);
    root.add(lean); lean.add(chassis); chassis.add(asset); asset.add(socket);
    const bike = { classId, chassis, motorAsset: { sockets: { tail: socket } } };
    const replay = new ReplaySystem(scenes.get('tanjung').track);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9);
    replay.mode = 'gyro';
    const positions = [];
    for (const [roll, wheelie] of [[0, 0], [0.8, 0], [-0.7, 0.22]]) {
      root.position.set(140, 0, 230);
      root.rotation.y = 0.4;
      lean.rotation.z = roll;
      chassis.rotation.x = -wheelie;
      chassis.position.y = -0.025;
      replay.sample = { x: 140, z: 230, course: 0.4, lean: roll, v: 42 };
      replay.updateCamera(1 / 60, camera, null, bike);
      const expected = socket.getWorldPosition(new THREE.Vector3());
      assert.ok(camera.position.distanceTo(expected) < 1e-6, `${classId}: kamera melekat tepat pada ekor, bukan offset dari pusat`);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      assert.ok(Math.abs(right.y) < 1e-6, `${classId}: cakrawala stabil walau motor miring ${roll}`);
      positions.push(camera.position.clone());
    }
    assert.ok(positions[0].distanceTo(positions[1]) > 0.1, 'dudukan ikut gerak lean');
    assert.ok(positions[1].distanceTo(positions[2]) > 0.1, 'dudukan ikut gerak wheelie');
    // Kegagalan memuat aset motor tidak mengembalikan offset kamera lama.
    bike.motorAsset = null;
    replay.updateCamera(1 / 60, camera, null, bike);
    const [x, y, z] = TAIL_MOUNT[classId];
    assert.ok(camera.position.distanceTo(chassis.localToWorld(new THREE.Vector3(-z, y, x))) < 1e-6);
  }
});

test('uji garis pandang sepakat dengan raycaster Three.js', () => {
  const { env, sight, track } = scenes.get('tanjung');
  const solid = [];
  env.root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.noSight || o.material.transparent) return;
    o.material.side = THREE.DoubleSide;
    solid.push(o);
  });
  const ray = new THREE.Raycaster();
  let blockedCount = 0;
  let mismatch = 0;
  for (let k = 0; k < 160; k++) {
    // Kamera 25 m di luar lintasan menghadap titik di aspal: sebagian besar melewati tembok.
    const s = (k / 160) * track.length;
    const a = track.pose(s, (k % 2 ? 1 : -1) * 25);
    const b = track.pose(s + (k % 7) * 9, (k % 5) - 2);
    const from = new THREE.Vector3(a.x, 0.8 + (k % 4) * 1.4, a.z);
    const to = new THREE.Vector3(b.x, 0.6, b.z);
    const direction = to.clone().sub(from);
    ray.set(from, direction.clone().normalize());
    ray.far = direction.length() - 0.3;
    const expected = ray.intersectObjects(solid, false).some((h) => h.point.y > -0.01);
    if (expected) blockedCount++;
    if (sight.blocked(from.x, from.y, from.z, to.x, to.y, to.z) !== expected) mismatch++;
  }
  assert.ok(blockedCount > 30, `skenario harus menguji tembok (${blockedCount} terhalang)`);
  assert.ok(mismatch <= 2, `${mismatch} dari 160 sinar berbeda`);
});

test('kamera TV tetap berpindah di lap kedua dan seterusnya', () => {
  for (const [id, { track, replay, clip }] of scenes) {
    const shots = buildTvEdit(clip, replay.tvCams, track.length);
    const secondLap = shots.filter((s) => s.from > clip.duration * 0.55);
    assert.ok(secondLap.length >= 8, `${id}: hanya ${secondLap.length} cut setelah lap 1`);
  }
});

test('rider tidak tertutup pembatas di replay TV (desktop & ponsel) maupun heli', () => {
  for (const [id, { replay, clip }] of scenes) {
    for (const [mode, closeUp] of [['tv', false], ['tv', true], ['heli', false]]) {
      const r = watch(replay, clip, mode, closeUp);
      const label = `${id} ${mode}${closeUp ? ' ponsel' : ''}`;
      assert.ok(r.share < 0.015, `${label}: tertutup ${(r.share * 100).toFixed(1)}% waktu`);
      assert.ok(r.longest <= 0.4, `${label}: tertutup ${r.longest.toFixed(1)} dtk berturut-turut`);
      assert.ok(r.farthest < 260, `${label}: kamera tertinggal ${r.farthest.toFixed(0)} m`);
    }
  }
});

test('replay Time Attack (satu lap) memakai pemeriksaan pandangan yang sama', () => {
  const { track, sight } = scenes.get('sentul');
  const replay = new ReplaySystem(track);
  replay.sight = sight;
  const physics = new BikePhysics(track);
  const driver = new AIDriver(track, physics, { percent: 70, seed: 9 });
  physics.placeAt(0, 0);
  replay.startLap(1);
  let time = 0;
  let prev = physics.loc.s;
  let travelled = 0;
  while (travelled < track.length && time < 200) {
    physics.step(STEP, driver.read(STEP));
    physics.events.length = 0;
    time += STEP;
    let ds = physics.loc.s - prev;
    if (ds < -track.length / 2) ds += track.length;
    prev = physics.loc.s;
    travelled += ds;
    replay.recordStep(physics, time);
  }
  replay.finishLap(physics, { time, best: true });
  assert.ok(replay.startPlayback());
  const clip = { riders: [{ finishTime: replay.activeLap.duration }] };
  const r = watch(replay, clip, 'tv');
  assert.ok(r.share < 0.015 && r.longest <= 0.4, `tertutup ${(r.share * 100).toFixed(1)}%, terlama ${r.longest.toFixed(1)} dtk`);
});

test('tanpa kamera yang bisa melihat, sutradara memasang crane dan tetap selesai', () => {
  const cams = [{ x: 0, y: 3, z: 0, kind: 'TOWER CAM' }, { x: 40, y: 3, z: 0, kind: 'APEX CAM' }];
  const input = { shots: [{ from: 0, cam: 0 }, { from: 6, cam: 1 }], cams, duration: 12, positionAt: (t) => ({ x: t * 5, z: 4 }) };
  // Hanya sudut pandang baru (crane) yang tidak terhalang.
  const onlyCrane = keepRiderVisible({ ...input, sight: { sees: (x, y, z) => !(z === 0 && (x === 0 || x === 40)) } });
  assert.ok(onlyCrane.length > 0 && onlyCrane.every((s) => s.view.kind === 'CRANE CAM'));
  // Semuanya terhalang: tetap harus berakhir dan menutup seluruh durasi, bukan berulang terus.
  const nothing = keepRiderVisible({ ...input, sight: { sees: () => false } });
  assert.ok(nothing.length > 0 && nothing.length < 100);
  assert.equal(nothing[0].from, 0);
});

test('daftar cut TV tidak berkedip dan tidak meloncatkan tinggi kamera di tengah shot', () => {
  for (const [id, { replay, clip }] of scenes) {
    const shots = replay.editLap(clip);
    assert.equal(shots[0].from, 0);
    for (let i = 1; i < shots.length; i++) {
      assert.ok(shots[i].from - shots[i - 1].from >= 0.9, `${id}: shot ${i - 1} hanya ${(shots[i].from - shots[i - 1].from).toFixed(2)} dtk`);
      assert.notEqual(shots[i].view, shots[i - 1].view, `${id}: kamera sama dipecah jadi dua shot`);
    }
  }
});
