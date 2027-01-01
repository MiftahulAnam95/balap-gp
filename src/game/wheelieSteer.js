/**
 * Koreksi kemudi visual saat roda depan terangkat. Putaran roda belakang yang
 * sudah direkam dipakai sebagai fase, bukan jam render: seek, cut kamera, LOD AI,
 * dan perpindahan live/replay selalu menghasilkan pose yang sama tanpa state baru.
 * Satu ayunan memerlukan kira-kira 55 m perjalanan, dengan amplitudo < 4 derajat.
 */
export function wheelieSteerCorrection(pitch = 0, wheelR = 0, lean = 0) {
  // Akselerasi biasa hanya mengangkat depan sampai 0,1 rad; jangan mengusik
  // kemudi di tanah. Smoothstep juga menghilangkan hentakan saat naik/mendarat.
  const t = Math.max(0, Math.min(1, (pitch - 0.1) / 0.28));
  if (t === 0) return 0;
  const lift = t * t * (3 - 2 * t);
  const phase = wheelR * 0.036;
  // Dua gelombang lambat membuat koreksi kiri-kanan tidak seperti pendulum
  // mekanis; saat miring sedikit, setang melawan rebah untuk menjaga seimbang.
  const weave = 0.042 * Math.sin(phase + 0.35) + 0.013 * Math.sin(phase * 0.51 - 1.1);
  const counterLean = Math.max(-0.014, Math.min(0.014, -lean * 0.1));
  return lift * (weave + counterLean);
}
