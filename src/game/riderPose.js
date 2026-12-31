/**
 * Helper pose pembalap yang murni numerik (tanpa Three.js/DOM), supaya urutan animasi
 * dan kontak jok bisa diuji tanpa WebGL. Dipakai BikeModel.update() tiap frame.
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Putaran grip gas (rad). Throttle fisika sudah dihaluskan, termasuk saat rev di grid. */
export function throttleTwist(throttle = 0) {
  return clamp(throttle, 0, 1) * 0.48;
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

/** Perbedaan pose Honda Moto3; MotoGP tetap memakai sudut aslinya. */
export function classPoseOffset(classId, tuck, brake) {
  if (classId !== 'moto3') return { torsoPitch: 0, headPitch: 0 };
  return {
    torsoPitch: 0.12 * tuck,
    // Helm menunduk sejak di grid, lebih dalam saat tucked-in; kembali
    // menghadap ke depan saat pengereman agar rider tidak menatap tangki.
    headPitch: (0.18 + 0.12 * tuck) * (1 - brake),
  };
}

/**
 * Moto3: beri dada sedikit ruang dari tangki ketika mulai hang-off. Koreksi badan
 * dari pinggul berlangsung sebelum helm menyentuh kaca depan, sehingga leher
 * tidak perlu mendadak mengangkat helm. Ramp simetris saat masuk/keluar tikungan;
 * posisi tegak dan MotoGP tetap memakai celah kontak semula.
 */
export function chestContactMargin(classId, hang, margin) {
  return margin + (classId === 'moto3' ? 0.03 * smooth(Math.abs(hang), 0.02, 0.35) : 0);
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
