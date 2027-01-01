/**
 * Koreksi clip-on saat ban depan terangkat. Input sudah dihaluskan oleh fisika;
 * sudut mengikuti lean, kemudi dan yaw yang TERUKUR, bukan gelombang dari
 * putaran ban. Maka lurus yang seimbang tidak berayun sendiri, sementara
 * penyimpangan nyata langsung menggerakkan stang, garpu, roda dan grip yang
 * sama pada live maupun replay (semua sinyal tersimpan dalam sampel).
 */
const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));

export function wheelieSteerCorrection(pitch = 0, lean = 0, steer = 0, yawRate = 0) {
  const t = Math.max(0, Math.min(1, (pitch - 0.1) / 0.28));
  if (t === 0) return 0;
  const lift = t * t * (3 - 2 * t);
  // Counter-steer kecil saat motor condong / yaw tidak sejajar. Batas 0,14 rad
  // menjaga stang sekaligus tangan IK dalam jangkauan dan hilang halus di landing.
  const correction = -0.2 * clamp(lean, 0.6) - 0.28 * clamp(yawRate, 0.8)
    - 0.075 * clamp(steer, 1);
  return lift * clamp(correction, 0.14);
}
