import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack, SURFACE } from '../src/game/track.js';
import { BikePhysics, brakeDecel } from '../src/game/physics.js';
import { AIDriver, difficultyProfile } from '../src/game/ai.js';
import { Race, gridSlot } from '../src/game/race.js';
import { RIDERS } from '../src/game/riders.js';
import { throttleTwist } from '../src/game/riderPose.js';

const STEP = 1 / 120;
const TRACKS = ['tanjung', 'samudra', 'sentul'];

/** Satu AI sendirian: `laps` lap terbang setelah melintas garis start. */
function soloLaps(track, percent, laps = 1, { classId = 'motogp', seed = 7, paceBias = 0 } = {}) {
  const p = new BikePhysics(track, classId);
  const ai = new AIDriver(track, p, { percent, seed, paceBias });
  p.placeAt(track.length - 20, 0);
  let prevS = p.loc.s;
  let prog = -20;
  let t = 0;
  let lapStart = null;
  const times = [];
  const stat = { off: 0, wall: 0, maxLean: 0 };
  while (times.length < laps && t < 400 * (laps + 1)) {
    p.step(STEP, ai.read(STEP));
    p.events.length = 0;
    t += STEP;
    let ds = p.loc.s - prevS;
    if (ds > track.length / 2) ds -= track.length;
    else if (ds < -track.length / 2) ds += track.length;
    prevS = p.loc.s;
    const before = prog;
    prog += ds;
    if (Math.floor(prog / track.length) > Math.floor(before / track.length)) {
      if (lapStart !== null) times.push(t - lapStart);
      lapStart = t;
    }
    if (p.surface > SURFACE.KERB) stat.off += STEP;
    if (p.wallTouch > 0) stat.wall += STEP;
    stat.maxLean = Math.max(stat.maxLean, Math.abs(p.lean));
  }
  return { times, ...stat };
}

/** Balapan penuh tanpa browser; motor "pemain" dikendarai AI `autoPlayer` %. */
function runRace(trackId, options) {
  const track = createTrack(trackId);
  const race = new Race(track, new BikePhysics(track), { player: RIDERS[0], rivals: RIDERS.slice(1), seed: 1, ...options });
  const out = { race, passes: [], contacts: 0, off: race.riders.map(() => 0), wall: race.riders.map(() => 0), fought: new Set() };
  let t = 0;
  while (!race.done && t < 1800) {
    race.step(STEP);
    t += STEP;
    race.player.physics.events.length = 0;
    race.riders.forEach((r, i) => {
      if (r.physics.surface > SURFACE.KERB) out.off[i] += STEP;
      if (r.physics.wallTouch > 0) out.wall[i] += STEP;
    });
    for (const e of race.events) {
      if (e.type === 'contact') out.contacts++;
      if (e.type === 'pass') {
        out.passes.push({ by: e.by, on: e.on, t: race.clock });
        // Tepat setelah disalip, AI harus berada dalam mode membalas terhadap penyalipnya.
        if (!e.on.isPlayer && !e.on.finished && e.on.driver.rival === e.by && e.on.driver.fire === 1) out.fought.add(e.on);
      }
    }
    race.events.length = 0;
  }
  return out;
}

test('persentase kesulitan memetakan kemampuan secara monoton', () => {
  let prev = null;
  for (let pct = 0; pct <= 100; pct += 10) {
    const p = difficultyProfile(pct);
    if (prev) {
      assert.ok(p.aLat > prev.aLat, `gaya lateral naik di ${pct}%`);
      assert.ok(p.brake > prev.brake, `titik rem makin dalam di ${pct}%`);
      assert.ok(p.power >= prev.power && p.reaction < prev.reaction && p.wander < prev.wander);
    }
    prev = p;
  }
  // Di luar rentang dijepit, bukan diekstrapolasi.
  assert.deepEqual(difficultyProfile(150), difficultyProfile(100));
  assert.deepEqual(difficultyProfile(-20), difficultyProfile(0));
});

test('AI menuntaskan lap di semua sirkuit tanpa keluar aspal atau menyentuh pagar', () => {
  for (const id of TRACKS) {
    const track = createTrack(id);
    for (const percent of [0, 50, 100]) {
      const r = soloLaps(track, percent);
      assert.equal(r.times.length, 1, `${id} ${percent}%: lap selesai`);
      assert.ok(r.off < 0.05, `${id} ${percent}%: ${r.off.toFixed(2)} dtk di luar aspal`);
      assert.equal(r.wall, 0, `${id} ${percent}%: menyentuh pagar`);
    }
  }
});

test('semakin besar persentase kesulitan, semakin cepat lap AI', () => {
  for (const id of TRACKS) {
    const track = createTrack(id);
    const laps = [0, 25, 50, 75, 100].map((percent) => soloLaps(track, percent).times[0]);
    for (let i = 1; i < laps.length; i++) {
      assert.ok(laps[i] < laps[i - 1] - 1, `${id}: ${laps.map((t) => t.toFixed(1)).join(' > ')}`);
    }
    // Rentang yang berarti bagi pemain: 0% minimal 15% lebih lambat daripada 100%.
    assert.ok(laps[0] > laps[4] * 1.15, `${id}: rentang ${laps[0].toFixed(1)} vs ${laps[4].toFixed(1)}`);
  }
});

test('AI 100% memberi tantangan nyata di semua trek tanpa keluar aspal, juga pada motor Moto3', () => {
  const limits = { tanjung: 85.5, samudra: 94.5, sentul: 85.5 };
  for (const id of TRACKS) {
    const track = createTrack(id);
    const skilled = soloLaps(track, 100);
    const advanced = soloLaps(track, 90);
    assert.ok(skilled.times[0] < advanced.times[0] - 1.5,
      `${id}: level 100% ${skilled.times[0].toFixed(2)} dtk, 90% ${advanced.times[0].toFixed(2)} dtk`);
    assert.ok(skilled.times[0] < limits[id], `${id}: batas waktu kompetitif ${limits[id]} dtk`);
    for (const classId of ['motogp', 'moto3']) {
      // Variasi seed & kecepatan karakter balapan: tidak boleh mengejar lap dengan
      // menabrak wall atau melintasi rumput. Input tetap lewat BikePhysics.
      for (const seed of [7, 103]) {
        const r = soloLaps(track, 100, 1, { classId, seed, paceBias: 0.014 });
        assert.ok(r.times.length === 1 && r.off < 0.05 && r.wall === 0,
          `${id} ${classId} seed ${seed}: lap=${r.times[0]}, off=${r.off.toFixed(2)}, wall=${r.wall}`);
      }
    }
  }
});

test('gaya berkendara AI wajar: satu kali rem per zona pengereman dan tidak zig-zag', () => {
  // Galat posisi kecil belum berarti terlihat natural. Yang dijaga di sini adalah hal yang
  // tampak di layar: rem yang berkedip membuat pembalap mengangguk-angguk, dan garis yang
  // bergelombang pendek membuat motor menggeliat di trek lurus.
  for (const id of TRACKS) {
    const track = createTrack(id);
    for (const percent of [0, 50, 100]) {
      const p = new BikePhysics(track);
      const ai = new AIDriver(track, p, { percent, seed: 7 });
      p.placeAt(track.length - 20, 0);
      let prevS = p.loc.s;
      let prog = -20;
      let lap = -1;
      let braking = false;
      let brakes = 0;
      let side = 0;
      let flips = 0;
      while (lap < 1) {
        p.step(STEP, ai.read(STEP));
        p.events.length = 0;
        let ds = p.loc.s - prevS;
        if (ds > track.length / 2) ds -= track.length;
        else if (ds < -track.length / 2) ds += track.length;
        prevS = p.loc.s;
        const before = prog;
        prog += ds;
        if (Math.floor(prog / track.length) > Math.floor(before / track.length)) lap++;
        if (lap !== 0) continue;
        if (!braking && p.brakeF > 0.05) {
          braking = true;
          brakes++;
        } else if (braking && p.brakeF < 0.02) braking = false;
        const deg = (p.lean * 180) / Math.PI;
        const now = deg > 2 ? 1 : deg < -2 ? -1 : side;
        if (now !== side && side !== 0) flips++;
        side = now;
      }
      const corners = track.corners.length;
      assert.ok(brakes >= 6 && brakes <= corners * 1.6, `${id} ${percent}%: ${brakes} kali rem untuk ${corners} tikungan`);
      assert.ok(flips <= corners + 8, `${id} ${percent}%: ${flips} kali ganti arah rebah untuk ${corners} tikungan`);
    }
  }
});

test('model rem AI cocok dengan fisika sungguhan', () => {
  // AI menentukan titik rem dari brakeDecel(); bila step() diubah tanpa memperbarui model
  // ini, AI akan mengerem terlalu telat atau terlalu awal.
  const track = createTrack('tanjung');
  const p = new BikePhysics(track);
  const main = track.straights.reduce((a, b) => (b.len > a.len ? b : a));
  p.placeAt(main.i0 * track.ds + 5, 0);
  p.v = 88;
  p.gear = 6;
  p.throttle = 0;
  p.brakeF = 1;
  const x0 = p.x;
  const z0 = p.z;
  while (p.v > 35) p.step(STEP, { throttle: 0, brake: 1, rearBrake: 0, steer: 0 });
  const real = Math.hypot(p.x - x0, p.z - z0);
  let model = 0;
  for (let v = 88; v > 35; ) {
    const a = brakeDecel(v, 1, 0);
    model += v * STEP;
    v -= a * STEP;
  }
  // Model sengaja mengabaikan engine brake, jadi jarak model boleh sedikit lebih panjang (aman).
  assert.ok(model >= real * 0.98 && model < real * 1.25, `fisika ${real.toFixed(1)} m, model ${model.toFixed(1)} m`);
});

test('kemampuan dan gaya AI diundi lagi setiap race/rematch, bukan bawaan identitas rider', () => {
  const track = createTrack('sentul');
  const race = new Race(track, new BikePhysics(track), {
    player: RIDERS[0], rivals: RIDERS.slice(1), laps: 1, difficulty: 75, seed: 12,
  });
  const fastest = new Set();
  const profiles = [];
  for (let run = 0; run < 16; run++) {
    if (run) race.reset();
    const drivers = race.riders.slice(1).map((r) => r.driver);
    const biases = drivers.map((d) => d.paceBias);
    assert.equal(new Set(biases).size, 4, 'setiap sesi memiliki sebaran kemampuan yang berbeda');
    assert.equal(drivers.reduce((sum, d) => sum + d.percent, 0) / 4, 75, 'kesulitan menu adalah rerata kemampuan');
    const winnerIndex = biases.indexOf(Math.max(...biases));
    fastest.add(race.riders[winnerIndex + 1].info.id);
    profiles.push(biases);
    for (const d of drivers) assert.equal(d.me.driver, d);
  }
  assert.ok(fastest.size >= 3, 'tak ada rider yang selalu mendapatkan profil tercepat');
  assert.ok(profiles.some((p) => p.some((bias, i) => bias !== profiles[0][i])), 'rematch mengacak ulang profil');
});

test('grid start: lima slot berjenjang di belakang garis, di atas aspal', () => {
  for (const id of TRACKS) {
    const track = createTrack(id);
    const seen = new Set();
    for (let k = 0; k < RIDERS.length; k++) {
      const { s, d } = gridSlot(track, k);
      assert.ok(s < track.length && s > track.length - 40, `${id} slot ${k}: di belakang garis`);
      assert.ok(Math.abs(d) < 5, `${id} slot ${k}: di atas aspal`);
      assert.ok(Math.abs(track.k[Math.floor(s / track.ds) % track.N]) < 0.0035, `${id} slot ${k}: di trek lurus`);
      seen.add(`${s.toFixed(1)}|${d.toFixed(1)}`);
    }
    assert.equal(seen.size, RIDERS.length);
  }
});

test('gas menaikkan RPM di grid tanpa menggerakkan motor sebelum lampu hijau', () => {
  const track = createTrack('sentul');
  for (const classId of ['motogp', 'moto3']) {
    const race = new Race(track, new BikePhysics(track, classId), {
      player: RIDERS[0], rivals: classId === 'moto3' ? [] : RIDERS.slice(1), gridPos: 1, seed: 7,
    });
    const p = race.player.physics;
    const positions = race.riders.map((r) => [r.physics.x, r.physics.z, r.physics.loc.s, r.physics.v, r.physics.wheelF, r.physics.wheelR]);
    const assertGrid = () => {
      assert.equal(race.clock, 0, 'waktu balapan belum dimulai');
      race.riders.forEach((r, i) => assert.deepEqual(
        [r.physics.x, r.physics.z, r.physics.loc.s, r.physics.v, r.physics.wheelF, r.physics.wheelR], positions[i],
        `${classId}: motor ${i} tetap di grid`,
      ));
    };
    for (let i = 0; i < 60; i++) race.step(STEP, { throttle: 1, brake: 1, rearBrake: 1, steer: 1 });
    assert.ok(p.throttle > 0.9 && p.rpm > 10000, `${classId}: rev terlihat di HUD dan terdengar di mesin (${p.rpm.toFixed(0)} RPM)`);
    assert.ok(throttleTwist(p.throttle) > 0.43, `${classId}: tangan kanan juga memutar grip walau motor diam`);
    assert.equal(p.gear, 1, 'kopling tidak memindahkan gigi');
    assertGrid();

    for (let i = 0; i < 60; i++) race.step(STEP); // lepas gas sebelum start
    assert.ok(p.throttle < 0.05 && p.rpm < 4500, `${classId}: RPM turun saat gas dilepas`);
    assert.ok(throttleTwist(p.throttle) < 0.025, `${classId}: pergelangan kembali saat gas dilepas`);
    assertGrid();

    while (race.state === 'countdown') race.step(STEP, { throttle: 1, brake: 0, rearBrake: 0, steer: 0 });
    assertGrid(); // termasuk frame transisi saat lampu padam
    assert.ok(p.rpm > 10000, 'RPM tetap tinggi saat siap start');
    race.step(STEP, { throttle: 1, brake: 0, rearBrake: 0, steer: 0 });
    assert.ok(p.v > 0 && race.clock > 0, 'motor baru berakselerasi setelah GO');
    race.reset();
    assert.equal(p.throttle, 0);
    assert.equal(p.rpm, 4200);
  }
});

test('lampu start menahan semua motor, lalu balapan selesai dengan klasemen lengkap', () => {
  const track = createTrack('sentul');
  const race = new Race(track, new BikePhysics(track), { player: RIDERS[0], rivals: RIDERS.slice(1), laps: 2, difficulty: 70, gridPos: 4, seed: 3, autoPlayer: 70 });
  assert.equal(race.state, 'countdown');
  assert.equal(race.player.position, 4);
  const start = race.riders.map((r) => [r.physics.x, r.physics.z]);
  let lightsMax = 0;
  while (race.state === 'countdown') {
    race.step(STEP, { throttle: 1, brake: 0, rearBrake: 0, steer: 0 });
    lightsMax = Math.max(lightsMax, race.lights);
  }
  assert.equal(lightsMax, 5, 'lima lampu merah menyala sebelum padam');
  race.riders.forEach((r, i) => assert.deepEqual([r.physics.x, r.physics.z], start[i], 'tidak ada yang bergerak sebelum lampu padam'));

  let t = 0;
  while (!race.done && t < 900) {
    race.step(STEP);
    race.player.physics.events.length = 0;
    race.events.length = 0;
    t += STEP;
  }
  assert.ok(race.done, 'balapan selesai');
  assert.deepEqual(race.order.map((r) => r.position), [1, 2, 3, 4, 5]);
  for (let i = 0; i < race.order.length; i++) {
    const r = race.order[i];
    assert.ok(r.finished && r.lapsDone === 2, `${r.info.id} menuntaskan 2 lap`);
    assert.ok(r.bestLap > 60 && r.bestLap < 140);
    if (i) assert.ok(r.finishTime >= race.order[i - 1].finishTime, 'urutan finish sesuai waktu');
  }
  assert.equal(race.winner, race.order[0]);
});

test('rider yang lebih cepat menyalip dari posisi buncit; yang disalip membalas', () => {
  for (const id of TRACKS) {
    const { race, passes, fought, off, wall } = runRace(id, { laps: 3, difficulty: 55, gridPos: 5, autoPlayer: 85 });
    assert.ok(race.player.position <= 3, `${id}: pemain 85% finis P${race.player.position} dari P5 melawan AI 55%`);
    const mine = passes.filter((e) => e.by.isPlayer);
    assert.ok(mine.length >= 3, `${id}: ${mine.length} salipan oleh pemain`);
    // "Ketika disalip ingin menyalip lagi": AI yang disalip masuk mode membalas...
    assert.ok(fought.size >= 3, `${id}: ${fought.size} AI masuk mode membalas`);
    // ...dan setidaknya sekali benar-benar merebut kembali posisinya dari penyalipnya.
    const repass = passes.some((e, i) => passes.slice(0, i).some((prev) => prev.by === e.on && prev.on === e.by && e.t - prev.t < 45));
    assert.ok(repass, `${id}: ada salipan balasan`);
    // Rombongan tetap rapi walau saling menyalip.
    off.forEach((s, i) => assert.ok(s < 2, `${id}: rider ${i} ${s.toFixed(1)} dtk di luar aspal`));
    wall.forEach((s, i) => assert.ok(s < 0.5, `${id}: rider ${i} menyentuh pagar`));
  }
});

test('Quick Race 100% mengalahkan pemain AI 85% dengan lap nyata, tanpa rubber-band, grass, atau pagar', () => {
  for (const id of TRACKS) {
    const { race, off, wall, contacts } = runRace(id, { laps: 2, difficulty: 100, gridPos: 5, autoPlayer: 85 });
    assert.ok(race.done && race.player.position >= 4, `${id}: pemain 85% tetap ditantang lawan 100%`);
    assert.ok(race.order[0].bestLap < race.player.bestLap - 2,
      `${id}: rival ${race.order[0].bestLap?.toFixed(2)} dtk vs pemain ${race.player.bestLap?.toFixed(2)} dtk`);
    assert.ok(off.every((seconds) => seconds < 0.05) && wall.every((seconds) => seconds === 0),
      `${id}: tidak menempuh jalan pintas lewat grass atau menabrak pagar`);
    assert.ok(contacts <= 5, `${id}: tidak menabrak pemain demi menyalip`);
    assert.ok(race.riders.slice(1).every((r) => r.driver.percent >= 95 && r.driver.percent <= 100 && r.physics.assist === false),
      'AI tetap memakai BikePhysics yang sama dengan pemain dengan kesulitan teracak di sekitar 100%');
  }
});

test('pemain yang lambat disalip tanpa ditabrak beruntun', () => {
  const { race, passes, contacts } = runRace('tanjung', { laps: 2, difficulty: 80, gridPos: 1, autoPlayer: 30 });
  assert.equal(race.player.position, 5, 'keempat AI 80% melewati pemain 30%');
  assert.ok(passes.filter((e) => e.on.isPlayer).length >= 4);
  assert.ok(contacts <= 8, `${contacts} kontak`);
});

test('motor yang berhenti di grid tidak ditabrak, baik saat start maupun saat rombongan lewat lagi', () => {
  // Pemain tidak menyentuh kontrol sama sekali: lima AI harus memutarinya saat start, lalu
  // melewatinya lagi dengan kecepatan penuh di lap berikutnya.
  for (const gridPos of [1, 3]) {
    const track = createTrack('tanjung');
    const race = new Race(track, new BikePhysics(track), { player: RIDERS[0], rivals: RIDERS.slice(1), laps: 2, difficulty: 80, gridPos, seed: 2 });
    const me = race.player.physics;
    let hits = 0;
    let fast = 0;
    let closest = Infinity;
    let t = 0;
    while (!race.winner && t < 400) {
      race.step(STEP);
      t += STEP;
      me.events.length = 0;
      for (const e of race.events) if (e.type === 'contact' && (e.a.isPlayer || e.b.isPlayer)) hits++;
      race.events.length = 0;
      for (const r of race.riders) {
        if (r.isPlayer || r.physics.v < 30) continue;
        let g = r.physics.loc.s - me.loc.s;
        if (g > track.length / 2) g -= track.length;
        if (g < -track.length / 2) g += track.length;
        if (Math.abs(g) > 1.2) continue;
        fast++;
        closest = Math.min(closest, Math.abs(r.physics.loc.d - me.loc.d));
      }
    }
    assert.ok(race.winner, 'balapan AI tetap berjalan sampai ada pemenang');
    assert.equal(me.v, 0, 'motor pemain tetap diam');
    assert.equal(hits, 0, `start P${gridPos}: ${hits} kontak dengan motor yang berhenti`);
    assert.ok(fast > 0 && closest > 1.5, `start P${gridPos}: dilewati kencang dengan jarak samping ${closest.toFixed(2)} m`);
  }
});

test('mode membalas menaikkan keberanian AI lalu mereda sendiri', () => {
  const track = createTrack('tanjung');
  const p = new BikePhysics(track);
  const ai = new AIDriver(track, p, { percent: 50, seed: 11 });
  const rival = { physics: new BikePhysics(track) };
  p.placeAt(200, 0);
  rival.physics.placeAt(215, 3);
  assert.equal(ai.fire, 0);
  ai.onPassedBy(rival);
  assert.equal(ai.fire, 1);
  assert.equal(ai.rival, rival);
  // Semangatnya turun seiring waktu (±11-18 dtk), tidak menjadi rubber band permanen.
  for (let i = 0; i < 120 * 25; i++) p.step(STEP, ai.read(STEP, [{ physics: p }, rival].slice(1)));
  assert.equal(ai.fire, 0);
});

test('fisika pemain tidak berubah: bantuan kemudi aktif dan tanpa slipstream di luar balapan', () => {
  const track = createTrack('tanjung');
  const p = new BikePhysics(track);
  assert.equal(p.assist, true);
  assert.equal(p.draft, 0);
  p.placeAt(100, 0);
  for (let i = 0; i < 600; i++) p.step(STEP, { throttle: 1, brake: 0, rearBrake: 0, steer: 0 });
  assert.equal(p.draft, 0, 'slipstream hanya diisi oleh Race');
  // Slipstream mengurangi hambatan angin: motor yang menempel lebih cepat di trek lurus.
  const run = (draft) => {
    const q = new BikePhysics(track);
    q.placeAt(track.straights.reduce((a, b) => (b.len > a.len ? b : a)).i0 * track.ds + 5, 0);
    q.v = 70;
    q.gear = 5;
    for (let i = 0; i < 360; i++) {
      q.draft = draft;
      q.step(STEP, { throttle: 1, brake: 0, rearBrake: 0, steer: 0 });
    }
    return q.v;
  };
  assert.ok(run(1) > run(0) + 1, 'slipstream memberi keuntungan kecepatan');
});
