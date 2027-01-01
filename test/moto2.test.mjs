import test from 'node:test';
import assert from 'node:assert/strict';
import { RACING_CLASSES, classLabel, machineLabel, normalizeClass } from '../src/game/classes.js';
import { findRider, ridersForClass } from '../src/game/riders.js';
import { BikePhysics, RPM_LIMIT, TOP_SPEED_KMH } from '../src/game/physics.js';
import { createTrack, SURFACE } from '../src/game/track.js';
import { Race } from '../src/game/race.js';
import { RaceReplaySystem } from '../src/game/raceReplay.js';
import { LapTimer, loadRecord } from '../src/game/lapTimer.js';
import { loadPrefs, savePrefs } from '../src/prefs.ts';
import { chestContactMargin, classPoseOffset } from '../src/game/riderPose.js';

const STEP = 1 / 120;
const GO = { throttle: 1, brake: 0, rearBrake: 0, steer: 0 };

function straightTrack() {
  const length = 100000, ds = 10, N = length / ds;
  return {
    length, ds, N, corners: [], pit: null, k: new Float32Array(N),
    pose(s, d, out) { return Object.assign(out, { x: d, z: s, i: Math.floor(s / ds), heading: 0 }); },
    locate(x, z, _i, out) { return Object.assign(out, { i: Math.floor(z / ds), s: z, d: x, tx: 0, tz: 1, k: 0 }); },
    surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 30; },
  };
}

function storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('Moto2 memilih Mario Aji #64 dan tidak mencampur rider kelas lain', () => {
  assert.deepEqual(RACING_CLASSES, ['motogp', 'moto2', 'moto3']);
  assert.equal(normalizeClass('moto2'), 'moto2');
  assert.equal(normalizeClass('unknown'), 'motogp', 'preferensi kelas tak dikenal tetap aman');
  assert.equal(classLabel('moto2'), 'Moto2');
  assert.equal(machineLabel('moto2'), 'Kalex Moto2');
  assert.deepEqual(ridersForClass('moto2').map(({ id, name, number, paint, classId }) =>
    [id, name, number, paint, classId]), [['mario', 'Mario Aji', 64, false, 'moto2']]);
  assert.equal(findRider('marquez', 'moto2').id, 'mario');
  assert.equal(findRider('veda', 'moto2').id, 'mario');
  assert.equal(findRider('mario', 'motogp').id, 'marquez');
  assert.equal(findRider('mario', 'moto3').id, 'veda');
  assert.equal(ridersForClass('motogp').length, 5);
});

test('profil Kalex akselerasi hingga tepat 308 km/jam, dengan 6 gigi dan batas slipstream', () => {
  const track = straightTrack();
  const bike = new BikePhysics(track, 'moto2');
  assert.equal(bike.classId, 'moto2');
  assert.equal(bike.topSpeedKmh, TOP_SPEED_KMH.moto2);
  assert.equal(bike.topSpeedKmh, 308);
  assert.ok(bike.gearRpm(6, 308 / 3.6) < RPM_LIMIT, 'gigi enam tidak mentok limiter di 308');
  const shifts = [];
  let at10 = 0, at20 = 0;
  for (let i = 0; i < 45 / STEP; i++) {
    const gear = bike.gear;
    bike.step(STEP, GO);
    if (bike.gear > gear) shifts.push(bike.v * 3.6);
    if (i === 10 / STEP - 1) at10 = bike.v * 3.6;
    if (i === 20 / STEP - 1) at20 = bike.v * 3.6;
    assert.ok(bike.v * 3.6 <= 308 + 1e-8, 'kecepatan di setiap langkah tidak boleh melampaui 308');
  }
  assert.equal(shifts.length, 5, 'transmisi otomatis naik bertahap sampai gigi enam');
  assert.ok(at10 > 240 && at10 < 285 && at20 > 290 && at20 < 308,
    `laju berkembang realistis: t10=${at10.toFixed(1)}, t20=${at20.toFixed(1)}`);
  assert.ok(Math.abs(bike.v * 3.6 - 308) < 0.01, 'laju puncak dapat dicapai di lintasan lurus');
  assert.ok(bike.rpm < RPM_LIMIT, 'bukan sekadar tercekik limiter RPM');
  bike.draft = 1;
  for (let i = 0; i < 6 / STEP; i++) bike.step(STEP, GO);
  assert.ok(bike.v * 3.6 <= 308 + 1e-8, 'slipstream balapan tetap dibatasi');
  bike.setClass('moto3');
  assert.equal(bike.topSpeedKmh, 175);
  bike.setClass('motogp');
  assert.equal(bike.topSpeedKmh, 350);
});

test('pose Mario mengikuti Kalex tanpa mengubah pose Veda/Marc', () => {
  assert.deepEqual(classPoseOffset('motogp', 1, 0), { torsoPitch: 0, headPitch: 0 });
  for (const tuck of [0, 0.5, 1]) {
    const mario = classPoseOffset('moto2', tuck, 0);
    const veda = classPoseOffset('moto3', tuck, 0);
    assert.ok(mario.headPitch > 0 && mario.headPitch < veda.headPitch);
    assert.ok(mario.torsoPitch <= veda.torsoPitch);
  }
  assert.equal(classPoseOffset('moto2', 1, 1).headPitch, 0, 'helm naik lagi saat mengerem');
  for (const hang of [-0.5, 0, 0.5]) {
    const base = 0.005;
    const margin = chestContactMargin('moto2', hang, base);
    assert.ok(margin >= base && margin <= chestContactMargin('moto3', hang, base));
    assert.equal(margin, chestContactMargin('moto2', -hang, base), 'simetris di chicane');
  }
});

test('rekor Moto2 terpisah dari MotoGP lama dan Moto3 pada semua kondisi', () => {
  const old = globalThis.localStorage;
  const store = storage({ 'tanjung-angin-record-v1': '91.5', 'record-v1-tanjung-moto3': '131.2' });
  globalThis.localStorage = store;
  try {
    assert.equal(loadRecord('tanjung', 'motogp'), 91.5);
    assert.equal(loadRecord('tanjung', 'moto3'), 131.2);
    assert.equal(loadRecord('tanjung', 'moto2'), null);
    const timer = new LapTimer(2400, 'tanjung', 'moto2');
    timer.reset(2398);
    assert.equal(timer.update(1, 2)?.type, 'start');
    for (let i = 1; i < 24; i++) timer.update(5, i * 100 + 2);
    assert.equal(timer.update(5, 2)?.record, true);
    assert.equal(loadRecord('tanjung', 'moto2'), timer.record);
    assert.equal(store.data.get('tanjung-angin-record-v1'), '91.5');
    assert.equal(store.data.get('record-v1-tanjung-moto3'), '131.2');
    store.setItem('record-v1-tanjung-moto2-wet', '145');
    assert.equal(loadRecord('tanjung', 'moto2', 'wet'), 145);
    assert.equal(loadRecord('tanjung', 'moto2', 'afternoon'), null);
    timer.setClass('moto3', 2);
    assert.equal(timer.record, 131.2);
    timer.setClass('moto2', 2);
    assert.equal(timer.record, loadRecord('tanjung', 'moto2'));
  } finally { globalThis.localStorage = old; }
});

test('preferensi lama menerima Moto2 dan mengembalikan Mario bila rider lintas kelas', () => {
  const old = globalThis.localStorage;
  const store = storage({ 'balap-gp-prefs-v1': JSON.stringify({ riderId: 'raka', classId: 'moto2' }) });
  globalThis.localStorage = store;
  try {
    const prefs = loadPrefs();
    assert.equal(prefs.classId, 'moto2');
    assert.deepEqual(prefs.riderIds, { motogp: 'marquez', moto2: 'mario', moto3: 'veda' }, 'rider kloning lama diganti Marc');
    savePrefs(prefs);
    assert.deepEqual(loadPrefs(), prefs);
    store.setItem('balap-gp-prefs-v1', JSON.stringify({ classId: 'moto2', riderIds: { moto2: 'veda', moto3: 'mario', motogp: 'mario' } }));
    assert.deepEqual(loadPrefs().riderIds, { motogp: 'marquez', moto2: 'mario', moto3: 'veda' });
  } finally { globalThis.localStorage = old; }
});

test('Quick Race Mario solo selesai dengan fisika Moto2 dan dapat diputar ulang', () => {
  const track = createTrack('tanjung');
  const player = findRider('mario', 'moto2');
  const race = new Race(track, new BikePhysics(track, 'moto2'), {
    player, rivals: ridersForClass('moto2').filter((r) => r.id !== player.id),
    laps: 2, gridPos: 6, seed: 4, autoPlayer: 65,
  });
  assert.equal(race.riders.length, 1);
  assert.equal(race.gridPos, 1);
  const replay = new RaceReplaySystem(track);
  replay.startRaceRecording(race);
  let elapsed = 0;
  while (!race.done && elapsed < 300) {
    race.step(STEP);
    elapsed += STEP;
    if (race.racing) replay.recordRaceStep(race);
    for (const event of race.events) replay.markRaceEvent(event, race.clock, race);
    race.events.length = 0;
    race.player.physics.events.length = 0;
  }
  assert.equal(race.done, true, 'Mario bisa menuntaskan dua lap secara solo');
  assert.equal(race.player.position, 1);
  assert.ok(race.player.topSpeed * 3.6 <= 308 + 1e-8);
  const clip = replay.finishRaceRecording(race);
  assert.equal(clip.riders.length, 1);
  assert.ok(clip.events.some((event) => event.type === 'finish'));
  assert.equal(replay.startRacePlayback(), true);
  replay.seek(clip.duration * 0.5);
  assert.equal(replay.samples.length, 1);
  assert.equal(replay.raceOrder[0].info.id, 'mario');
});
