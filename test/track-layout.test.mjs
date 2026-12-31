import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack, HALF_WIDTH, startDistance, SURFACE } from '../src/game/track.js';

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
