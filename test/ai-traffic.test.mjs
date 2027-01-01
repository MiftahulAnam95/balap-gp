import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack, SURFACE } from '../src/game/track.js';
import { BikePhysics } from '../src/game/physics.js';
import { bikeOverlap } from '../src/game/bikeContact.js';
import { AIDriver } from '../src/game/ai.js';
import { Race } from '../src/game/race.js';
import { RIDERS } from '../src/game/riders.js';

const track = createTrack('tanjung');
const STEP = 1 / 120;
const STRAIGHT = track.straights.slice().sort((a, b) => b.len - a.len)[1].mid;
const CORNER = track.corners[4];
const base = (s) => {
  const f = s / track.ds;
  const i = Math.floor(f) % track.N;
  return track.line[i] + (track.line[(i + 1) % track.N] - track.line[i]) * (f - Math.floor(f));
};

function rider(s, dev, v, heading = 0) {
  const physics = new BikePhysics(track);
  physics.placeAt(s, base(s) + dev);
  physics.v = v;
  physics.gear = 4;
  physics.rpm = physics.gearRpm(4);
  physics.course += heading;
  return { physics };
}

function scene(others, { s = STRAIGHT, dev = 0.3, v = 44, style = 'balanced' } = {}) {
  const me = rider(s, dev, v);
  const rivals = others.map(([gap, lane, speed, heading = 0]) => rider(s + gap, lane, speed, heading));
  const ai = new AIDriver(track, me.physics, { percent: 85, style, seed: 7 });
  ai.me = me;
  // Kecepatan bebas dari backward braking pass sebelumnya, sebelum lalu lintas membatasinya.
  ai.vFree = 90;
  ai.time = 1;
  const all = [me, ...rivals];
  ai.think(all);
  return { me, rivals, ai, all };
}

test('solo: racing line dan titik rem mengikuti radius tikungan, tidak mengerem di lurus', () => {
  const empty = scene([]);
  assert.equal(empty.ai.intent, 'race');
  assert.equal(empty.ai.passSide, 0);
  assert.equal(empty.ai.input.brake, 0);
  assert.ok(Math.abs(empty.ai.T) < 0.08);
  const before = scene([], { s: CORNER.start * track.ds - 200, dev: 0, v: 70 });
  const entry = scene([], { s: CORNER.start * track.ds - 140, dev: 0, v: 70 });
  assert.equal(before.ai.input.brake, 0);
  assert.ok(entry.ai.cornerDist < 170 && entry.ai.input.brake > 0.1);
  assert.ok(entry.ai.vFree < before.ai.vFree - 8, 'radius dan backward pass menentukan titik rem');
});

test('berdampingan di lurus: pertahankan jalur dan laju, tanpa dorongan magnet', () => {
  const { me, rivals, ai, all } = scene([[0, 2.2, 44]]);
  assert.equal(ai.intent, 'race');
  assert.ok(ai.sideHi <= rivals[0].physics.loc.d - 1.5);
  assert.equal(ai.input.brake, 0);
  let closest = Infinity;
  for (let i = 0; i < 120; i++) {
    me.physics.step(STEP, ai.read(STEP, all));
    rivals[0].physics.step(STEP, { throttle: 0.65, brake: 0, rearBrake: 0, steer: 0 });
    closest = Math.min(closest, Math.abs(me.physics.loc.d - rivals[0].physics.loc.d));
    assert.equal(bikeOverlap(me.physics, rivals[0].physics), null);
  }
  assert.ok(closest > 1.25, `tidak mendekat mendadak saat sejajar (${closest.toFixed(2)} m)`);
});

test('mengikuti rider lambat bila dua celah terisi: rem untuk jarak, bukan memaksa salip', () => {
  const { ai, rivals, all } = scene([[12, 0, 30], [1.2, 2.2, 44], [1.2, -2.2, 44]]);
  assert.equal(ai.intent, 'follow');
  assert.equal(ai.passTarget, null);
  assert.ok(ai.input.brake > 0.1, 'kecepatan dibatasi oleh rider yang lebih lambat');
  const goal = ai.tactics.space + 0.18;
  assert.equal(ai.corridor(ai.near[0].dev + goal, ai.near[0]).clear, false);
  assert.equal(ai.corridor(ai.near[0].dev - goal, ai.near[0]).clear, false);
  // Pergeseran kecil rider samping tidak boleh membuat pilihan sisi berganti-ganti.
  for (let i = 0; i < 10; i++) {
    rivals[1].physics.placeAt(STRAIGHT + 1.2, base(STRAIGHT + 1.2) + 2.2 + 0.1 * (i % 2));
    rivals[2].physics.placeAt(STRAIGHT + 1.2, base(STRAIGHT + 1.2) - 2.2 - 0.1 * (i % 2));
    ai.time += 0.125;
    ai.tacticClock = 0;
    ai.think(all);
    assert.equal(ai.passSide, 0);
  }
});

test('salip di lurus: pilih celah aman, berkomitmen sampai clear, lalu kembali bertahap', () => {
  const { me, rivals, ai, all } = scene([[28, 0, 30]]);
  const lead = rivals[0];
  assert.equal(ai.intent, 'pass');
  assert.equal(ai.passTarget, lead);
  const side = ai.passSide;
  let passed = false;
  let crossingGap = Infinity;
  let off = 0;
  for (let i = 0; i < 600; i++) {
    me.physics.step(STEP, ai.read(STEP, all));
    lead.physics.step(STEP, { throttle: 0, brake: 0, rearBrake: 0, steer: 0 });
    let gap = lead.physics.loc.s - me.physics.loc.s;
    if (gap > track.length / 2) gap -= track.length;
    if (gap < -track.length / 2) gap += track.length;
    if (Math.abs(gap) < 2) crossingGap = Math.min(crossingGap, Math.abs(me.physics.loc.d - lead.physics.loc.d));
    if (me.physics.surface > SURFACE.KERB) off += STEP;
    assert.equal(bikeOverlap(me.physics, lead.physics), null, 'tanpa tabrakan saat melewati buritan');
    if (gap > -5) assert.equal(ai.passSide, side, 'tidak melepas target hanya karena tidak lagi segaris');
    if (gap < -6 && ai.passTarget === null) { passed = true; break; }
  }
  assert.ok(passed, 'rider lambat dilewati oleh fisika motor, bukan teleport');
  assert.ok(crossingGap > 1.5, `ruang di saat sejajar: ${crossingGap.toFixed(2)} m`);
  assert.equal(off, 0);
  assert.equal(ai.passSide, 0);
  assert.ok(Math.abs(ai.T) > 0.5, 'kembali ke racing line belum selesai seketika');
});

test('entry rombongan: radius memicu rem, celah tikungan yang sempit tidak dipaksa', () => {
  const s = CORNER.start * track.ds - 40;
  const { ai } = scene([[18, 0, 34], [10, 2, 48], [12, -2, 49]], { s, dev: 0, v: 55 });
  assert.equal(ai.cornerDir, CORNER.dir);
  assert.ok(ai.cornerDist < 60);
  assert.equal(ai.intent, 'follow');
  assert.equal(ai.passSide, 0);
  assert.ok(ai.input.brake > 0.1, 'kecepatan apex direncanakan dari kelengkungan & lalu lintas');
});

test('diapit dua rider: jika batas lateral bersilangan, tidak melompat ke titik tengah', () => {
  const { me, ai } = scene([[0, 1.55, 44], [0, -1.55, 44], [10, 0, 30]], { dev: 0, v: 44 });
  assert.ok(ai.sideLo > ai.sideHi, 'dua motor hanya menyisakan koridor sempit');
  assert.ok(Math.abs(ai.beside(me.physics.loc.d + 3) - me.physics.loc.d) < 0.01);
  assert.equal(ai.passSide, 0);
  assert.ok(ai.input.brake > 0.05, 'mengurangi laju saat terjepit di belakang rider lambat');
});

test('dekat pemain pada corner entry: tidak mengiris jalurnya demi posisi', () => {
  const s = CORNER.start * track.ds - 130;
  const { ai, rivals } = scene([[25, 0, 32], [5, 2.2, 47]], { s, dev: 0.3, v: 46 });
  // Rival kedua mewakili pemain manusia yang mendekat di sisi kanan.
  assert.ok(ai.cornerDist < 170);
  assert.notEqual(ai.passSide, 1, 'sisi pemain ditempati sampai posisi diprediksi aman');
  assert.ok(ai.passTarget === null || ai.passTarget === rivals[0]);
  assert.ok(ai.input.brake >= 0);
});

test('crowded exit: tetapkan jalur sampai kembali aman dan tidak keluar aspal', () => {
  const s = CORNER.end * track.ds + 12;
  const { me, rivals, ai, all } = scene([[16, 0, 28], [3, 2.1, 34], [3, -2.1, 34]], { s, dev: 0, v: 34 });
  assert.equal(ai.passSide, 0);
  assert.equal(ai.intent, 'follow');
  let off = 0;
  for (let i = 0; i < 90; i++) {
    me.physics.step(STEP, ai.read(STEP, all));
    for (const r of rivals) r.physics.step(STEP, { throttle: 0.4, brake: 0, rearBrake: 0, steer: 0 });
    if (me.physics.surface > SURFACE.KERB) off += STEP;
  }
  assert.ok(off < 0.05, `motor tetap di lintasan pada exit (${off.toFixed(2)} dtk)`);
  assert.ok(Math.abs(ai.T) < 2, 'tidak melompat ke luar untuk melewati rombongan');
});

test('bertahan saat dikejar dari belakang: tahan jalur, jangan menutup pintu atau mengerem', () => {
  const { ai, me } = scene([[-15, 0.8, 60]]);
  assert.equal(ai.intent, 'defend');
  assert.equal(ai.passSide, 0);
  assert.ok(Math.abs(ai.holdGoal - (me.physics.loc.d - ai.baseLine(me.physics.loc.s))) < 0.05);
  assert.equal(ai.input.brake, 0, 'rider di belakang tidak menjadi alasan untuk mengerem');
});

test('kelompok rapat: semua rider dan kecepatan belakang memengaruhi sisi salip', () => {
  const open = scene([[25, 0, 30]]);
  assert.equal(open.ai.passSide, 1, 'jalur natural dari sisi yang sudah ditempati');
  const right = scene([[25, 0, 30], [10, 2.2, 43]]);
  assert.equal(right.ai.passSide, -1, 'ada rider di kanan di depan');
  const rear = scene([[25, 0, 30], [-10, 2.2, 60]]);
  assert.equal(rear.ai.passSide, -1, 'rider cepat yang menyusul dari belakang menutup jalur kanan');
  const both = scene([[25, 0, 30], [4, 2.2, 43], [4, -2.2, 43]]);
  assert.equal(both.ai.intent, 'follow');
  assert.equal(both.ai.passSide, 0, 'tidak menerobos kelompok ketika dua sisi tertutup');
});

test('pindah jalur mendadak: prediksi drift menolak sisi itu; serangan batal tanpa pindah sisi paksa', () => {
  const approaching = scene([[25, 0, 30, -0.08]]);
  assert.equal(approaching.ai.passSide, -1, 'rider depan bergerak ke kanan');
  const { me, rivals, ai, all } = scene([[25, 0, 30]]);
  assert.equal(ai.passSide, 1);
  rivals[0].physics.course -= 0.08; // rider depan membelok masuk ke jalur salip
  ai.time += 0.125;
  ai.tacticClock = 0;
  ai.think(all);
  assert.equal(ai.passTarget, null, 'celah baru dinilai tidak aman');
  assert.equal(ai.passSide, 0, 'tidak membanting ke sisi sebaliknya');
  assert.equal(ai.intent, 'hold');
  assert.ok(ai.T >= 0, 'motor mempertahankan jalur sementara mengurangi laju');
  assert.ok(Math.abs(me.physics.loc.d - base(me.physics.loc.s) - 0.3) < 0.02, 'keputusan tidak memindahkan fisika motor');
});

test('ketika target sudah dilewati, kembalinya ditahan jika rider berikut mengisi racing line', () => {
  const me = rider(STRAIGHT, 2, 44);
  const passed = rider(STRAIGHT - 7, 0, 35);
  const occupied = rider(STRAIGHT, 0, 44);
  const ai = new AIDriver(track, me.physics, { percent: 85, style: 'balanced', seed: 7 });
  ai.me = me;
  ai.passTarget = passed;
  ai.passSide = 1;
  ai.passGoal = ai.T = 2.1;
  ai.intent = 'pass';
  ai.vFree = 85;
  ai.time = 1;
  ai.think([me, passed, occupied]);
  assert.equal(ai.passTarget, null);
  assert.equal(ai.intent, 'hold');
  assert.ok(ai.T > 1.9, 'tidak memotong rider lain di lajur semula');
  occupied.physics.placeAt(STRAIGHT - 15, base(STRAIGHT - 15));
  ai.time += 0.125;
  ai.tacticClock = 0;
  ai.think([me, passed, occupied]);
  assert.ok(ai.T < 2.1, 'kembali ke racing line hanya setelah kosong');
});

test('target melesat menjauh: salipan gagal diakui, lalu tunggu sebelum memilih sisi baru', () => {
  const { ai, rivals, all } = scene([[25, 0, 30]]);
  assert.equal(ai.intent, 'pass');
  const escaped = rivals[0].physics;
  escaped.placeAt(STRAIGHT + 40, base(STRAIGHT + 40));
  escaped.v = 50;
  for (let i = 0; i < 540; i++) ai.read(STEP, all);
  assert.equal(ai.passTarget, null, 'tidak menguntit selamanya dari lajur luar');
  assert.equal(ai.passSide, 0);
  assert.ok(ai.cooldown > 0, 'belum berbalik menyerang pada frame berikutnya');
});

test('rider mendadak menutup sisi saat sudah sejajar: rem dan beri jalan, bukan swerve atau kontak', () => {
  for (const source of ['pemain', 'AI']) {
    const me = rider(STRAIGHT, 2.1, 44);
    const cutting = rider(STRAIGHT + 1.8, 0, 43, -0.09);
    // AI lain sedang melakukan perubahan jalur yang disengaja, bukan sekadar
    // mengikuti racing line di tikungan. Pemain tidak punya intent yang diketahui.
    if (source === 'AI') cutting.driver = { intent: 'pass', passSide: 1 };
    const ai = new AIDriver(track, me.physics, { percent: 85, style: 'balanced', seed: 7 });
    ai.me = me;
    ai.vFree = 85;
    ai.passTarget = cutting;
    ai.passSide = 1;
    ai.passGoal = ai.T = 2.1;
    ai.intent = 'pass';
    let maxBrake = 0;
    for (let i = 0; i < 120; i++) {
      me.physics.step(STEP, ai.read(STEP, [me, cutting]));
      cutting.physics.step(STEP, { throttle: 0.6, brake: 0, rearBrake: 0, steer: 0 });
      maxBrake = Math.max(maxBrake, ai.input.brake);
      assert.equal(bikeOverlap(me.physics, cutting.physics), null, `${source}: badan motor tidak saling menembus`);
      assert.equal(ai.passSide, 1, `${source}: sisi tidak berganti saat rider lain mendekat`);
    }
    assert.ok(maxBrake > 0.5, `${source}: mengalah secara longitudinal, bukan semata animasi`);
    assert.ok(cutting.physics.loc.s - me.physics.loc.s > 4, `${source}: pemotong diberi ruang di depan`);
  }
});

test('kepribadian memengaruhi kesempatan menyerang/ruang tanpa menaikkan top speed', () => {
  const aggressive = scene([[75, 0, 30]], { style: 'aggressive' });
  const defensive = scene([[75, 0, 30]], { style: 'defensive' });
  assert.equal(aggressive.ai.passTarget, aggressive.rivals[0]);
  assert.equal(defensive.ai.passTarget, null);
  assert.equal(defensive.ai.intent, 'follow');
  assert.ok(defensive.ai.tactics.space > aggressive.ai.tactics.space);
  assert.ok(defensive.ai.tactics.headway > aggressive.ai.tactics.headway);
  assert.equal(defensive.ai.prof.aLat, aggressive.ai.prof.aLat, 'skill dan laju puncak tetap sama');
  const race = new Race(track, new BikePhysics(track), {
    player: RIDERS[0], rivals: RIDERS.slice(1), seed: 2,
  });
  assert.deepEqual(new Set(race.riders.slice(1).map((r) => r.driver.style)),
    new Set(['aggressive', 'balanced', 'defensive']));
});

test('strategi 8 Hz, kontrol 40 Hz dan steering per langkah tetap konsisten lintas FPS', () => {
  const counts = [];
  for (const hz of [30, 60, 120]) {
    const { ai, all } = scene([]);
    ai.reset();
    let strategies = 0;
    let controls = 0;
    const oldDecide = ai.decide.bind(ai);
    const oldThink = ai.think.bind(ai);
    ai.decide = (...args) => { strategies++; return oldDecide(...args); };
    ai.think = (...args) => { controls++; return oldThink(...args); };
    for (let i = 0; i < 2 * hz; i++) ai.read(1 / hz, all);
    counts.push([controls, strategies, ai.passSide, ai.intent]);
  }
  for (const [controls, strategies, side, intent] of counts) {
    assert.ok(controls >= 79 && controls <= 81, `${controls} siklus kontrol / 2 dtk`);
    assert.ok(strategies >= 15 && strategies <= 17, `${strategies} keputusan / 2 dtk`);
    assert.equal(side, 0);
    assert.equal(intent, 'race');
  }
});

test('Race membaca semua AI dari snapshot fisika yang sama sebelum melangkahkan motor', () => {
  const race = new Race(track, new BikePhysics(track), { player: RIDERS[0], rivals: RIDERS.slice(1, 3), seed: 4 });
  while (race.state === 'countdown') race.step(STEP);
  race.clock = 20;
  const [player, first, second] = race.riders;
  for (const r of race.riders) {
    r.physics.v = 35;
    r.physics.gear = 3;
    r.physics.rpm = r.physics.gearRpm(3);
  }
  const before = race.riders.map((r) => [r.physics.x, r.physics.z]);
  const seen = [];
  for (const r of [first, second]) {
    const read = r.driver.read.bind(r.driver);
    r.driver.read = (dt, riders) => {
      seen.push(riders.map((other) => [other.physics.x, other.physics.z]));
      return read(dt, riders);
    };
  }
  race.step(STEP, { throttle: 1, brake: 0, steer: 0 });
  assert.deepEqual(seen, [before, before], 'urutan indeks rider tidak mengubah posisi yang diamati AI');
  assert.notDeepEqual([player.physics.x, player.physics.z], before[0], 'fisika baru bergerak setelah keputusan');
});
