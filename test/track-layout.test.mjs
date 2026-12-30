import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack, startDistance } from '../src/game/track.js';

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
