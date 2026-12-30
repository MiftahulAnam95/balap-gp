import test from 'node:test';
import assert from 'node:assert/strict';
import { legWavePhases, seatButtDrop, seatHipCorrection } from '../src/game/riderPose.js';

test('leg wave opens the knee before the foot leaves the peg', () => {
  const phases = [0, 0.2, 0.5, 0.6, 0.8, 1].map((w) => ({ w, ...legWavePhases(w) }));
  const at = (w) => phases.find((p) => p.w === w);
  assert.equal(at(0).open, 0);
  assert.equal(at(0).dangle, 0);
  // Fase pertama: lutut sudah terbuka, kaki masih belum digantung.
  assert.ok(at(0.5).open > 0.9);
  assert.ok(at(0.5).dangle < 0.01);
  // Fase kedua: kaki baru mulai menggantung setelah lutut terbuka penuh.
  assert.ok(at(0.6).dangle > 0 && at(0.6).dangle < 1);
  assert.equal(at(1).dangle, 1);
  for (let i = 1; i < phases.length; i++) {
    assert.ok(phases[i].open >= phases[i - 1].open, 'bukaan lutut monoton naik');
    assert.ok(phases[i].dangle >= phases[i - 1].dangle, 'gantungan kaki monoton naik');
  }
  // Urutan menutup otomatis terbalik: kaki kembali ke pijakan sebelum lutut rapat.
  assert.ok(at(0.6).open > at(0.6).dangle);
  assert.ok(legWavePhases(-1).dangle === 0 && legWavePhases(2).dangle === 1);
});

test('seat contact pulls the hip down onto the seat and never sinks into it', () => {
  const drop = seatButtDrop(1.08);
  assert.ok(drop > 0.1 && drop < 0.16);
  assert.ok(seatButtDrop(1.25) < drop, 'badan makin menunduk, offset bokong menyusut');
  // Bokong 3 cm di atas jok -> pinggul diturunkan sampai menyisakan celah minimum.
  const seatY = 0.87;
  const floatingHip = seatY + drop + 0.03;
  const fixed = floatingHip + seatHipCorrection(floatingHip, seatY, drop);
  assert.ok(Math.abs(fixed - (seatY + 0.004 + drop)) < 1e-9);
  // Bokong sudah menembus jok -> pinggul diangkat.
  const sunkHip = seatY + drop - 0.02;
  assert.ok(seatHipCorrection(sunkHip, seatY, drop) > 0);
  // Koreksi dibatasi agar suspensi/wheelie tidak membuat pose meloncat.
  assert.ok(Math.abs(seatHipCorrection(seatY + drop + 1, seatY, drop)) <= 0.05);
});
