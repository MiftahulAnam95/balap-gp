import test from 'node:test';
import assert from 'node:assert/strict';
import { chestContactMargin, classPoseOffset, offTrackFootStep, OFF_TRACK_FOOT_DELAY, legWavePhases, seatButtDrop, seatHipCorrection, START_RIGHT_FOOT_DELAY, START_RIGHT_FOOT_HOVER, START_RIGHT_FOOT_TRAVEL, startRightFootLift, throttleTwist } from '../src/game/riderPose.js';

test('putaran grip gas mengikuti bukaan throttle, termasuk rev di grid tanpa kecepatan', () => {
  assert.equal(throttleTwist(0), 0);
  assert.equal(throttleTwist(0.5), 0.24);
  assert.equal(throttleTwist(1), 0.48);
  assert.equal(throttleTwist(1.5), throttleTwist(1), 'gas dibatasi pada sudut maksimal');
  assert.equal(throttleTwist(-1), 0, 'melepas gas kembali ke posisi awal');
  // Animasi hanya membaca throttle; speed = 0 tetap menghasilkan putaran penuh.
  assert.ok(throttleTwist(1) > throttleTwist(0));
});

test('kaki kanan naik dengan jeda melayang 0,3 detik di tengah sebelum menapak pijakan', () => {
  const { abs } = Math;
  const mid = START_RIGHT_FOOT_DELAY + START_RIGHT_FOOT_TRAVEL / 2;
  const end = mid + START_RIGHT_FOOT_HOVER + START_RIGHT_FOOT_TRAVEL / 2;
  assert.equal(START_RIGHT_FOOT_HOVER, 0.3);
  assert.equal(startRightFootLift(START_RIGHT_FOOT_DELAY - 0.01), 0, 'belum mulai naik sebelum jeda asli');
  assert.ok(startRightFootLift(START_RIGHT_FOOT_DELAY + 0.04) > 0, 'mulai naik seperti semula');
  assert.ok(abs(startRightFootLift(mid) - 0.52) < 1e-9, 'sudah terangkat dari aspal pada titik melayang');
  for (let t = START_RIGHT_FOOT_DELAY; t <= mid; t += 1 / 120) {
    const oldProgress = (t - START_RIGHT_FOOT_DELAY) / START_RIGHT_FOOT_TRAVEL;
    const oldLift = oldProgress * oldProgress * (3 - 2 * oldProgress);
    assert.ok(startRightFootLift(t) >= oldLift - 1e-9,
      'gerak awal tidak lebih lambat dari animasi semula (bukan memperpanjang waktu menapak)');
  }
  for (const t of [mid, mid + 0.1, mid + 0.2, mid + START_RIGHT_FOOT_HOVER]) {
    assert.ok(abs(startRightFootLift(t) - 0.52) < 1e-9, `tetap melayang pada t=${t}`);
  }
  assert.ok(abs(end - (START_RIGHT_FOOT_DELAY + START_RIGHT_FOOT_TRAVEL + START_RIGHT_FOOT_HOVER)) < 1e-9);
  assert.equal(startRightFootLift(end), 1, 'baru menapak footpeg setelah tambahan 0,3 detik');
  assert.ok(startRightFootLift(START_RIGHT_FOOT_DELAY + START_RIGHT_FOOT_TRAVEL) < 1,
    'pada waktu selesai sebelumnya, kaki kini masih melayang');
  let previous = 0;
  for (let t = START_RIGHT_FOOT_DELAY; t <= end + 0.05; t += 1 / 120) {
    const next = startRightFootLift(t);
    assert.ok(next >= previous - 1e-10 && next <= 1, 'pose harus kontinu dan tidak berbalik saat naik');
    previous = next;
  }
  assert.equal(startRightFootLift(10), 1);
});

test('helm Moto3 menunduk saat idle dan lebih dalam saat tuck; pengereman tegak, MotoGP tetap', () => {
  assert.deepEqual(classPoseOffset('motogp', 0, 0), { torsoPitch: 0, headPitch: 0 });
  assert.deepEqual(classPoseOffset('motogp', 1, 0), { torsoPitch: 0, headPitch: 0 });
  const idle = classPoseOffset('moto3', 0, 0);
  const halfway = classPoseOffset('moto3', 0.5, 0);
  const tuck = classPoseOffset('moto3', 1, 0);
  assert.ok(idle.headPitch > 0.1 && idle.torsoPitch === 0);
  assert.ok(tuck.headPitch > halfway.headPitch && halfway.headPitch > idle.headPitch);
  assert.ok(tuck.torsoPitch > halfway.torsoPitch && halfway.torsoPitch > idle.torsoPitch);
  assert.equal(classPoseOffset('moto3', 0, 1).headPitch, 0, 'helm kembali naik saat mengerem');
});

test('celah dada Moto3 naik mulus dan simetris saat masuk/keluar tikungan, MotoGP tetap', () => {
  const base = 0.005;
  for (const lean of [-1, -0.35, -0.1, 0, 0.1, 0.35, 1]) {
    assert.equal(chestContactMargin('motogp', lean, base), base);
    assert.equal(chestContactMargin('moto3', lean, base), chestContactMargin('moto3', -lean, base));
  }
  assert.equal(chestContactMargin('moto3', 0, base), base, 'posisi tegak tidak berubah');
  assert.equal(chestContactMargin('moto3', 0.35, base), base + 0.03);
  let previous = base;
  for (let hang = 0; hang <= 0.35; hang += 0.005) {
    const next = chestContactMargin('moto3', hang, base);
    assert.ok(next >= previous && next - previous < 0.001, `tidak boleh ada lompatan saat hang=${hang}`);
    previous = next;
  }
});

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
  // Jeda antar fase terbaca: di 40% sinyal lutut sudah hampir terbuka penuh
  // sedangkan kaki sama sekali belum menggantung.
  const early = legWavePhases(0.4);
  assert.ok(early.open > 0.9);
  assert.equal(early.dangle, 0);
});

test('seat contact pulls the hip down onto the seat and never sinks into it', () => {
  const drop = seatButtDrop(1.08);
  assert.ok(drop > 0.1 && drop < 0.16);
  assert.ok(seatButtDrop(1.25) < drop, 'badan makin menunduk, offset bokong menyusut');
  // Badan tegap saat mengerem (pitch kecil) tidak membuat model bokong berlebihan.
  assert.ok(seatButtDrop(0.6) <= 0.16 && seatButtDrop(0.6) > drop);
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

test('off-track drops only the right foot, after the short delay, and returns on track', () => {
  let s = { time: 0, grace: 0, side: -1, down: false };
  const run = (offTrack, seconds) => {
    for (let t = 0; t < seconds; t += 0.05) s = offTrackFootStep(s, offTrack, 0.05);
  };
  run(true, OFF_TRACK_FOOT_DELAY - 0.15);
  assert.equal(s.down, false, 'belum turun sebelum jeda berlalu');
  run(true, 0.2);
  assert.equal(s.down, true);
  assert.equal(s.side, -1, 'hanya kaki kanan');
  run(true, 0.5);
  assert.equal(s.side, -1, 'sisi kaki tetap kanan selama turun');
  run(false, 0.4);
  assert.equal(s.down, false, 'kaki kembali setelah di lintasan');
});
