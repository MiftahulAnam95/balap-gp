import { brakeDecel } from './physics.js';
import { HALF_WIDTH, SURFACE } from './track.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Garis dasar yang sama dengan AI, tetapi selalu di atas pita aspal utama. */
export function lineOffset(track, i) {
  return clamp(track.line[i % track.N], -HALF_WIDTH + 0.6, HALF_WIDTH - 0.6);
}

/**
 * Titik rem visual, BUKAN input/assist handling. Hitung sekali indeks apex
 * berikutnya per sampel; evaluasi hanya ruas beberapa ratus meter di depan
 * motor pada ~8 Hz. Tidak memakai posisi UI maupun spawn/pit AI.
 */
export function makeBrakePlanner(track) {
  const { N, ds, corners, lineSpeed } = track;
  const apexes = corners.map((c) => c.apex).sort((a, b) => a - b);
  const next = new Uint32Array(N);
  let n = 0;
  for (let i = 0; i < N; i++) {
    while (n < apexes.length && apexes[n] < i) n++;
    next[i] = n % Math.max(1, apexes.length);
  }
  return (i, speed, condition = 'day') => {
    if (!apexes.length || !Number.isFinite(speed) || speed < 8) return false;
    const idx = ((i % N) + N) % N;
    if (track.surfaceAt(idx, lineOffset(track, idx)) !== SURFACE.TRACK) return false;
    const wet = condition === 'wet';
    // Profil track.lineSpeed sudah memakai kelengkungan garis balap. Aspal basah
    // menurunkan kecepatan apex serta kemampuan rem, sehingga zona mulai lebih
    // awal untuk kecepatan masuk yang sama. Reaksi kecil mencegah zona terlambat.
    const decel = brakeDecel(speed, 0.82, 0.22) * (wet ? 0.59 : 0.83);
    const reaction = clamp(speed * 0.12, 3, 12);
    for (let k = 0; k < Math.min(2, apexes.length); k++) {
      const apex = apexes[(next[idx] + k) % apexes.length];
      const distance = ((apex - idx + N) % N) * ds;
      const target = lineSpeed[apex] * (wet ? 0.8 : 1);
      if (speed <= target + 3 || distance > 510) continue;
      const brakingDistance = (speed * speed - target * target) / (2 * decel);
      if (distance <= brakingDistance + reaction) return true;
    }
    return false;
  };
}
