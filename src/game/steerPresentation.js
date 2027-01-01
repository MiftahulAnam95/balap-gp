/**
 * Redam hanya tampilan kemudi (setang, roda depan, tangan, dan arah kepala).
 * Tombol keyboard/sentuh yang diketuk cepat menghasilkan input fisika berbentuk
 * gigi gergaji; sudut motor dan yaw tetap memakai fisika asli, sedangkan pose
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
