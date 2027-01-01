import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack, SURFACE } from '../src/game/track.js';
import { BikePhysics, RPM_LIMIT, TOP_SPEED_KMH } from '../src/game/physics.js';
import { Race } from '../src/game/race.js';
import { RaceReplaySystem } from '../src/game/raceReplay.js';
import { LapTimer, loadRecord } from '../src/game/lapTimer.js';
import { findRider, ridersForClass } from '../src/game/riders.js';
import { loadPrefs, savePrefs } from '../src/prefs.ts';

const STEP = 1 / 120;
const GO = { throttle: 1, brake: 0, rearBrake: 0, steer: 0 };

function storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    data,
  };
}

// Lintasan lurus tanpa dinding/tikungan untuk mengukur terminal speed, bukan
// kemampuan AI mengerem di sebuah sirkuit tertentu.
function straightTrack() {
  const length = 100000;
  const ds = 10;
  const N = length / ds;
  return {
    length, ds, N, corners: [], pit: null, k: new Float32Array(N),
    pose(s, d, out) { return Object.assign(out, { x: d, z: s, i: Math.floor(s / ds), heading: 0 }); },
    locate(x, z, _i, out) { return Object.assign(out, { i: Math.floor(z / ds), s: z, d: x, tx: 0, tz: 1, k: 0 }); },
    surfaceAt() { return SURFACE.TRACK; },
    wallAt() { return 30; },
  };
}

test('rider Moto3 terpisah; Veda memakai Honda #9, rider MotoGP tetap lima', () => {
  assert.equal(ridersForClass('motogp').length, 5);
  assert.deepEqual(ridersForClass('moto3').map((r) => [r.id, r.number, r.paint]), [['veda', 9, false]]);
  assert.equal(findRider('marquez', 'moto3').id, 'veda', 'rider kelas lain tidak terbawa');
  assert.equal(findRider('veda', 'motogp').id, 'marquez');
});

test('profil Moto3 mencapai sekitar setengah kecepatan MotoGP di kedua mode', () => {
  const track = straightTrack();
  const gp = new BikePhysics(track);
  const moto3 = new BikePhysics(track, 'moto3');
  assert.equal(gp.topSpeedKmh, TOP_SPEED_KMH.motogp);
  assert.equal(moto3.topSpeedKmh, TOP_SPEED_KMH.moto3);
  assert.ok(moto3.gearRpm(6, 50) < gp.gearRpm(6, 100), 'gigi enam punya ruang RPM di atas target 175 km/jam');
  assert.ok(moto3.gearRpm(1, 20) < gp.gearRpm(1, 40), 'gigi bawah Moto3 lebih panjang agar upshift tidak beruntun');
  const gearLimits = [80, 108, 135, 155, 170, 181];
  for (let gear = 1; gear <= 6; gear++) {
    assert.ok(Math.abs(moto3.gearRpm(gear, gearLimits[gear - 1] / 3.6) - RPM_LIMIT) < 1,
      `rentang gigi ${gear} mencapai ${gearLimits[gear - 1]} km/jam sebelum limiter`);
  }
  const upshifts = [];
  let redline = null;
  for (let i = 0; i < 35 / STEP; i++) {
    gp.step(STEP, GO);
    const previous = moto3.gear;
    moto3.step(STEP, GO);
    if (moto3.gear > previous) upshifts.push({ time: (i + 1) * STEP, speed: moto3.v * 3.6 });
    if (redline === null && moto3.rpm >= RPM_LIMIT) redline = (i + 1) * STEP;
    if (i === 8 / STEP - 1) {
      assert.ok(moto3.gear < 6, 'di detik 8 belum langsung mencapai gigi tertinggi');
      assert.ok(moto3.rpm < RPM_LIMIT, 'di detik 8 RPM belum mentok');
    }
  }
  assert.equal(upshifts.length, 5, 'transmisi otomatis tetap mencapai gigi enam');
  assert.ok(upshifts[0].time > 2.2 && upshifts[1].time > 3.4 && upshifts[2].time > 5.2,
    'gigi awal tidak langsung habis saat meluncur');
  assert.ok(upshifts[4].time > 11 && upshifts[4].time < 14, `gigi enam di ${upshifts[4].time.toFixed(1)} dtk`);
  for (let i = 0; i < upshifts.length; i++) {
    const shiftKmh = gearLimits[i] * 17500 / RPM_LIMIT;
    assert.ok(Math.abs(upshifts[i].speed - shiftKmh) < 2,
      `gigi ${i + 1} naik di ${upshifts[i].speed.toFixed(1)} km/jam`);
  }
  assert.equal(redline, null, 'gigi enam tidak cepat menyentuh limiter di trek lurus');
  assert.ok(moto3.rpm < RPM_LIMIT * 0.98, 'RPM terminal masih menyisakan ruang');
  const gpKmh = gp.v * 3.6;
  const moto3Kmh = moto3.v * 3.6;
  assert.ok(gpKmh > 330 && gpKmh < 356, `MotoGP: ${gpKmh.toFixed(1)} km/jam`);
  assert.ok(moto3Kmh >= 170 && moto3Kmh <= 179, `Moto3: ${moto3Kmh.toFixed(1)} km/jam`);
  assert.ok(Math.abs(moto3Kmh / gpKmh - 0.5) < 0.04);
  gp.setClass('moto3');
  assert.equal(gp.topSpeedKmh, 175, 'kelas dapat diubah saat berada di menu');
  const player = findRider('veda', 'moto3');
  const moto3Track = createTrack('tanjung');
  const future = new Race(moto3Track, new BikePhysics(moto3Track, 'moto3'), {
    player, rivals: [{ ...player, id: 'future-moto3' }], laps: 2, gridPos: 1,
  });
  assert.equal(future.riders[1].physics.classId, 'moto3', 'calon lawan Moto3 kelak tidak boleh diberi fisika MotoGP');
});

test('rekor Time Attack disimpan per kelas tanpa menghapus kunci MotoGP lama', () => {
  const previous = globalThis.localStorage;
  const store = storage({ 'tanjung-angin-record-v1': '95.5', 'record-v1-sentul': '130.3' });
  globalThis.localStorage = store;
  try {
    assert.equal(loadRecord('tanjung'), 95.5);
    assert.equal(loadRecord('sentul', 'motogp'), 130.3);
    assert.equal(loadRecord('tanjung', 'moto3'), null);
    const timer = new LapTimer(2400, 'tanjung', 'moto3');
    timer.reset(2398);
    assert.equal(timer.update(1, 2)?.type, 'start');
    for (let i = 1; i < 24; i++) timer.update(5, i * 100 + 2);
    const lap = timer.update(5, 2);
    assert.equal(lap?.type, 'lap');
    assert.equal(lap?.record, true);
    assert.equal(loadRecord('tanjung', 'moto3'), timer.record);
    assert.equal(store.data.get('tanjung-angin-record-v1'), '95.5');
    timer.setClass('motogp', 2);
    assert.equal(timer.record, 95.5);
    timer.setClass('moto3', 2);
    assert.equal(timer.record, lap.time);
  } finally {
    globalThis.localStorage = previous;
  }
});

test('preferensi lama rider MotoGP dimigrasi dan pilihan tiap kelas diingat', () => {
  const previous = globalThis.localStorage;
  const store = storage({
    'balap-gp-prefs-v1': JSON.stringify({ riderId: 'bayu', trackId: 'sentul', race: { laps: 5, difficulty: 80, gridPos: 3 } }),
  });
  globalThis.localStorage = store;
  try {
    const migrated = loadPrefs();
    assert.equal(migrated.classId, 'motogp');
    assert.deepEqual(migrated.riderIds, { motogp: 'marquez', moto2: 'mario', moto3: 'veda' }, 'rider kloning tidak lagi tersedia');
    assert.equal(migrated.trackId, 'sentul');
    const saved = { ...migrated, classId: 'moto3', riderIds: { motogp: 'quartararo', moto2: 'mario', moto3: 'veda' } };
    savePrefs(saved);
    assert.deepEqual(loadPrefs(), saved);
    store.setItem('balap-gp-prefs-v1', JSON.stringify({ classId: 'moto3', riderIds: { moto3: 'marquez', motogp: 'veda' } }));
    assert.deepEqual(loadPrefs().riderIds, { motogp: 'marquez', moto2: 'mario', moto3: 'veda' }, 'rider lintas kelas tidak lolos validasi');
  } finally {
    globalThis.localStorage = previous;
  }
});

test('Quick Race Moto3 solo hanya satu peserta; selesai dan replay satu motor', () => {
  const track = createTrack('tanjung');
  const player = findRider('veda', 'moto3');
  const race = new Race(track, new BikePhysics(track, 'moto3'), {
    player, rivals: ridersForClass('moto3').filter((r) => r.id !== player.id),
    laps: 2, gridPos: 6, seed: 1, autoPlayer: 65,
  });
  assert.equal(race.riders.length, 1);
  assert.equal(race.gridPos, 1, 'grid preference MotoGP tidak dipakai di Moto3');
  assert.equal(race.player.grid, 1);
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
  assert.equal(race.done, true, 'balapan solo harus dapat selesai');
  assert.equal(race.player.position, 1);
  assert.equal(race.order.length, 1);
  assert.ok(race.player.topSpeed * 3.6 <= 179, 'Quick Race memakai profil Moto3');
  const clip = replay.finishRaceRecording(race);
  assert.equal(clip.riders.length, 1);
  assert.ok(clip.events.some((event) => event.type === 'finish'));
  assert.equal(replay.startRacePlayback(), true);
  replay.seek(clip.duration * 0.5);
  assert.equal(replay.samples.length, 1);
  assert.equal(replay.raceOrder.length, 1);
  assert.equal(replay.raceOrder[0].info.id, 'veda');
  replay.setRaceFocus(5);
  assert.equal(replay.focusIndex, 0, 'fokus tidak mengarah ke rider yang tidak ada');
});
