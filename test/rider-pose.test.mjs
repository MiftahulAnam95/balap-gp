import test from 'node:test';
import assert from 'node:assert/strict';
import { chestContactMargin, classPoseOffset, cornerSeatGap, cornerSeatTransfer, helmetContactRelease, offTrackFootStep, OFF_TRACK_FOOT_DELAY, legWavePhases, seatButtDrop, seatHipCorrection, START_RIGHT_FOOT_DELAY, START_RIGHT_FOOT_HOVER, START_RIGHT_FOOT_TRAVEL, startRightFootLift, stepCornerHang, stepLegWavePose, stepWheelieHead, stepWheelieRecovery, throttleTwist, uprightBrakeWeight, wheelieGripReach, wheelieStandingPose, wheelieStance } from '../src/game/riderPose.js';

test('rem di apex tidak menegakkan rider, namun postur pengereman lurus tetap penuh dan pulih mulus', () => {
  const straight = (lean, hip = 0, shoulder = 0) => 1 - Math.max(
    Math.abs(lean / 1.05), Math.abs(hip) * 0.82, Math.abs(shoulder) * 0.75);
  assert.equal(uprightBrakeWeight(straight(0)), 1, 'lurus: postur rem asli tetap penuh');
  for (const side of [-1, 1]) {
    assert.equal(uprightBrakeWeight(straight(side * 0.82, side * 0.8, side * 0.8)), 0,
      'apex kiri maupun kanan: rem boleh bekerja tanpa rider bangun tegak');
    assert.equal(uprightBrakeWeight(straight(0, side * 0.86, side * 0.75)), 0,
      'motor yang baru tegak belum membangunkan rider saat pinggul masih hang-off');
    assert.ok(uprightBrakeWeight(straight(side * 0.32, side * 0.28, side * 0.3)) > 0.3,
      'postur rem kembali bertahap ketika motor dan rider melurus');
  }
  for (let x = 0; x < 1; x += 0.005) {
    const a = uprightBrakeWeight(x), b = uprightBrakeWeight(x + 0.005);
    assert.ok(a >= 0 && a <= 1 && b >= a && b - a < 0.016,
      'perubahan pose rem antarframe tidak meloncat');
  }
});

test('lift jok klip hanya aktif ketika pinggul bergerak, bukan saat lurus atau wheelie', () => {
  assert.equal(cornerSeatTransfer(0), 0, 'key tengah .anm tidak membuat rider lurus mengambang');
  assert.equal(cornerSeatTransfer(0.08), 0);
  assert.equal(cornerSeatTransfer(0.55, 0, 1), 1);
  assert.equal(cornerSeatTransfer(-0.55, 0, -1), 1, 'pindah sisi kiri/kanan simetris');
  assert.equal(cornerSeatTransfer(-0.55, 0, 0), 0.2,
    'pelurusan setir mendarat di jok lebih awal, tetapi tetap ada perpindahan');
  const half = cornerSeatTransfer(0.3, 0, 1);
  assert.ok(half > 0 && half < 1, 'angkat dan turunkan pantat tanpa tombol fase baru');
  assert.equal(cornerSeatTransfer(0.6, 0.5, 1), 0, 'wheelie ditangani oleh pose berdiri/footpeg');
  assert.equal(cornerSeatTransfer(0, 0), 0, 'cut/seek membuang momentum dari frame sebelumnya');
});

test('saat rider kembali tuck di lurus, bokong tidak tenggelam 2,5 cm ke jok', () => {
  const clearance = 0.004, sink = 0.035 * 0.85;
  const oldGap = clearance - sink;
  assert.ok(oldGap < -0.024, 'sink prosedural lama bisa menembus jok');
  assert.equal(cornerSeatGap(clearance, sink, 0, 0, 0, false), oldGap,
    'tanpa aset .anm perilaku fallback tidak berubah');
  assert.ok(Math.abs(cornerSeatGap(clearance, sink, 0, 0, 0, true) + 0.005) < 1e-9,
    'ketika sudah lurus, vertex bokong hanya menekan jok 5 mm');
  assert.equal(cornerSeatGap(clearance, sink, 0.14, 0.6, 0, true), oldGap,
    'jangan menaikkan pinggul terlalu awal ketika visor masih melewati kaca saat pickup');
  assert.ok(cornerSeatGap(clearance, sink, 0.06, 0.12, 0, true) > oldGap,
    'turunkan kompresi jok secara halus sebelum selesai lurus');
  assert.ok(Math.abs(cornerSeatGap(clearance, sink, 0, 0, 0.025, true) - 0.02) < 1e-9,
    'lift transisi referensi tetap dipertahankan di atas jok');
  assert.equal(cornerSeatGap(clearance, 0.002, 0, 0, 0, true), clearance - 0.002,
    'jok tidak menaikkan rider yang sudah cukup tinggi');
});

test('bahu dan dada wheelie terbuka bertahap lalu pulih saat landing/seek replay', () => {
  const flat = wheelieStandingPose(0);
  assert.deepEqual(flat, {
    stand: 0, spineExtension: 0, shoulderOpen: 0, armExtension: 0, hipLiftCompensation: 0,
  }, 'tanpa wheelie, pose tuck/braking/normal tidak berubah');
  assert.deepEqual(wheelieStandingPose(-0.2), flat, 'stoppie tidak membuka bahu');
  assert.deepEqual(wheelieStandingPose(0.08), flat, 'tombol/gas belum mengubah bahu sebelum roda terangkat');

  let previous = flat;
  for (let pitch = 0.005; pitch <= 0.6; pitch += 0.005) {
    const next = wheelieStandingPose(pitch);
    for (const key of ['stand', 'spineExtension', 'shoulderOpen', 'armExtension', 'hipLiftCompensation']) {
      assert.ok(next[key] >= previous[key] && next[key] - previous[key] < (key === 'spineExtension' ? 0.04 : 0.03),
        `${key} naik halus pada sudut ${pitch.toFixed(3)} rad`);
    }
    assert.equal(next.shoulderOpen, next.stand, 'clavicle mengikuti roda, bukan input tombol');
    previous = next;
  }
  const full = wheelieStandingPose(0.5);
  assert.equal(full.stand, 1);
  assert.ok(full.spineExtension > 1 && full.armExtension > 0 && full.armExtension < 0.03,
    'punggung diluruskan, lengan tetap dalam proporsi rider untuk mencapai grip');
  assert.ok(full.hipLiftCompensation > 0 && full.hipLiftCompensation < 0.04,
    'pinggul hanya sedikit ditahan agar grip tetap terjangkau tanpa lepas dari footpeg');
  const half = wheelieStandingPose(0.22);
  assert.ok(half.stand > 0.45 && half.stand < 0.55);
  for (const key of ['spineExtension', 'shoulderOpen', 'armExtension', 'hipLiftCompensation'])
    assert.ok(half[key] > 0 && half[key] < full[key]);
  assert.deepEqual(wheelieStandingPose(0), flat, 'seek replay ke sampel tanpa wheelie mereset pose sepenuhnya');
  assert.deepEqual(wheelieStandingPose(0.5), full, 'seek kembali ke wheelie tidak mewarisi pose sebelumnya');
});

test('wheelie lebih tegak dekat tangki: offset pinggul tiap kelas maju dan naik dari posisi lama', () => {
  for (const [classId, oldForward, oldLift] of [
    ['motogp', 0.265, 0.33], ['moto2', 0.275, 0.34], ['moto3', 0.28, 0.355],
  ]) {
    const stance = wheelieStance(classId);
    assert.ok(stance.hipForward > oldForward + 0.03 && stance.hipForward < 0.34,
      `${classId}: pinggul maju ke atas tangki, bukan tertinggal di belakang jok`);
    assert.ok(stance.hipLift > oldLift && stance.hipLift < 0.38,
      `${classId}: berdiri di footpeg dengan lutut lebih lurus`);
    assert.ok(stance.torsoPitch > 0 && stance.torsoPitch < 0.2);
    assert.equal(wheelieStance(classId), stance, 'tidak mengalokasikan offset tiap frame');
  }
});

test('landing wheelie: pinggul/bahu dan pitch helm pulang tanpa sentakan pada 30–120 fps', () => {
  const traces = [];
  for (const fps of [30, 60, 120]) {
    const dt = 1 / fps;
    const pose = { stand: 1, standVelocity: 0, headPitch: 0.86, headPitchVelocity: 0 };
    const trace = [];
    for (let frame = 1; frame <= fps * 1.5; frame++) {
      const t = frame * dt;
      // Skenario terburuk: sudut roda tiba-tiba nol. Tujuan kepala ikut turun
      // dari posisi wheelie (0,86 rad) ke posisi tanpa wheelie (0,41 rad).
      const beforeStand = pose.stand;
      const beforeHead = pose.headPitch;
      const stand = stepWheelieRecovery(pose, 0, dt);
      const head = stepWheelieHead(pose, 0.41 + 0.45 * stand, dt);
      assert.ok(stand <= beforeStand && head <= beforeHead + 0.0001,
        `fps=${fps}: bahu/helm tidak memantul ke atas setelah mendarat`);
      assert.ok(beforeStand - stand < 3.5 * dt && beforeHead - head < 1.1 * dt,
        `fps=${fps} t=${t.toFixed(2)}: tidak ada gerak mendadak`);
      trace.push({ t, stand, head });
    }
    assert.ok(pose.stand < 0.005 && pose.headPitch < 0.42,
      `fps=${fps}: rider/helm kembali menempel pose normal dalam 1,5 detik`);
    traces.push(trace);
  }
  const at = (trace, time) => trace[Math.round(time / trace[0].t) - 1];
  for (const t of [0.2, 0.4, 0.7, 1]) {
    const [a, b, c] = traces.map((trace) => at(trace, t));
    assert.ok(Math.abs(a.stand - b.stand) < 1e-6 && Math.abs(b.stand - c.stand) < 1e-6,
      'filter analitik tidak bergantung frame rate');
    assert.ok(Math.abs(a.head - b.head) < 0.02 && Math.abs(b.head - c.head) < 0.02,
      'pitch helm tetap serupa walau kepala bergantung pada pose badan frame sebelumnya');
  }
});

test('kontak visor melepas koreksi leher bertahap meski titik tabrakan berganti', () => {
  assert.equal(helmetContactRelease(0.7, 0.2, 0), 0.2, 'seek langsung memakai koreksi baru');
  assert.ok(Math.abs(helmetContactRelease(0.7, 0.2, 1 / 60) - 0.66) < 1e-9,
    'selisih 0,5 rad tidak boleh membuat helm snap dalam satu frame');
  assert.equal(helmetContactRelease(0.4, 0.6, 1 / 60), 0.6,
    'jika butuh mengangkat helm untuk menghindari kaca, keselamatan tetap prioritas');
  let previous = 0.7;
  for (let n = 0; n < 100; n++) {
    const next = helmetContactRelease(previous, 0, 1 / 120);
    assert.ok(previous - next <= 2.4 / 120 + 1e-9);
    previous = next;
  }
  assert.equal(previous, 0, 'leher pulih sepenuhnya setelah landing');
});

test('seek/restart wheelie menyetel helm dan punggung langsung ke sampel tanpa momentum lama', () => {
  const pose = { stand: 0.8, standVelocity: -2, headPitch: 0.8, headPitchVelocity: -3 };
  assert.equal(stepWheelieRecovery(pose, 0, 0, true), 0);
  assert.equal(stepWheelieHead(pose, 0.41, 0, true), 0.41);
  assert.equal(pose.standVelocity, 0);
  assert.equal(pose.headPitchVelocity, 0);
  assert.equal(stepWheelieRecovery(pose, 0.55, 0, true), 1);
  assert.equal(stepWheelieHead(pose, 0.86, 0, true), 0.86);
  stepWheelieRecovery(pose, 0, 1 / 60);
  stepWheelieHead(pose, 0.41 + pose.stand * 0.45, 1 / 60);
  assert.ok(pose.stand > 0.98 && pose.headPitch > 0.84,
    'frame landing pertama bergerak sedikit, tidak snap dari pose berdiri');
  stepWheelieRecovery(pose, 0, 0, true);
  stepWheelieHead(pose, 0.41, 0, true);
  assert.deepEqual([pose.stand, pose.standVelocity, pose.headPitch, pose.headPitchVelocity],
    [0, 0, 0.41, 0], 'seek ulang tidak menyimpan sisa animasi landing');
});

test('koreksi stang wheelie yang lebih lebar menambah jangkauan lengan tanpa melepas grip', () => {
  const straight = wheelieStandingPose(0.8, 0.02, 1);
  const mid = wheelieStandingPose(0.8, 0.02, 1, 0.09);
  const turned = wheelieStandingPose(0.8, 0.02, 1, -0.15);
  assert.ok(straight.armExtension < mid.armExtension && mid.armExtension < turned.armExtension);
  assert.ok(turned.armExtension - straight.armExtension <= 0.0111,
    'tambahan per ruas lengan dibatasi ~1 cm pada stang yang sangat belok');
  assert.equal(turned.armExtension, wheelieStandingPose(0.8, 0.02, 1, 0.15).armExtension,
    'koreksi kedua arah simetris');
  assert.equal(wheelieStandingPose(0, 0.02, 0, 0.15).armExtension, 0,
    'kemudi normal di tanah tidak mengubah panjang lengan');
  assert.ok(wheelieStandingPose(0.2, 0.02, 0.4, 0.15).armExtension < turned.armExtension,
    'perpanjangan menghilang bertahap saat mendarat');
  let previous = wheelieStandingPose(0.8, 0.02, 1, 0).armExtension;
  for (let steer = 0.001; steer <= 0.17; steer += 0.001) {
    const next = wheelieStandingPose(0.8, 0.02, 1, steer).armExtension;
    assert.ok(next - previous < 0.0002, 'tidak ada sentakan panjang lengan pada setiap sudut setang');
    previous = next;
  }
});

test('reach clip-on kelima motor menjaga tangan di stang tanpa menurunkan motor bergenggam dekat', () => {
  // Socket asli Ducati/Yamaha/Honda/Aprilia/KTM dari ruang chassis pada pose wheelie.
  const sockets = [
    { bike: 'ducati', seat: [0.963, -0.2549], grip: [0.8882, 0.4661], minimum: 0, maximum: 0.001 },
    { bike: 'yamaha', seat: [0.9707, -0.2573], grip: [0.8425, 0.4763], minimum: 0.05, maximum: 0.065 },
    { bike: 'honda', seat: [0.9537, -0.2698], grip: [0.8854, 0.5162], minimum: 0, maximum: 0.001 },
    { bike: 'aprilia', seat: [0.9582, -0.2595], grip: [0.8382, 0.4219], minimum: 0.01, maximum: 0.03 },
    { bike: 'ktm', seat: [0.9687, -0.269], grip: [0.8623, 0.4322], minimum: 0.01, maximum: 0.03 },
  ];
  for (const { bike, seat, grip, minimum, maximum } of sockets) {
    const reach = wheelieGripReach({ y: seat[0], z: seat[1] },
      { y: grip[0], z: grip[1] }, { y: grip[0], z: grip[1] });
    assert.ok(reach >= minimum && reach <= maximum, `${bike}: hip counter-offset ${reach}`);
    assert.equal(wheelieStandingPose(0, reach).hipLiftCompensation, 0,
      `${bike}: pose normal tidak terkena koreksi grip`);
    const half = wheelieStandingPose(0.22, reach);
    const full = wheelieStandingPose(0.55, reach);
    assert.ok(half.hipLiftCompensation > 0 && half.hipLiftCompensation < full.hipLiftCompensation,
      `${bike}: kompensasi mengikuti tinggi roda, bukan meloncat`);
    assert.ok(full.armExtension >= 0.025 && full.armExtension <= 0.034,
      `${bike}: tambahan jangkauan lengan terbatas agar tangan tetap di grip`);
    if (reach > 0.01) assert.ok(full.armExtension > wheelieStandingPose(0.55).armExtension,
      `${bike}: clip-on lebih jauh memerlukan jangkauan lengan sedikit lebih panjang`);
    assert.equal(full.shoulderOpen, 1, `${bike}: dada dan kedua clavicle tetap terbuka`);
  }
  assert.equal(wheelieGripReach(null, null, null), 0, 'fallback motor prosedural tidak memerlukan offset socket');
  assert.equal(wheelieGripReach({ y: 2, z: -1 }, { y: 0, z: 4 }, { y: 0, z: 4 }), 0.065,
    'koreksi tetap dibatasi bila socket motor rusak atau jauh');
});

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

test('exit corner: badan tetap menggantung ketika gas dibuka dan motor mulai tegak, simetris kiri/kanan', () => {
  const run = (sign, gasOnExit, dt = 1 / 60) => {
    const pose = { hang: 0, hangVelocity: 0, hangLean: 0, exitHang: 0 };
    const trace = [];
    for (let t = dt; t < 2.5; t += dt) {
      const lean = sign * (t < 0.5 ? 0.8 * t / 0.5 : t < 0.9 ? 0.8 : t < 1.3 ? 0.8 * (1.3 - t) / 0.4 : 0);
      const throttle = t >= 0.9 ? gasOnExit : 0.1;
      stepCornerHang(pose, lean, throttle, 0, dt);
      trace.push({ t, lean, hang: pose.hang, exit: pose.exitHang });
    }
    return trace;
  };
  const gas = run(1, 0.9);
  const coast = run(1, 0);
  const left = run(-1, 0.9);
  const at = (frames, time) => frames.find((frame) => frame.t >= time);
  assert.ok(at(gas, 1.2).hang > at(coast, 1.2).hang + 0.13, 'gas menahan pinggul jauh lebih keluar pada exit');
  assert.ok(Math.max(...gas.slice(1).map((frame, i) => Math.abs(frame.exit - gas[i].exit))) < 0.1,
    'tambahan geser pinggul/roll saat gas dibuka masuk bertahap, bukan meloncat pada frame pertama exit');
  assert.ok(at(gas, 1.32).hang > 0.38, 'badan masih menggantung setelah motor kembali tegak');
  assert.ok(Math.abs(at(gas, 2.3).hang) < 0.08, 'akhirnya kembali ke posisi lurus, tidak terkunci di luar jok');
  gas.forEach(({ hang, exit }, i) => {
    assert.ok(Math.abs(hang + left[i].hang) < 1e-9 && Math.abs(exit + left[i].exit) < 1e-9);
  });
  const halfRate = run(1, 0.9, 1 / 30);
  assert.ok(Math.abs(at(gas, 1.3).hang - at(halfRate, 1.3).hang) < 0.08,
    'gerak tetap stabil saat frame rate turun pada ponsel');
});

test('chicane: transfer badan antar sisi lewat tengah tanpa patahan, bukan terpaku di sisi exit lama', () => {
  const pose = { hang: 0, hangVelocity: 0, hangLean: 0, exitHang: 0 };
  const trace = [];
  const dt = 1 / 60;
  for (let t = 0; t <= 2.4; t += dt) {
    const lean = t < 0.6 ? 0.78 : t < 1 ? 0.78 * (1 - (t - 0.6) / 0.4)
      : t < 1.5 ? -0.78 * ((t - 1) / 0.5) : -0.78;
    stepCornerHang(pose, lean, t < 0.6 ? 0.2 : 0.85, 0, dt);
    trace.push({ t, hang: pose.hang, lean, exit: pose.exitHang });
  }
  const deltas = trace.slice(1).map((sample, i) => Math.abs(sample.hang - trace[i].hang));
  assert.ok(Math.max(...deltas) < 0.056, 'maksimum geser pinggul 3/s, tidak meloncat dalam satu frame');
  assert.ok(Math.max(...trace.slice(1).map((sample, i) => Math.abs(sample.exit - trace[i].exit))) < 0.1,
    'bonus posisi exit pun memudar halus saat sisi chicane berbalik');
  assert.ok(trace.find((frame) => frame.t >= 1).hang > 0.12, 'rider tetap menggantung sejenak di ujung tikungan pertama');
  assert.ok(trace.find((frame) => frame.t >= 1.45).hang < -0.22, 'berganti sisi sebelum apex berikutnya');
  assert.ok(trace.at(-1).hang < -0.75, 'akhirnya mengikuti tikungan kedua');
  assert.equal(trace.filter((sample, i) => i && sample.hang * trace[i - 1].hang < 0).length, 1,
    'hanya satu perpindahan melalui pusat tanpa bolak-balik');
});

test('exit dimulai bertahap di lean dangkal; bonus lama menghilang tanpa sentakan saat chicane membalik', () => {
  const shallow = { hang: 0.24, hangVelocity: 0, hangLean: 0.24, exitHang: 0 };
  stepCornerHang(shallow, 0.22 * 1.05, 0.9, 0, 1 / 60);
  assert.ok(shallow.exitHang > 0.02 && shallow.exitHang < 0.07,
    'bonus tumbuh sebelum ambang 0,25 lama, bukan menyala mendadak saat lean melintasinya');

  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    const pose = { hang: 0.7, hangVelocity: 0, hangLean: 0.7, exitHang: 0.35 };
    const trace = [];
    for (let i = 0; i <= Math.round(0.9 / dt); i++) {
      const t = i * dt;
      stepCornerHang(pose, 0.7 - 1.4 * t, 0.85, 0, dt);
      trace.push({ hang: pose.hang, exit: pose.exitHang, t });
    }
    let maxExitJerk = 0;
    let crossings = 0;
    for (let i = 2; i < trace.length; i++) {
      const before = trace[i - 2], last = trace[i - 1], now = trace[i];
      if (now.t >= 0.45 && now.t <= 0.63)
        maxExitJerk = Math.max(maxExitJerk, Math.abs(now.exit - 2 * last.exit + before.exit));
      if (last.hang * now.hang < 0) crossings++;
      assert.ok(Math.abs(now.hang - last.hang) < 3 * dt + 0.001);
    }
    assert.ok(maxExitJerk < 0.008, `dt=${dt}: tidak ada patahan laju bonus exit pada pergantian sisi`);
    assert.equal(crossings, 1);
    assert.ok(pose.hang < -0.35 && pose.exitHang < 0.04, 'badan telah pindah sisi tanpa terpaku pada tikungan lama');
  }
});

test('chicane leg wave: kaki pertama menapak lagi sebelum lutut/boot di sisi baru membuka', () => {
  const pose = { legWave: 0, legSide: 0 };
  for (let i = 0; i < 70; i++) stepLegWavePose(pose, 1, 1, 1 / 60);
  assert.ok(pose.legWave > 0.98 && pose.legSide === 1);
  let switched = false;
  for (let i = 0; i < 80; i++) {
    const before = pose.legWave;
    stepLegWavePose(pose, 1, -1, 1 / 60);
    assert.ok(Math.abs(pose.legWave - before) < 0.2, 'tidak ada lompatan fase kaki');
    if (pose.legSide !== 1) {
      assert.equal(pose.legSide, -1);
      assert.ok(legWavePhases(pose.legWave).open < 0.02, 'sisi baru dimulai saat lutut lama sudah tertutup');
      switched = true;
      break;
    }
  }
  assert.ok(switched, 'akhirnya berpindah ke kaki lain');
  for (let i = 0; i < 60; i++) stepLegWavePose(pose, 1, -1, 1 / 60);
  assert.ok(pose.legWave > 0.98);
});

test('seek replay menyamakan pose ke sampel tanpa mewarisi momentum tikungan/kaki sebelumnya', () => {
  const pose = { hang: 0.8, hangVelocity: 2, hangLean: 0.8, exitHang: 0.42, legWave: 0.9, legSide: 1 };
  stepCornerHang(pose, -0.63, 0.8, 0, 0, true);
  stepLegWavePose(pose, 0.4, -1, 0, true);
  assert.ok(Math.abs(pose.hang - (-0.63 / 1.05)) < 1e-9);
  assert.equal(pose.hangVelocity, 0);
  assert.equal(pose.exitHang, 0);
  assert.equal(pose.legSide, -1);
  assert.equal(pose.legWave, 0.4);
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
