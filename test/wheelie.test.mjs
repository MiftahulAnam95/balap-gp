import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/game/input.js';
import { BikePhysics, STANDING_WHEELIE } from '../src/game/physics.js';
import { standingWheelieAmount } from '../src/game/riderPose.js';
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
  for (const classId of ['motogp', 'moto3']) {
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
    assert.ok(rise[130] > 0.27 && rise[230] > 0.43, `${classId}: setelah ~1-2 dtk roda naik dan rider berdiri`);
    assert.ok(Math.max(...rise) <= STANDING_WHEELIE.maxPitch + 1e-9);
    assert.ok(Math.max(...rise.slice(1).map((v, i) => Math.abs(v - rise[i]))) < 0.009,
      `${classId}: sudut berubah sedikit per frame, tidak melompat`);
    assert.equal(standingWheelieAmount(rise[35]), 0);
    assert.ok(standingWheelieAmount(rise[230]) > 0.95);

    const release = run(p, 160, { ...GO, throttle: 0, wheelie: 0 });
    assert.ok(release[15] > 0.18 && release[15] < rise.at(-1), `${classId}: mendarat, bukan snap`);
    assert.ok(release[125] < 0.04, `${classId}: kedua roda kembali menapak`);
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

test('sudut wheelie disimpan di replay; seek menampilkan pose berdiri pada momen yang sama', () => {
  const p = bike();
  const replay = new ReplaySystem(track);
  replay.startLap(1);
  for (let i = 0; i < 275; i++) {
    p.step(DT, GO);
    replay.recordStep(p, i * DT);
  }
  replay.finishLap(p, { time: 275 * DT, best: true });
  assert.ok(replay.startPlayback());
  const early = replay.evaluateAt(0.25);
  assert.equal(standingWheelieAmount(early.wheelie), 0);
  const lifted = replay.evaluateAt(1.8);
  const angle = lifted.wheelie;
  assert.ok(angle > 0.4 && standingWheelieAmount(angle) > 0.95);
  replay.evaluateAt(0.25);
  assert.ok(Math.abs(replay.evaluateAt(1.8).wheelie - angle) < 1e-8, 'seek tidak kehilangan ketinggian roda');
});
