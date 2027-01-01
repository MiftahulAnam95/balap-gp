import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Input } from '../src/game/input.js';
import { BikePhysics, STANDING_WHEELIE } from '../src/game/physics.js';
import { standingWheelieAmount } from '../src/game/riderPose.js';
import { wheelieSteerCorrection } from '../src/game/wheelieSteer.js';
import { ReplaySystem } from '../src/game/replay.js';
import { createTrack, SURFACE } from '../src/game/track.js';

const DT = 1 / 120;
const GO = { throttle: 1, brake: 0, rearBrake: 0, steer: 0, wheelie: 1 };
const track = createTrack('samudra');

function bike(classId = 'motogp', speed = 20) {
  const p = new BikePhysics(track, classId);
  p.placeAt(70, 0); // lurus utama, jauh dari tikungan dan pitwall
  p.v = speed;
  p.gear = 2;
  p.rpm = p.gearRpm(2);
  return p;
}

function run(p, frames, input = GO) {
  const trace = [];
  for (let i = 0; i < frames; i++) {
    p.step(DT, input);
    trace.push(p.wheelie);
  }
  return trace;
}

test('↓ menahan wheelie sementara S tetap rem depan; tombol sentuh dapat digabung dengan gas/belok', () => {
  const originalWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const input = new Input(() => {}, () => 'running');
  const key = (type, code) => {
    const e = new Event(type, { cancelable: true });
    Object.defineProperties(e, { code: { value: code }, repeat: { value: false } });
    window.dispatchEvent(e);
    return e;
  };
  try {
    assert.equal(key('keydown', 'ArrowDown').defaultPrevented, true, 'tidak menggulir halaman saat balapan');
    assert.equal(input.read().wheelie, 1);
    assert.equal(input.read().brake, 0, '↓ bukan lagi rem');
    key('keydown', 'ArrowUp');
    key('keydown', 'KeyS');
    assert.equal(input.read().throttle, 1);
    assert.equal(input.read().brake, 1, 'S tetap rem depan');
    key('keyup', 'KeyS');
    assert.equal(input.read().wheelie, 1);
    assert.equal(input.read().brake, 0);
    key('keyup', 'ArrowDown');
    assert.equal(input.read().wheelie, 0);
    input.setTouch('wheelie', true);
    input.setTouch('throttle', true);
    input.setTouch('left', true);
    assert.deepEqual([input.read().wheelie, input.read().throttle, input.read().steer], [1, 1, -1]);
    input.setTouch('wheelie', false);
    assert.equal(input.read().wheelie, 0, 'lepas sentuhan langsung melepas permintaan');
    window.dispatchEvent(new Event('blur'));
    assert.deepEqual([input.read().wheelie, input.read().throttle, input.read().steer], [0, 0, 0]);
  } finally {
    input.dispose();
    globalThis.window = originalWindow;
  }
});

test('wheelie berdiri perlu gas, kecepatan, dan tahan tombol; naik berat, dibatasi, lalu mendarat bertahap', () => {
  for (const classId of ['motogp', 'moto2', 'moto3']) {
    const noButton = bike(classId);
    run(noButton, 210, { ...GO, wheelie: 0 });
    assert.ok(noButton.wheelie < 0.11, `${classId}: gas biasa tidak mengangkat roda tinggi`);

    const low = bike(classId, 0);
    run(low, 70);
    assert.equal(low.wheelieCharge, 0, `${classId}: di grid tidak bisa wheelie`);
    const noGas = bike(classId);
    run(noGas, 150, { ...GO, throttle: 0 });
    assert.equal(noGas.wheelieCharge, 0, `${classId}: tombol saja tidak cukup`);
    const brake = bike(classId);
    run(brake, 150, { ...GO, brake: 1 });
    assert.equal(brake.wheelieCharge, 0, `${classId}: rem membatalkan wheelie`);

    const p = bike(classId);
    const rise = run(p, 260);
    assert.ok(rise[35] < 0.035, `${classId}: belum terangkat nyata pada ketukan singkat`);
    assert.ok(rise[130] > 0.27 && rise[230] > 0.69, `${classId}: setelah ~1-2 dtk roda naik dan rider berdiri`);
    const peak = Math.max(...rise);
    assert.ok(peak > 0.9 && peak <= STANDING_WHEELIE.maxPitch + 1e-9,
      `${classId}: roda depan naik ~55° alih-alih batas lama 37°`);
    assert.ok(1.44 * Math.sin(peak) > 1.12, `${classId}: as depan lebih dari satu meter di atas as belakang`);
    assert.ok(Math.max(...rise.slice(1).map((v, i) => Math.abs(v - rise[i]))) < 0.009,
      `${classId}: sudut berubah sedikit per frame, tidak melompat`);
    assert.equal(standingWheelieAmount(rise[35]), 0);
    assert.ok(standingWheelieAmount(rise[230]) > 0.95);
    const full = run(p, 100);
    assert.ok(full.at(-1) > 0.985 && full.at(-1) <= STANDING_WHEELIE.maxPitch,
      `${classId}: sudut maksimum ~57° benar-benar dapat dicapai setelah ditahan`);

    const release = run(p, 160, { ...GO, throttle: 0, wheelie: 0 });
    assert.ok(release[15] > 0.18 && release[15] < full.at(-1), `${classId}: mendarat, bukan snap`);
    assert.ok(Math.max(...release.slice(1).map((v, i) => Math.abs(v - release[i]))) < 0.009,
      `${classId}: landing dari ketinggian baru tetap halus per frame`);
    assert.ok(release[145] < 0.04, `${classId}: kedua roda kembali menapak setelah pitch yang lebih tinggi`);
    assert.equal(p.wheelieCharge, 0);
    p.placeAt(80);
    assert.deepEqual([p.wheelie, p.wheelieCharge, p.wheelieVelocity], [0, 0, 0], 'restart bersih');
  }
});

test('MotoGP bisa dipancing pada laju menengah-tinggi, tetap butuh tahan gas dan tidak instan', () => {
  // MotoGP berakselerasi cepat melewati 45–54 m/s: sebelumnya sudut puncak dari
  // 45 m/s hanya ~0,15 rad karena batas 54 m/s tercapai sebelum motor sempat bangun.
  assert.equal(STANDING_WHEELIE.maxSpeed, 54, 'jendela Moto3 tidak ikut berubah');
  assert.equal(STANDING_WHEELIE.motogpMaxSpeed, 62);
  const medium = run(bike('motogp', 40), 270);
  const fast = run(bike('motogp', 45), 270);
  const tooFast = run(bike('motogp', 55), 270);
  assert.ok(medium[35] < 0.035 && fast[35] < 0.035, 'ketukan singkat belum mengangkat depan');
  assert.ok(Math.max(...medium) > 0.52 && Math.max(...fast) > 0.39,
    'di 144–162 km/jam rider masih bisa berdiri setelah mengisi charge');
  assert.ok(Math.max(...tooFast) < 0.15, 'di 198 km/jam yang masih berakselerasi tidak langsung wheelie penuh');
  assert.ok(Math.max(...fast.slice(1).map((v, i) => Math.abs(v - fast[i]))) < 0.009,
    'angin dan pegas naik bertahap, bukan snap');
  const highMoto3 = bike('moto3', 59);
  highMoto3.throttle = 1;
  highMoto3.accel = 4;
  highMoto3.updateSuspension(DT, { rough: 0.12 }, 0, GO);
  assert.equal(highMoto3.wheelieCharge, 0, 'Moto3 tetap menolak charge di atas jendela lamanya');
});

test('kehilangan pegangan di tikungan / permukaan lepas menghentikan pengisian wheelie', () => {
  for (const surface of [SURFACE.TRACK, SURFACE.GRAVEL]) {
    const p = bike();
    p.lean = 0.4;
    p.throttle = 1;
    p.accel = 5;
    p.surface = surface;
    const surf = { rough: 0.12 };
    for (let i = 0; i < 130; i++) p.updateSuspension(DT, surf, 0, GO);
    assert.equal(p.wheelieCharge, 0, `lean/gravel (${surface}) tidak boleh mengisi charge`);
  }
});

test('stang wheelie mengoreksi yaw/lean/steer nyata, bukan berayun menurut putaran ban', () => {
  for (const pitch of [-0.04, 0, 0.05, 0.1]) {
    assert.equal(wheelieSteerCorrection(pitch, 0.15, 0.5, 0.2), 0,
      'di tanah koreksi steering wheelie tidak dipakai');
  }
  assert.ok(Math.abs(wheelieSteerCorrection(0.8, 0, 0, 0)) < 1e-12,
    'wheelie lurus seimbang tidak berayun tanpa penyimpangan fisik');
  const toRight = wheelieSteerCorrection(0.5, 0.15, 0.5, 0.2);
  const toLeft = wheelieSteerCorrection(0.5, -0.15, -0.5, -0.2);
  assert.ok(toRight < -0.1 && toLeft > 0.1 && Math.abs(toRight + toLeft) < 1e-12,
    'ban depan/clip-on memberi koreksi kecil yang simetris sesuai gerak motor');
  assert.ok(Math.abs(wheelieSteerCorrection(0.17, 0.15, 0.5, 0.2)) < Math.abs(toRight) * 0.2,
    'koreksi dibangun bertahap bersama tinggi roda');
  assert.equal(wheelieSteerCorrection(0.38, 0.15, 0.5, 0.2), toRight,
    'amplitudo tidak terus membesar di atas sudut roda tertentu');
  assert.ok(wheelieSteerCorrection(0.5, 0.15, 0, 0) < -0.025,
    'kemiringan saja menimbulkan counter-steer, bukan hanya tombol');
  assert.ok(Math.abs(wheelieSteerCorrection(1, 0.6, 1, 0.8)) <= 0.14,
    'grip dan tangan IK tetap dalam jangkauan pada gerak ekstrem');
  let previous = wheelieSteerCorrection(0.08, 0.15, 0.5, 0.2);
  for (let pitch = 0.081; pitch < 0.45; pitch += 0.001) {
    const next = wheelieSteerCorrection(pitch, 0.15, 0.5, 0.2);
    assert.ok(Math.abs(next - previous) < 0.001, 'tidak patah di ambang wheelie atau landing');
    previous = next;
  }
  // Input fisika (120 Hz) juga tidak boleh mematahkan clip-on saat dibalik.
  const p = bike();
  run(p, 180);
  let last = wheelieSteerCorrection(p.wheelie, p.lean, p.steer, p.yawRate);
  let peak = 0;
  for (let i = 0; i < 120; i++) {
    p.step(DT, { ...GO, steer: i < 35 ? 0.28 : i < 70 ? -0.28 : 0 });
    const angle = wheelieSteerCorrection(p.wheelie, p.lean, p.steer, p.yawRate);
    peak = Math.max(peak, Math.abs(angle));
    assert.ok(Math.abs(angle - last) < 0.012, 'motor dan stang tidak tersentak meski tombol diubah');
    last = angle;
  }
  assert.ok(peak > 0.005, 'koreksi terlihat ketika motor benar-benar mulai mengubah arah');
});

test('bone stang seluruh kelas menaungi roda depan dan dua grip tangan', () => {
  const assets = [
    'motogp/bikes/ducati/ducati', 'motogp/bikes/yamaha/chassis103',
    'motogp/bikes/honda/chassis102', 'motogp/bikes/aprilia/chassis105',
    'motogp/bikes/ktm/chassis108', 'moto2/kalex/chassis201',
    'moto3/bikes/honda/chassis301',
  ];
  for (const asset of assets) {
    const { nodes } = JSON.parse(readFileSync(new URL(`../bahan 3d/${asset}.gltf`, import.meta.url), 'utf8'));
    const parent = new Map(nodes.flatMap((node, i) => (node.children ?? []).map((child) => [child, i])));
    const handle = nodes.findIndex((node) => node.name === 'BONE_HANDLE');
    assert.ok(handle >= 0, `${asset}: bone kemudi tersedia`);
    for (const name of ['BONE_F_VIS_WHEEL', 'BONE_L_GRIP', 'BONE_R_GRIP']) {
      let id = nodes.findIndex((node) => node.name === name);
      while (id >= 0 && id !== handle) id = parent.get(id) ?? -1;
      assert.equal(id, handle, `${asset}: ${name} ikut sudut stang`);
    }
  }
});

test('sudut wheelie disimpan di replay; seek menampilkan pose berdiri dan koreksi stang yang sama', () => {
  const p = bike();
  const replay = new ReplaySystem(track);
  replay.startLap(1);
  let liveSteer;
  for (let i = 0; i < 275; i++) {
    p.step(DT, i >= 205 && i < 229 ? { ...GO, steer: 0.34 } : GO);
    replay.recordStep(p, i * DT);
    if (i === 216) liveSteer = wheelieSteerCorrection(p.wheelie, p.lean, p.steer, p.yawRate);
  }
  replay.finishLap(p, { time: 275 * DT, best: true });
  assert.ok(replay.startPlayback());
  const early = replay.evaluateAt(0.25);
  assert.equal(standingWheelieAmount(early.wheelie), 0);
  assert.equal(wheelieSteerCorrection(early.wheelie, early.lean, early.steer, early.yawRate), 0);
  const lifted = replay.evaluateAt(1.8);
  const angle = lifted.wheelie;
  assert.ok(angle > 0.4 && standingWheelieAmount(angle) > 0.95);
  const recordedSteer = wheelieSteerCorrection(lifted.wheelie, lifted.lean, lifted.steer, lifted.yawRate);
  assert.ok(Math.abs(recordedSteer) > 0.01 && Math.abs(recordedSteer - liveSteer) < 0.00001,
    'replay menyimpan yaw/lean/steer nyata yang sama dengan koreksi live');
  replay.evaluateAt(0.25);
  assert.ok(Math.abs(replay.evaluateAt(1.8).wheelie - angle) < 1e-8, 'seek tidak kehilangan ketinggian roda');
  assert.equal(wheelieSteerCorrection(lifted.wheelie, lifted.lean, lifted.steer, lifted.yawRate), recordedSteer,
    'seek ke momen yang sama mengembalikan sudut kemudi persis sama');
  let previous = null;
  for (let t = 0.75; t <= 2.2; t += 1 / 60) {
    const sample = replay.evaluateAt(t);
    const steer = wheelieSteerCorrection(sample.wheelie, sample.lean, sample.steer, sample.yawRate);
    if (previous !== null) assert.ok(Math.abs(steer - previous) < 0.008, 'replay 60 Hz tidak tersentak');
    previous = steer;
  }
});
