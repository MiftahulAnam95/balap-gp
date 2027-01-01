import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/game/track.js';
import { BikePhysics } from '../src/game/physics.js';
import { Race } from '../src/game/race.js';
import { ReplaySystem, REPLAY_STRIDE } from '../src/game/replay.js';
import { RaceReplaySystem } from '../src/game/raceReplay.js';
import { stepCornerHang } from '../src/game/riderPose.js';
import { RIDERS } from '../src/game/riders.js';

const STEP = 1 / 120;

function recordRace(trackId, options = {}) {
  const track = createTrack(trackId);
  const race = new Race(track, new BikePhysics(track), {
    player: RIDERS[0], rivals: RIDERS.slice(1), laps: 1, difficulty: 80, gridPos: 5, seed: 5, autoPlayer: 90, ...options,
  });
  const replay = new RaceReplaySystem(track);
  replay.startRaceRecording(race);
  let t = 0;
  while (!race.done && t < 600) {
    race.step(STEP);
    t += STEP;
    if (race.state === 'racing') replay.recordRaceStep(race);
    for (const e of race.events) replay.markRaceEvent(e, race.clock, race);
    race.events.length = 0;
    race.player.physics.events.length = 0;
  }
  assert.ok(race.done, 'balapan selesai');
  const clip = replay.finishRaceRecording(race);
  return { track, race, replay, clip };
}

test('penanda finish pada tick fisika ganjil tidak terpotong oleh sampel replay 60 Hz', () => {
  const track = createTrack('tanjung');
  const race = new Race(track, new BikePhysics(track), { player: RIDERS[0], rivals: [], laps: 1 });
  const replay = new RaceReplaySystem(track);
  replay.startRaceRecording(race);
  // Finish tiba sesudah frame rekaman terakhir, sebelum sampel 60 Hz berikutnya.
  race.clock = 10 + STEP;
  race.player.finished = true;
  race.player.finishTime = race.clock;
  replay.markRaceEvent({ type: 'finish', rider: race.player, position: 1 }, race.clock, race);
  const clip = replay.finishRaceRecording(race);
  assert.equal(clip.duration, race.clock);
  assert.equal(clip.riders[0].data[(clip.riders[0].count - 1) * REPLAY_STRIDE], Math.fround(race.clock));
  assert.ok(clip.events.some((event) => event.type === 'finish'), 'penanda finish ikut sampai akhir klip');
});

test('Quick Race merekam lima rider nyata dalam satu garis waktu dan bisa diputar setelah finish', () => {
  const { track, replay, clip, race } = recordRace('tanjung');
  assert.ok(clip, 'klip terbentuk');
  assert.equal(clip.kind, 'race');
  assert.equal(clip.riders.length, 5);
  assert.deepEqual(clip.riders.map((r) => [r.info.id, r.info.bike]), RIDERS.map((r) => [r.id, r.bike]));
  assert.ok(clip.duration > 30 && clip.duration < 200);
  assert.ok(replay.hasRaceReplay);
  assert.equal(replay.raceRecord, null, 'buffer kerja dilepas setelah klip jadi');
  for (const r of clip.riders) {
    assert.ok(r.count > 100);
    assert.equal(r.data.length, r.count * REPLAY_STRIDE);
    assert.equal(r.progress.length, r.count);
    assert.ok(Number.isFinite(r.data[1]) && Number.isFinite(r.data[2]));
    assert.ok(r.progress.at(-1) > track.length * 0.7, 'progres replay dihitung dari kolom s, bukan akselerasi');
    assert.ok(r.progress.every((value, index) => index === 0 || value >= r.progress[index - 1]));
  }
  assert.ok(clip.events.some((e) => e.type === 'finish'), 'ada penanda finish');

  assert.ok(replay.startRacePlayback());
  assert.ok(replay.isRaceReplay);
  assert.equal(replay.samples.length, 5);
  replay.seek(clip.duration * 0.5);
  const mid = replay.samples.map((s) => [s.x, s.z, s.v, s.lean]);
  for (const s of replay.samples) {
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.course));
    assert.ok(s.v >= 0 && s.v < 110);
  }
  // Kelima motor berada di posisi berbeda pada saat yang sama.
  const keys = new Set(mid.map(([x, z]) => `${x.toFixed(1)}|${z.toFixed(1)}`));
  assert.ok(keys.size >= 4, 'posisi peserta tidak menumpuk di satu titik');
  // Seek deterministik: waktu yang sama selalu menghasilkan sampel yang sama.
  replay.seek(clip.duration * 0.25);
  const a = replay.samples.map((s) => s.x);
  replay.seek(clip.duration * 0.5);
  replay.seek(clip.duration * 0.25);
  assert.deepEqual(replay.samples.map((s) => s.x), a);
  assert.equal(replay.raceOrder.length, 5);
  assert.deepEqual(replay.raceOrder.map((r) => r.position).sort(), [1, 2, 3, 4, 5]);
  assert.ok(replay.raceOrder.some((r) => r.isPlayer));
  assert.equal(race.player.finished, true);
});

test('sampel AI asli di replay melewati exit/chicane tanpa patahan badan atau teleport', () => {
  const { replay, clip } = recordRace('sentul');
  replay.startRacePlayback();
  const poses = clip.riders.slice(1).map(() => ({ hang: 0, hangVelocity: 0, hangLean: 0, exitHang: 0 }));
  const previous = clip.riders.slice(1).map(() => null);
  let exitFrames = 0;
  let reversals = 0;
  for (let t = 0; t < clip.duration; t += 1 / 60) {
    replay.evaluateAt(t);
    for (let i = 1; i < clip.riders.length; i++) {
      const s = replay.samples[i];
      const pose = poses[i - 1];
      const old = previous[i - 1];
      const hangBefore = pose.hang;
      stepCornerHang(pose, s.lean, s.throttle, s.brakeF, 1 / 60);
      assert.ok(Math.abs(pose.hang - hangBefore) < 0.055, `AI ${i}: pinggul mulus pada t=${t.toFixed(2)}`);
      if (old) {
        const movement = Math.hypot(s.x - old.x, s.z - old.z);
        assert.ok(movement < Math.max(1, s.v) / 60 + 1.5, `AI ${i}: tidak teleport pada t=${t.toFixed(2)}`);
        if (old.hang * pose.hang < 0) reversals++;
      }
      if (Math.abs(s.lean) < 0.17 && Math.abs(pose.hang) > 0.38 && Math.abs(pose.exitHang) > 0.13) exitFrames++;
      previous[i - 1] = { x: s.x, z: s.z, hang: pose.hang };
    }
  }
  assert.ok(exitFrames > 20, 'AI nyata tetap menggantung sewaktu motornya ditegakkan di exit');
  assert.ok(reversals > 5, 'sampel melintasi beberapa tikungan kiri-kanan');
});

test('pemilih rider replay mengubah sampel fokus dan cut kamera TV', () => {
  const { replay, clip } = recordRace('sentul');
  replay.startRacePlayback();
  replay.seek(clip.duration * 0.4);
  const player = replay.sample;
  replay.setRaceFocus(3);
  assert.equal(replay.focusIndex, 3);
  assert.equal(replay.raceClip.riders[3].info.bike, 'aprilia', 'fokus replay tetap terikat pada motor Marco');
  assert.equal(replay.sample, replay.samples[3]);
  assert.notEqual(replay.sample.x, player.x);
  assert.equal(clip.focusIndex, 3);
  assert.equal(clip.data, clip.riders[3].data);
  assert.equal(clip.tvEdit, null, 'edit TV disusun ulang untuk rider baru');
  replay.setRaceFocus(99);
  assert.equal(replay.focusIndex, 4, 'indeks dijepit ke peserta terakhir');
  replay.setRaceFocus(-2);
  assert.equal(replay.focusIndex, 0);
});

test('reset membebaskan klip balapan dan tidak membocorkan state pemutaran', () => {
  const { replay } = recordRace('samudra');
  replay.startRacePlayback();
  replay.setRaceFocus(2);
  replay.reset();
  assert.equal(replay.hasRaceReplay, false);
  assert.equal(replay.isRaceReplay, false);
  assert.equal(replay.raceClip, null);
  assert.equal(replay.samples.length, 1);
  assert.equal(replay.focusIndex, 0);
  assert.equal(replay.activeLap, null);
});

test('replay Time Attack tetap memakai jalur rekaman per lap yang lama', () => {
  const track = createTrack('tanjung');
  const replay = new ReplaySystem(track);
  const p = new BikePhysics(track);
  p.placeAt(0, 0);
  replay.startLap(1);
  for (let i = 0; i < 360; i++) {
    p.step(STEP, { throttle: 1, brake: 0, rearBrake: 0, steer: 0 });
    replay.recordStep(p, i * STEP, i % 2 === 0);
  }
  replay.finishLap(p, { time: 3, best: true });
  assert.ok(replay.hasReplay);
  assert.equal(replay.isRaceReplay, false);
  assert.equal(replay.hasRaceReplay, false);
  assert.ok(replay.startPlayback());
  replay.seek(1.5);
  assert.ok(Number.isFinite(replay.sample.x));
  assert.equal(replay.activeLap.lapNumber, 1);
  assert.equal(replay.activeLap.isBest, true);
});
