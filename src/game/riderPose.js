/**
 * Helper pose pembalap yang murni numerik (tanpa Three.js/DOM), supaya urutan animasi
 * dan kontak jok bisa diuji tanpa WebGL. Dipakai BikeModel.update() tiap frame.
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Badan pembalap tetap di sisi dalam saat membuka gas di exit, meski motor sudah
 * mulai ditegakkan. Pada chicane, kecepatan geser pinggul dibatasi dan diloloskan
 * lewat filter dua tingkat: tidak ada loncatan ketika target berganti sisi.
 * Mutasi state numerik ini tidak mengalokasikan objek baru pada setiap frame/AI.
 */
export function stepCornerHang(pose, lean, throttle, brake, dt, snap = false) {
  const leanN = clamp(lean / 1.05, -1, 1);
  if (snap) {
    pose.hang = leanN;
    pose.hangVelocity = 0;
    pose.hangLean = leanN;
    pose.exitHang = 0;
    return;
  }
  if (dt <= 0) return;

  const previous = pose.hangLean ?? leanN;
  const drive = smooth(throttle, 0.22, 0.7) * (1 - smooth(brake, 0.05, 0.3));
  // Hanya saat motor sedang *keluar* tikungan sambil akselerasi, bukan saat
  // pengereman/masuk tikungan. Simpan sedikit hang-off selama trek melurus.
  let exitTarget = 0;
  if (previous * leanN > 0 && Math.abs(leanN) < Math.abs(previous) && drive > 0) {
    const unwindRate = (Math.abs(previous) - Math.abs(leanN)) / dt;
    // Bonus muncul bertahap setelah rider cukup masuk tikungan, tidak mulai
    // mendadak ketika lean melintasi ambang tetap (terutama pada 30/120 Hz).
    exitTarget = Math.sign(leanN) * 0.42 * smooth(Math.abs(previous), 0.1, 0.35)
      * smooth(unwindRate, 0.15, 1.2) * drive;
  }
  // Bonus hang-off lepas perlahan ketika lintasan melurus, tetapi memudar lebih
  // cepat secara kontinu saat chicane mulai menuju sisi sebaliknya. Tidak ada
  // sakelar laju yang mematahkan kecepatan pinggul tepat di titik pindah sisi.
  const oldExit = pose.exitHang ?? 0;
  const rising = smooth(Math.abs(exitTarget) - Math.abs(oldExit), 0, 0.08);
  const opposite = smooth(-oldExit * leanN, 0, 0.075);
  const exitRate = 2.8 + 9.2 * rising + 11.2 * opposite;
  pose.exitHang = exitTarget + (oldExit - exitTarget) * Math.exp(-exitRate * dt);
  const target = clamp(leanN * (1 + 0.1 * drive) + pose.exitHang, -1, 1);
  // Cascaded damping dengan batas kecepatan: peralihan kiri-kanan tidak
  // memindahkan pinggul puluhan sentimeter dalam satu frame, termasuk pada 2x.
  let remaining = dt;
  while (remaining > 0) {
    const step = Math.min(remaining, 1 / 30);
    const desiredVelocity = clamp((target - pose.hang) * 8, -3, 3);
    pose.hangVelocity = desiredVelocity + ((pose.hangVelocity ?? 0) - desiredVelocity) * Math.exp(-14 * step);
    pose.hang = clamp(pose.hang + pose.hangVelocity * step, -1, 1);
    remaining -= step;
  }
  pose.hangLean = leanN;
}

/** Kaki lama kembali ke pijakan sebelum kaki sisi baru dilepas pada chicane. */
export function stepLegWavePose(pose, target, side, dt, snap = false) {
  const wave = clamp(target || 0, 0, 1);
  const nextSide = Math.sign(side || 0);
  if (snap || dt <= 0) {
    pose.legWave = wave;
    if (nextSide) pose.legSide = nextSide;
    return;
  }
  const changingSide = Boolean(nextSide && pose.legSide && nextSide !== pose.legSide);
  const goal = changingSide ? 0 : wave;
  pose.legWave = goal + (pose.legWave - goal) * Math.exp(-(changingSide ? 12 : 5) * dt);
  if (nextSide && (!pose.legSide || (changingSide && pose.legWave < 0.06))) {
    // Di bawah 0,06 fase buka lutut/angkat boot nyaris nol (smoothstep dua kali).
    if (changingSide) pose.legWave = 0;
    pose.legSide = nextSide;
  }
}

/** Putaran grip gas (rad). Throttle fisika sudah dihaluskan, termasuk saat rev di grid. */
export function throttleTwist(throttle = 0) {
  return clamp(throttle, 0, 1) * 0.48;
}

/** Rider baru bangun dari jok saat roda depan benar-benar terangkat, bukan saat gas biasa. */
export function standingWheelieAmount(pitch = 0) {
  return smooth(pitch, 0.08, 0.36);
}

/**
 * Filter pegas kritis untuk pulang dari wheelie. Sudut motor sudah halus, tetapi
 * perpindahan posisi pinggul/bahu/helm dalam ~0,2 dtk setelah roda menyentuh
 * tanah terasa mendadak. Kecepatan pose ikut disimpan agar tidak patah di titik
 * balik; rumus analitik stabil pada 30/60/120 fps. Seek replay menyetel pose
 * persis ke sudut sampel dan menghapus momentum dari detik sebelumnya.
 */
export function stepWheelieRecovery(pose, pitch, dt, snap = false) {
  const target = standingWheelieAmount(pitch);
  if (snap || pose.stand === undefined) {
    pose.stand = target;
    pose.standVelocity = 0;
  } else if (dt > 0) {
    const rate = target > pose.stand ? 12 : 9;
    const delta = pose.stand - target;
    const v = pose.standVelocity ?? 0;
    const impulse = v + rate * delta;
    const decay = Math.exp(-rate * dt);
    pose.stand = clamp(target + (delta + impulse * dt) * decay, 0, 1);
    pose.standVelocity = (v - impulse * rate * dt) * decay;
    if (Math.abs(pose.stand - target) < 0.0001 && Math.abs(pose.standVelocity) < 0.001) {
      pose.stand = target;
      pose.standVelocity = 0;
    }
  }
  return pose.stand;
}

/**
 * Kepala mengikuti pose badan, tetapi sedikit menahan momentum saat mendarat.
 * Rotasi saja diredam (bukan posisi head bone), agar helm tetap menempel pada
 * leher dan solver dagu/tangki dapat bekerja pada tiap frame.
 */
export function stepWheelieHead(pose, target, dt, snap = false) {
  if (snap || pose.headPitch === undefined) {
    pose.headPitch = target;
    pose.headPitchVelocity = 0;
  } else if (dt > 0) {
    const rate = pose.stand > 0.002 || Math.abs(pose.standVelocity ?? 0) > 0.01 ? 12 : 18;
    const delta = pose.headPitch - target;
    const v = pose.headPitchVelocity ?? 0;
    const impulse = v + rate * delta;
    const decay = Math.exp(-rate * dt);
    pose.headPitch = target + (delta + impulse * dt) * decay;
    pose.headPitchVelocity = (v - impulse * rate * dt) * decay;
    if (Math.abs(pose.headPitch - target) < 0.0001 && Math.abs(pose.headPitchVelocity) < 0.001) {
      pose.headPitch = target;
      pose.headPitchVelocity = 0;
    }
  }
  return pose.headPitch;
}

/**
 * Kontak helm dengan tangki/kaca bisa berpindah dari visor ke dagu dalam satu
 * frame. Jangan langsung melepaskan seluruh koreksi leher ketika titik terendah
 * berganti; tambahan sudut hanya dipakai jika pemeriksaan kontak tetap aman.
 * Seek/cut (dt=0) selalu memakai solusi eksak tanpa sisa dari frame sebelumnya.
 */
export function helmetContactRelease(previous, required, dt) {
  return dt > 0 ? Math.max(required, previous - 2.4 * dt) : required;
}

// Offset panggul tiap kelas di ruang motor: berdiri di footpeg tanpa menjauh
// dari tangki pada sudut roda yang lebih tinggi. Tetap konstan selama render.
const WHEELIE_STANCE = Object.freeze({
  motogp: Object.freeze({ torsoPitch: 0.06, hipForward: 0.31, hipLift: 0.354 }),
  moto2: Object.freeze({ torsoPitch: 0.12, hipForward: 0.31, hipLift: 0.355 }),
  moto3: Object.freeze({ torsoPitch: 0.17, hipForward: 0.32, hipLift: 0.365 }),
});
export function wheelieStance(classId) {
  return WHEELIE_STANCE[classId] ?? WHEELIE_STANCE.motogp;
}

/**
 * Dada terbuka dan clavicle melebar seiring roda depan naik. Pangkal pinggul
 * sedikit ditahan agar bahu yang terangkat tetap terjangkau oleh kedua tangan;
 * lengan merentang secukupnya tanpa memindahkan target grip/footpeg.
 * Semua komponen mengikuti envelope yang sama. Saat live, stand yang difilter
 * stepWheelieRecovery boleh dipakai agar seluruh torso/pinggul/bahu turun serempak;
 * seek replay tetap memakai sudut wheelie sampel, tanpa state animasi tertinggal.
 * steerTurn hanya menambah jangkauan saat grip ikut berbelok jauh, bukan saat lurus.
 */
export function wheelieStandingPose(pitch = 0, gripReach = 0, stand = standingWheelieAmount(pitch), steerTurn = 0) {
  return {
    stand,
    spineExtension: 1.3 * stand,
    shoulderOpen: stand,
    // Clip-on rendah/jauh dan koreksi stang besar dapat membuat pergelangan
    // sisi luar kekurangan jangkauan. Tambahkan < 1,1 cm per ruas lengan hanya
    // saat grip berbelok; target tangan tetap di socket yang sama.
    armExtension: (0.025 + Math.min(0.009, clamp(gripReach, 0, 0.065) * 0.5)
      + 0.011 * smooth(Math.abs(steerTurn), 0.045, 0.15)) * stand,
    hipLiftCompensation: (0.035 + clamp(gripReach, 0, 0.065)) * stand,
  };
}

/**
 * Clip-on MotoGP tidak sama pada kelima motor. Bila grip lebih rendah/jauh dari
 * jok daripada motor acuan, tahan kenaikan pinggul secukupnya selama wheelie
 * agar lengan masih mencapai stang. Grip yang dekat/tinggi tidak dikoreksi.
 * Acuan seat-grip Ducati ~0,075 m turun, ~0,72 m maju. Semua titik dalam ruang
 * chassis; wheelieStandingPose mengalikan nilainya dengan stand sehingga tidak
 * mengubah posisi normal dan tidak menghitung sudut motor dua kali.
 */
export function wheelieGripReach(seat, leftGrip, rightGrip) {
  if (!seat || !leftGrip || !rightGrip) return 0;
  const drop = seat.y - (leftGrip.y + rightGrip.y) * 0.5;
  if (drop <= 0.075) return 0;
  const forward = (leftGrip.z + rightGrip.z) * 0.5 - seat.z;
  return clamp(drop - 0.075 + (forward - 0.72) * 0.6, 0, 0.065);
}

// Kaki kiri tetap naik lebih dulu. Kaki kanan mulai naik pada waktu yang sama
// seperti semula, lalu bertahan di udara 0,3 detik sebelum duduk di footpeg.
export const START_RIGHT_FOOT_DELAY = 0.32;
export const START_RIGHT_FOOT_TRAVEL = 0.34;
export const START_RIGHT_FOOT_HOVER = 0.3;

export function startRightFootLift(clock) {
  const mid = START_RIGHT_FOOT_DELAY + START_RIGHT_FOOT_TRAVEL / 2;
  // Dua langkah dengan turunan nol di perbatasannya: tidak ada sentakan ketika
  // boot berhenti melayang ataupun ketika lanjut ke pijakan.
  return 0.52 * smooth(clock, START_RIGHT_FOOT_DELAY, mid)
    + 0.48 * smooth(clock, mid + START_RIGHT_FOOT_HOVER, mid + START_RIGHT_FOOT_HOVER + START_RIGHT_FOOT_TRAVEL / 2);
}

/** Offset tuck terhadap geometri masing-masing motor; Ducati tidak berubah. */
export function classPoseOffset(classId, tuck, brake) {
  if (classId === 'moto2') return {
    // Jok Kalex lebih tinggi daripada Honda; helm Arai menunduk secukupnya
    // supaya dagu mendekati tangki tanpa menembus windscreen saat tuck.
    torsoPitch: 0.055 * tuck,
    headPitch: (0.1 + 0.08 * tuck) * (1 - brake),
  };
  if (classId === 'moto3') return {
    torsoPitch: 0.12 * tuck,
    headPitch: (0.18 + 0.12 * tuck) * (1 - brake),
  };
  return { torsoPitch: 0, headPitch: 0 };
}

/**
 * Beri dada ruang dari tangki saat mulai hang-off. Koreksi dari pinggul berlangsung
 * sebelum helm menyentuh kaca depan; Moto2 perlu setengah tambahan celah Moto3.
 */
export function chestContactMargin(classId, hang, margin) {
  const extra = classId === 'moto3' ? 0.03 : classId === 'moto2' ? 0.015 : 0;
  return margin + extra * smooth(Math.abs(hang), 0.02, 0.35);
}

/** Jarak vertikal pusat pinggul ke titik terendah panggul, mengecil saat badan menunduk. */
export function seatButtDrop(torsoPitch) {
  // Dibatasi: saat badan tegak (mengerem) bokong menggantung tepat di bawah
  // panggul, saat rebah penuh bokong berputar naik mengikuti lengkung punggung.
  return clamp(0.14 - 0.075 * (torsoPitch - 1.08), 0.08, 0.16);
}

/**
 * Koreksi tinggi pinggul agar bokong menempel jok (bukan mengambang / menembus).
 * Semua nilai dalam ruang lokal bodi motor, satuan meter.
 */
export function seatHipCorrection(hipY, seatY, buttDrop, clearance = 0.004) {
  return clamp(seatY + clearance + buttDrop - hipY, -0.05, 0.05);
}

/**
 * Leg wave dua fase: lutut dibuka lebih dulu saat telapak masih menapak pijakan,
 * baru kaki dilepas dan digantung. Fase menutup berjalan otomatis terbalik.
 */
export function legWavePhases(amount) {
  const wave = clamp(amount, 0, 1);
  const eased = wave * wave * (3 - 2 * wave);
  return {
    wave: eased,
    // Fase 1 selesai lebih awal: pada 45% sinyal lutut sudah terbuka penuh
    // sementara telapak masih menapak pijakan.
    open: smooth(eased, 0, 0.42),
    // Fase 2 baru mulai setelah lutut terbuka penuh (ada jeda yang terbaca),
    // seperti pembalap MotoGP yang membuka lutut sebelum melepas kaki.
    dangle: smooth(eased, 0.52, 1),
  };
}

/** Lama di rumput/gravel sebelum kaki kanan diturunkan (detik). */
export const OFF_TRACK_FOOT_DELAY = 0.8;

/**
 * Timer kaki kanan turun di luar lintasan. Hanya kaki kanan (`side = -1`) yang
 * diturunkan. Toleransi 0,2 dtk mencegah timer ter-reset saat motor sekejap
 * menyentuh tepi lintasan.
 */
export function offTrackFootStep(state, offTrack, dt) {
  let { time, grace } = state;
  if (offTrack) {
    time += dt;
    grace = 0.2;
  } else if (grace > 0) {
    grace -= dt;
  } else {
    time = 0;
  }
  return { time, grace, side: -1, down: time >= OFF_TRACK_FOOT_DELAY };
}
