/**
 * Helper pose pembalap yang murni numerik (tanpa Three.js/DOM), supaya urutan animasi
 * dan kontak jok bisa diuji tanpa WebGL. Dipakai BikeModel.update() tiap frame.
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Jarak vertikal pusat pinggul ke titik terendah panggul, mengecil saat badan menunduk. */
export function seatButtDrop(torsoPitch) {
  return 0.14 - 0.075 * (torsoPitch - 1.08);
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
    open: smooth(eased, 0, 0.5),
    dangle: smooth(eased, 0.48, 1),
  };
}
