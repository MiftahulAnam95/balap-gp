/**
 * Redam hanya tampilan kemudi (setang, roda depan, tangan, dan arah kepala).
 * Tombol keyboard/sentuh yang diketuk cepat menghasilkan input fisika berbentuk
 * gigi gergaji; yaw dan lintasan tetap memakai fisika asli, sedangkan pose
 * visual menjembatani jeda antar ketukan tanpa membuat setang berkedut.
 *
 * Saat kemudi ditahan jauh, laju pengejaran naik agar tikungan penuh tetap
 * terlihat responsif. `snap` dipakai saat seek/cut replay agar pose tidak
 * mewarisi momentum dari waktu lain.
 */
export function stepVisualSteer(current, target, dt, snap = false) {
  if (snap || !Number.isFinite(current)) return target;
  if (dt <= 0) return current;
  const magnitude = Math.max(Math.abs(current), Math.abs(target));
  const t = Math.max(0, Math.min(1, (magnitude - 0.25) / 0.5));
  const rate = 13 + 13 * t * t * (3 - 2 * t);
  return target + (current - target) * Math.exp(-rate * dt);
}

/**
 * Sudut kemudi bukan satu-satunya yang terlihat: ketukan pendek juga mengayun
 * seluruh motor, tubuh pembalap, dan chase cam lewat lean fisika. Redam pose
 * rebah pemain pada amplitudo kecil; sudut fisika (termasuk yaw/posisi) tetap
 * utuh. Saat roll fisika sedang cepat, kejar state itu lebih erat agar model dan
 * kamera tidak tertinggal jauh dari lean yang sungguh-sungguh membelokkan motor.
 * Motor, rider, dan kamera memakai nilai yang SAMA. Tidak diterapkan pada AI.
 */
export function stepVisualLean(current, target, dt, snap = false) {
  if (snap || !Number.isFinite(current)) return target;
  if (dt <= 0) return current;
  const magnitude = Math.max(Math.abs(current), Math.abs(target));
  const t = Math.max(0, Math.min(1, (magnitude - 0.09) / 0.24));
  // Selisih yang membesar berarti roll fisika masih bergerak cepat. Selama
  // pergantian sisi di sekitar tegak, amplitudo kecil saja tidak cukup sebagai
  // indikator: pengejaran adaptif mencegah pose 3D tertinggal 10° dari yaw.
  const gap = Math.max(0, Math.min(1, (Math.abs(target - current) - 0.04) / 0.12));
  const rate = 6 + 16 * t * t * (3 - 2 * t) + 40 * gap * gap * (3 - 2 * gap);
  return target + (current - target) * Math.exp(-rate * dt);
}
