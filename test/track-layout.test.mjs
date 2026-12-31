import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack, HALF_WIDTH, SAMUDRA_BATIK_GAP, SAMUDRA_PAINT_WIDTH, startDistance, SURFACE } from '../src/game/track.js';
import { BikePhysics } from '../src/game/physics.js';

test('Sentul uses the official 11-turn, 3.965 km centerline', () => {
  const track = createTrack('sentul');
  assert.equal(track.name, 'Sentul International Circuit');
  assert.ok(track.length > 3950 && track.length < 3980, `panjang ${track.length}`);
  assert.equal(track.corners.length, 11);
  // Arah balap di lurus utama: kanan -> kiri (barat), sesuai panah merah referensi.
  assert.ok(track.pose(0, 0).tx < -0.99);
  // Lurus utama adalah ruas terpanjang dan pitlane berada di sisi kiri arah balap.
  const longest = Math.max(...track.straights.map((s) => s.len));
  assert.ok(longest > 850 && longest < 950, `lurus terpanjang ${longest}`);
  assert.equal(track.pitlane.side, 0);
  assert.equal(track.mainGrandstand.side, 1);
  assert.ok(startDistance(track) > 0 && startDistance(track) < track.length);
});

test('all circuits remain closed and have valid start/finish poses', () => {
  for (const id of ['tanjung', 'samudra', 'sentul']) {
    const track = createTrack(id);
    const p = track.pose(0, 0);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.heading), id);
    assert.ok(track.N > 1000 && track.ds > 1.9 && track.ds < 2.1, id);
    assert.ok(track.corners.length >= 11, id);
  }
});

test('Samudra memiliki run-off aspal dua sisi sepanjang lap dan track-limit hijau di beberapa sektor saja', () => {
  const track = createTrack('samudra');
  for (const [side, sd] of track.sides.entries()) {
    let greenSamples = 0;
    for (let i = 0; i < track.N; i++) {
      if (side === 0 && track.pit.active[i]) continue; // cabang pit menyela garis kiri
      assert.ok(sd.runoff[i] >= 3.4, `sisi ${side}, s=${(i * track.ds).toFixed(0)} punya alas run-off`);
      assert.ok(HALF_WIDTH + sd.kerb[i] + sd.runoff[i] < sd.wall[i] - 0.5,
        'cat tidak menembus dinding pembatas');
      assert.equal(track.surfaceAt(i, sd.dir * (HALF_WIDTH + sd.kerb[i] + 1.5)), SURFACE.RUNOFF);
      if (sd.greenLimit[i] > 0.9) greenSamples++;
      const next = sd.greenLimit[(i + 1) % track.N];
      assert.ok(Math.abs(next - sd.greenLimit[i]) < 0.2, 'ujung batas hijau bertransisi, tidak patah');
    }
    assert.ok(greenSamples > 300 && greenSamples < track.N / 2, 'hijau hanya pada sektor terpilih');
    for (const turn of [2, 5, 8, 10, 13, 16]) {
      assert.ok(sd.greenLimit[track.corners[turn - 1].apex] > 0.99, `T${turn}: dua sisi hijau`);
    }
    assert.equal(sd.greenLimit[track.corners[0].apex], 0, 'T1 tanpa hijau, merah tetap ada');
  }
  for (const id of ['tanjung', 'sentul']) {
    assert.ok(createTrack(id).sides.every((side) => side.greenLimit === null), `${id}: tanpa cat Samudra`);
  }
});

test('T1 Samudra diganti aspal polos, motif sisanya tak menumpuk cat atau melayang di atas gravel', () => {
  const track = createTrack('samudra');
  const outside = track.sides[0]; // T1, T10, T15, T16 menikung kanan: run-off di kiri
  const first = track.corners[0];
  for (let i = first.start; i <= first.end; i++) {
    assert.equal(outside.batik[i], 0, `T1 sampel ${i}: tak ada motif`);
    if (i < first.apex) continue; // di awal sebelum taper, runoff lebarnya bertahap
    assert.ok(outside.runoff[i] >= SAMUDRA_PAINT_WIDTH + SAMUDRA_BATIK_GAP + 9.5,
      `T1 sampel ${i}: area bekas batik tetap diaspal`);
    assert.equal(track.surfaceAt(i, -(HALF_WIDTH + outside.kerb[i] + 11)), SURFACE.RUNOFF,
      `T1 sampel ${i}: aspal di depan pit exit bukan gravel`);
  }
  assert.equal(track.pit.active[first.apex], 1, 'T1 masih di mulut pit exit');
  assert.ok(track.sides[1].runoff[first.apex] > 3.4, 'sisi seberang tidak berubah');
  for (const num of [10, 15, 16]) {
    assert.ok(outside.batik[track.corners[num - 1].apex] > 9.5, `T${num}: batik tetap ada`);
  }
  let samples = 0;
  for (const sd of track.sides) {
    for (let i = 0; i < track.N; i++) {
      const width = sd.batik[i];
      if (width < 0.1) continue;
      samples++;
      const edge = HALF_WIDTH + sd.kerb[i];
      const begin = Math.max(edge + SAMUDRA_PAINT_WIDTH + SAMUDRA_BATIK_GAP,
        sd.dir < 0 && track.pit.active[i] ? Math.abs(track.pit.out[i]) + 0.25 : 0);
      assert.ok(begin + width + 0.3 <= edge + sd.runoff[i],
        `motif di s=${(i * track.ds).toFixed(0)} tidak menyeberang alas aspal`);
      for (const part of [0.05, 0.5, 0.95]) {
        assert.equal(track.surfaceAt(i, sd.dir * (begin + part * width)), SURFACE.RUNOFF,
          `s=${(i * track.ds).toFixed(0)}: batik tidak dianggap gravel oleh fisika`);
      }
    }
  }
  assert.ok(samples > 140, 'batik di tikungan lain masih cukup panjang');
});

test('motor bisa melintasi cat menuju batik dan melaju di bekas batik T1 tanpa glitch', () => {
  const track = createTrack('samudra');
  for (const classId of ['motogp', 'moto3']) {
    for (const turn of [1, 10, 15]) {
      const bike = new BikePhysics(track, classId);
      bike.placeAt(track.corners[turn - 1].apex * track.ds, -8.5);
      bike.assist = false;
      bike.v = 12;
      bike.gear = 2;
      bike.rpm = bike.gearRpm(2);
      bike.course += 0.3; // menyilang pita merah menuju area luar tikungan
      let motifFrames = 0;
      for (let frame = 0; frame < 180; frame++) {
        const oldX = bike.x, oldZ = bike.z, oldV = bike.v;
        bike.step(1 / 120, { throttle: 0, brake: 0, rearBrake: 0, steer: 0, wheelie: 0 });
        const i = bike.loc.i, sd = track.sides[0];
        const motifStart = HALF_WIDTH + sd.kerb[i] + SAMUDRA_PAINT_WIDTH + SAMUDRA_BATIK_GAP;
        if (-bike.loc.d > motifStart + 0.2 && -bike.loc.d < motifStart + sd.batik[i] - 0.2) motifFrames++;
        assert.equal(bike.surface, SURFACE.RUNOFF, `${classId} T${turn} frame ${frame}: permukaan aspal`);
        assert.equal(bike.wallTouch, 0, `${classId} T${turn}: tidak menabrak dinding tak terlihat`);
        assert.ok(Math.hypot(bike.x - oldX, bike.z - oldZ) <= oldV / 120 + 0.05,
          `${classId} T${turn}: posisi tidak meloncat`);
        assert.ok(Number.isFinite(bike.heading) && Number.isFinite(bike.lean), `${classId} T${turn}: pose tetap valid`);
      }
      if (turn !== 1) assert.ok(motifFrames > 80, `${classId} T${turn}: benar-benar menginjak batik`);
      else assert.equal(motifFrames, 0, 'T1 hanya aspal polos');
      assert.ok(bike.v > 7.5, `${classId} T${turn}: motor tidak tiba-tiba berhenti`);
    }
  }
});
