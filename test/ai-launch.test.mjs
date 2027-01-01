import test from 'node:test';
import assert from 'node:assert/strict';
import { AIDriver } from '../src/game/ai.js';
import { bikeOverlap } from '../src/game/bikeContact.js';
import { BikePhysics } from '../src/game/physics.js';
import { Race } from '../src/game/race.js';
import { RIDERS } from '../src/game/riders.js';
import { createTrack, SURFACE } from '../src/game/track.js';

const DT = 1 / 120;
const INPUT = { throttle: 0.8, brake: 0, rearBrake: 0, steer: 0 };
const TRACKS = ['tanjung', 'samudra', 'sentul'];

function gridRace(id, seed = 7, rivals = RIDERS.slice(1)) {
  const track = createTrack(id);
  const race = new Race(track, new BikePhysics(track), {
    player: RIDERS[0], rivals, autoPlayer: 75, difficulty: 75,
    laps: 2, gridPos: rivals.length + 1, seed,
  });
  return race;
}

function lightsOut(race) {
  let steps = 0;
  while (!race.racing && steps++ < 1500) race.step(DT, INPUT);
  assert.ok(race.racing, 'lampu padam dan Quick Race dimulai');
}

const dist = (track, from, to) => ((to - from + track.length) % track.length);
const angularDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

test('grid Quick Race: posisi, heading tangent, steer dan lean tetap diam sebelum lampu padam', () => {
  for (const id of TRACKS) {
    const race = gridRace(id);
    const initial = race.riders.map(({ physics: p }) => ({ s: p.loc.s, d: p.loc.d, heading: p.heading }));
    for (let i = 0; i < 480; i++) {
      if (race.racing) break;
      race.step(DT, INPUT);
      for (const [j, r] of race.riders.entries()) {
        const p = r.physics;
        assert.equal(p.loc.s, initial[j].s, `${id} grid ${j}: tidak bergeser sebelum start`);
        assert.equal(p.loc.d, initial[j].d);
        assert.equal(p.lean, 0);
        assert.equal(p.steer, 0);
        assert.ok(Math.abs(angularDiff(p.heading, race.track.pose(p.loc.s, p.loc.d, {}).heading)) < 0.005);
      }
    }
  }
});

test('lampu padam: semua AI mula-mula berakselerasi searah grid tanpa langsung memiringkan motor', () => {
  for (const id of TRACKS) {
    const race = gridRace(id, 7);
    lightsOut(race);
    const initial = race.riders.map(({ physics: p }) => ({ s: p.loc.s, d: p.loc.d, heading: p.heading }));
    let accelerated = 0;
    for (let i = 0; i < 215; i++) {
      race.step(DT, INPUT);
      for (const [j, r] of race.riders.entries()) {
        const p = r.physics;
        const traveled = dist(race.track, initial[j].s, p.loc.s);
        if (p.v > 0.3) accelerated++;
        if (p.v < 8 && traveled < 9) {
          assert.ok(Math.abs(r.driver.input.steer) < 0.12,
            `${id} ${r.info.name}: tidak membelok tajam dari grid (v=${p.v.toFixed(1)}, steer=${r.driver.input.steer.toFixed(2)})`);
          assert.ok(Math.abs(p.lean) < 0.035, `${id} ${r.info.name}: tidak rebah ketika masih pelan`);
          assert.ok(Math.abs(angularDiff(p.heading, initial[j].heading)) < 0.09,
            `${id} ${r.info.name}: heading tetap mengikuti lurus awal`);
        }
      }
    }
    assert.ok(accelerated > 150 && race.riders.some((r) => r.physics.v > 11), `${id}: benar-benar melaju`);
  }
});

test('jeda manuver mengikuti jarak, kecepatan, dan tikungan yang mendekat, bukan timer tetap', () => {
  const track = createTrack('sentul');
  const compare = (s, gridD = -4, speed = 10) => {
    const p = new BikePhysics(track);
    p.placeAt(s, gridD);
    const ai = new AIDriver(track, p, { percent: 75, seed: 11 });
    ai.armLaunch();
    const start = p.loc.s;
    // Jarak tempuh sama, bukan durasi sama: pengaruh kecepatan dan geometri
    // dapat diukur tanpa mencampurnya dengan akselerasi mesin.
    for (let i = 0; i < 20; i++) {
      p.placeAt(s + 6 + i * 0.25, gridD);
      p.v = speed;
      ai.think(null);
    }
    return { blend: ai.launchBlend, ahead: dist(track, p.loc.s, track.corners[0].start * track.ds),
      traveled: dist(track, start, p.loc.s) };
  };
  const far = compare(track.length - 28);
  const near = compare(track.corners[0].start * track.ds - 34);
  assert.ok(near.traveled > 5 && far.traveled > 5);
  assert.ok(near.ahead < far.ahead);
  assert.ok(near.blend > far.blend + 0.12,
    `tikungan dekat butuh lebih awal; bukan jeda sama: dekat=${near.blend}, jauh=${far.blend}`);
  const fast = compare(track.length - 28, -4, 20);
  const inside = compare(track.length - 28, 0, 10);
  assert.ok(far.blend > fast.blend + 0.04,
    `pada jarak sama laju lebih tinggi butuh ruang merge lebih panjang: ${far.blend} vs ${fast.blend}`);
  assert.ok(inside.blend > far.blend + 0.05,
    `kotak grid dekat racing line tak perlu bergeser empat meter: ${inside.blend} vs ${far.blend}`);
});

test('merge memeriksa langkah jalur yang aman, bukan menunggu seluruh racing line kosong', () => {
  const track = createTrack('tanjung');
  const start = track.length - 20;
  const p = new BikePhysics(track);
  p.placeAt(start, -4);
  const ai = new AIDriver(track, p, { percent: 75, seed: 7 });
  const me = { physics: p }, blocker = { physics: new BikePhysics(track) };
  ai.me = me;
  ai.armLaunch();
  p.placeAt(start + 9, -4);
  p.v = 35;
  blocker.physics.placeAt(p.loc.s + 12, ai.baseLine(p.loc.s + 12));
  blocker.physics.v = 27;
  ai.dev = p.loc.d - ai.baseLine(p.loc.s);
  ai.sense([me, blocker]);
  const own = ai.own(p.loc.s);
  assert.equal(ai.corridor(own).clear, false, 'racing line penuh di depan');
  ai.updateLaunch(own);
  assert.ok(ai.launchBlend > 0 && ai.launchBlend < 0.04,
    'motor boleh mulai merge sedikit demi sedikit di koridor yang aman');

  // Rider mendadak berada tepat di sisi jalur saat ini: langkah berikutnya
  // benar-benar tak aman, jadi pertahankan momentum/jalur tanpa memaksa celah.
  blocker.physics.placeAt(p.loc.s + 3, p.loc.d);
  blocker.physics.v = p.v;
  ai.sense([me, blocker]);
  const before = ai.launchBlend;
  ai.updateLaunch(own);
  assert.equal(ai.launchBlend, before, 'rider yang terlalu dekat menahan merge');
});

test('selepas akselerasi awal: AI kembali ke racing line progresif sebelum tikungan pertama', () => {
  for (const id of TRACKS) {
    const race = gridRace(id, 7, []); // satu AI, tidak ada rider yang memblokir lane
    lightsOut(race);
    const r = race.player, p = r.physics, ai = r.driver, initialD = p.loc.d;
    let maxStep = 0, prev = p.lean, half = false;
    for (let i = 0; i < 540; i++) {
      race.step(DT);
      maxStep = Math.max(maxStep, Math.abs(p.lean - prev));
      prev = p.lean;
      if (ai.launchBlend > 0.5) half = true;
    }
    assert.ok(half && ai.launchBlend > 0.95, `${id}: merge gradual selesai dengan cukup ruang`);
    assert.ok(Math.abs(p.loc.d - initialD) > 1.5, `${id}: mulai mendekati racing line dari grid luar`);
    assert.ok(maxStep < 0.03, `${id}: tidak ada teleport lean pada awal race`);
    assert.ok(p.surface <= SURFACE.KERB);
  }
});

test('entry tikungan pertama: look-ahead merencanakan titik rem dan lean nyata setelah start lurus', () => {
  for (const id of TRACKS) {
    const race = gridRace(id, 13, []);
    const track = race.track, corner = track.corners[0];
    lightsOut(race);
    let maxLean = 0, maxBrake = 0, off = 0, reached = false;
    for (let i = 0; i < 4300; i++) {
      race.step(DT);
      const p = race.player.physics;
      if (p.loc.s >= corner.start * track.ds - 65 && p.loc.s < corner.end * track.ds + 30) {
        maxLean = Math.max(maxLean, Math.abs(p.lean));
        maxBrake = Math.max(maxBrake, race.player.driver.input.brake);
      }
      if (p.surface > SURFACE.KERB) off += DT;
      assert.equal(p.wallTouch, 0, `${id}: motor tidak menyentuh pagar`);
      if (p.loc.s > corner.end * track.ds + 20 && p.loc.s < corner.end * track.ds + 40) {
        reached = true;
        break;
      }
    }
    assert.ok(reached, `${id}: melewati tikungan pertama`);
    assert.ok(maxLean > 0.45 && maxBrake > 0.1,
      `${id}: titik rem dan lean fisika mengikuti T1 (lean=${maxLean}, rem=${maxBrake})`);
    assert.ok(off < 0.05, `${id}: tetap di atas aspal saat entry (${off.toFixed(2)} dtk)`);
  }
});

test('fase start AI menghasilkan lintasan/lean yang sama pada langkah 30, 60, dan 120 Hz', () => {
  const track = createTrack('sentul');
  const snapshots = [];
  for (const hz of [30, 60, 120]) {
    const p = new BikePhysics(track);
    p.placeAt(track.length - 20, -4);
    const ai = new AIDriver(track, p, { percent: 80, seed: 7 });
    ai.armLaunch();
    for (let i = 0; i < 5 * hz; i++) p.step(1 / hz, ai.read(1 / hz));
    snapshots.push({ v: p.v, s: p.loc.s, d: p.loc.d, lean: p.lean, blend: ai.launchBlend });
  }
  for (const other of snapshots.slice(0, -1)) {
    const fixed = snapshots[2];
    assert.ok(Math.abs(other.v - fixed.v) < 0.5 && Math.abs(other.s - fixed.s) < 1.5,
      `akselerasi fisik tetap serupa: ${JSON.stringify(snapshots)}`);
    assert.ok(Math.abs(other.d - fixed.d) < 0.2 && Math.abs(other.lean - fixed.lean) < 0.06,
      `jalur dan roll mengikuti kontrol, bukan jumlah frame: ${JSON.stringify(snapshots)}`);
    assert.equal(other.blend, fixed.blend);
  }
});

test('rematch menempatkan ulang seluruh AI tegak di jalur grid tanpa membawa momentum sesi lama', () => {
  const race = gridRace('sentul', 9);
  lightsOut(race);
  for (let i = 0; i < 700; i++) race.step(DT, INPUT);
  assert.ok(race.riders.some((r) => r.driver.launchBlend > 0.5));
  race.reset();
  assert.equal(race.state, 'countdown');
  for (const r of race.riders) {
    assert.equal(r.driver.launchBlend, 0);
    assert.equal(r.driver.intent, 'launch');
    assert.equal(r.physics.lean, 0);
    assert.equal(r.physics.leanRate, 0);
    assert.equal(r.physics.steer, 0);
    assert.equal(r.driver.launch.d, r.physics.loc.d);
  }
});

test('start rapat lima motor: jalur terlindungi, tidak zig-zag dini, tanpa overlap/off-track', () => {
  for (const id of TRACKS) for (const seed of [2, 7, 19]) {
    const race = gridRace(id, seed);
    lightsOut(race);
    const starts = race.riders.map((r) => r.physics.loc.s);
    const blends = race.riders.map((r) => r.driver.launchBlend);
    const lastSteer = race.riders.map(() => 0), lastLean = race.riders.map(() => 0);
    const lastSign = race.riders.map(() => 0), flips = race.riders.map(() => 0);
    let moving = 0;
    for (let i = 0; i < 600; i++) {
      race.step(DT, INPUT);
      for (let j = 0; j < race.riders.length; j++) {
        const { physics: p, driver } = race.riders[j];
        const traveled = dist(race.track, starts[j], p.loc.s);
        assert.ok(driver.launchBlend >= blends[j] - 1e-9 && driver.launchBlend - blends[j] < 0.065,
          `${id} seed ${seed} grid ${j}: saat celah terbuka, perubahan lane bertahap`);
        blends[j] = driver.launchBlend;
        assert.ok(Math.abs(p.steer - lastSteer[j]) < 0.065, `${id}/${seed} #${j} setang menyentak`);
        assert.ok(Math.abs(p.lean - lastLean[j]) < 0.035, `${id}/${seed} #${j} motor mendadak rebah`);
        lastSteer[j] = p.steer;
        lastLean[j] = p.lean;
        const sign = Math.abs(p.steer) > 0.2 ? Math.sign(p.steer) : 0;
        if (sign && lastSign[j] && sign !== lastSign[j]) flips[j]++;
        if (sign) lastSign[j] = sign;
        if (p.v > 10) moving++;
        assert.ok(p.surface <= SURFACE.KERB && p.wallTouch === 0, `${id} seed ${seed}: tidak keluar aspal`);
        if (traveled < 9 && p.v < 8) assert.ok(Math.abs(driver.input.steer) < 0.12,
          `${id} seed ${seed} grid ${j}: start lurus, bukan pindah lajur mendadak`);
        for (let k = 0; k < j; k++) {
          assert.equal(bikeOverlap(p, race.riders[k].physics), null,
            `${id} seed ${seed}: badan motor tidak menembus saat start`);
        }
      }
    }
    assert.ok(moving > 100, `${id} seed ${seed}: rombongan bergerak`);
    assert.ok(flips.every((n) => n <= 3), `${id} seed ${seed}: arah setang tidak zig-zag berulang: ${flips}`);
  }
});
