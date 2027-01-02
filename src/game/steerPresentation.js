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
 * Pegas lean visual pemain: sudut dan kecepatan sudut memiliki momentum sendiri,
 * sehingga turn-in, pickup, dan chicane tidak mengejar target dengan lonjakan
 * laju seperti filter orde pertama. Fisika lean/yaw/jalur dan visual steer tetap
 * terpisah. `pose` berisi angka primitif supaya snapshot replay bisa disalin
 * tanpa berbagi state dengan balapan yang sedang dipause.
 *
 * Solusi eksak pegas teredam kritis untuk target u yang bergerak linier selama
 * satu frame: x'' + 2ωx' + ω²(x-u) = 2ω f u'. Sebagian laju target fisika (f)
 * diteruskan agar motor/rider/kamera tidak tertinggal jauh dari yaw di tengah
 * chicane; sisanya dihaluskan. Tidak ada clamp sudut/laju yang menghentak di apex.
 * @param {{visualLean?:number, visualLeanVelocity?:number, visualLeanTarget?:number}} pose
 */
export function stepVisualLean(pose, target, dt, snap = false) {
  if (snap || !Number.isFinite(pose.visualLean)) {
    pose.visualLean = pose.visualLeanTarget = target;
    pose.visualLeanVelocity = 0;
    return target;
  }
  if (dt <= 0) return pose.visualLean;

  // Sedikit lebih berbobot saat turn-in/pickup/chicane. Fisika/yaw dan setir
  // tetap responsif; hanya motor, rider, dan kamera pemain memakai pegas ini.
  const frequency = 27.5; // rad/dtk, tanpa filter kedua atau clamp sudut
  const from = Number.isFinite(pose.visualLeanTarget) ? pose.visualLeanTarget : pose.visualLean;
  const targetVelocity = (target - from) / dt;
  // Fisika membatasi roll pada 3,1 rad/dtk. Jika sampel tiba-tiba melompat
  // (mis. cut tanpa flag snap), jangan jadikan selisih itu kecepatan fiktif
  // yang mendorong pose melewati target. Saat berkendara, faktor ini tetap 0,58.
  const feedForward = 0.58 * Math.min(1, 3.1 / Math.max(3.1, Math.abs(targetVelocity)));
  const lag = 2 * (1 - feedForward) * targetVelocity / frequency;
  const offset = pose.visualLean - from + lag;
  const velocity = Number.isFinite(pose.visualLeanVelocity) ? pose.visualLeanVelocity : 0;
  const impulse = velocity - targetVelocity + frequency * offset;
  const decay = Math.exp(-frequency * dt);
  const remainder = (offset + impulse * dt) * decay;
  pose.visualLean = target - lag + remainder;
  pose.visualLeanVelocity = targetVelocity + (impulse - frequency * (offset + impulse * dt)) * decay;
  pose.visualLeanTarget = target;
  return pose.visualLean;
}
