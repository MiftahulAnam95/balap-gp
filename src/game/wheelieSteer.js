/**
 * Koreksi kemudi visual saat roda depan terangkat. Putaran roda belakang yang
 * sudah direkam dipakai sebagai fase, bukan jam render: seek, cut kamera, LOD AI,
 * dan perpindahan live/replay selalu menghasilkan pose yang sama tanpa state baru.
 * Satu ayunan memerlukan kira-kira 55 m perjalanan. Di puncak wheelie,
 * stang/garpu/ban depan dapat berbelok hingga ~9° (termasuk koreksi rebah),
 * tetapi heading dan input fisika tidak ikut berayun.
 */
export function wheelieSteerCorrection(pitch = 0, wheelR = 0, lean = 0) {
  // Akselerasi biasa hanya mengangkat depan sampai 0,1 rad; jangan mengusik
  // kemudi di tanah. Smoothstep juga menghilangkan hentakan saat naik/mendarat.
  const t = Math.max(0, Math.min(1, (pitch - 0.1) / 0.28));
  if (t === 0) return 0;
  const lift = t * t * (3 - 2 * t);
  const phase = wheelR * 0.036;
  // Dua gelombang lambat memperjelas ayunan kiri-kanan, bukan kedutan ban
  // berfrekuensi tinggi. Ketika motor mulai condong, setang melawan rebah;
  // batas total < 0,17 rad (~9,6°) tetap aman untuk jangkauan kedua tangan.
  const weave = 0.115 * Math.sin(phase + 0.35) + 0.027 * Math.sin(phase * 0.51 - 1.1);
  const counterLean = Math.max(-0.025, Math.min(0.025, -lean * 0.16));
  return lift * (weave + counterLean);
}
