import * as THREE from 'three';

// Ruang body (meter). Area klip-on di depan z≈0,27 adalah kokpit *di dalam*
// fairing/kaca; top-surface di situ dapat lebih tinggi dari pergelangan yang
// memang harus berada di grip. Jangan salah menganggap ruang itu tangki.
const TANK_SIDE = 0.42;
const TANK_REAR = -0.34;
const TANK_FRONT = 0.27;
const TANK_FLOOR = 0.65;
const ARM_RADIUS = 0.06; // ruang untuk ketebalan suit/elbow, bukan sekadar garis tulang
const INNER_SLEEVE = 0.04; // sisi dalam sleeve bisa menyentuh tangki sebelum pusat bone

/** Celah terendah dua ruas lengan (termasuk sisi dalam sleeve) ke tangki. */
export function armTankClearance(shoulder, elbow, wrist, toTank, tankHeight) {
  const p = new THREE.Vector3();
  let min = Infinity;
  // Tidak cukup memeriksa sendi: tepi sleeve dapat berada ~4 cm lebih dekat
  // ke sisi tangki daripada garis bahu-siku-pergelangan, khususnya Moto3.
  for (let segment = 0; segment < 2; segment++) {
    const a = segment === 0 ? shoulder : elbow;
    const b = segment === 0 ? elbow : wrist;
    for (let i = 0; i <= 12; i++) {
      p.copy(a).lerp(b, i / 12).applyMatrix4(toTank);
      if (p.z <= TANK_REAR || p.z >= TANK_FRONT || p.y < TANK_FLOOR) continue;
      for (let edge = 0; edge < 2; edge++) {
        const x = p.x - edge * Math.sign(p.x) * INNER_SLEEVE;
        if (Math.abs(x) >= TANK_SIDE) continue;
        const height = tankHeight(x, p.z);
        if (Number.isFinite(height)) min = Math.min(min, p.y - height);
      }
    }
  }
  return min;
}

/**
 * Cari arah tekuk siku IK yang aman di atas/luar tangki. Bahu,
 * pergelangan dan telapak TIDAK berpindah: grip asli tetap jadi anchor utama.
 * Surface adalah peta vertex motor yang sudah dipakai untuk dada/helm.
 * Target geometri dihitung dari pose saat ini; offset temporal di bawah
 * di-reset pada replay seek dan sesi baru.
 */
export function tankSafeArmPole(shoulder, wrist, upperLength, lowerLength, pole, side,
  frameQuaternion, toTank, tankHeight, margin = ARM_RADIUS) {
  if (!tankHeight) return pole;
  const axis = wrist.clone().sub(shoulder);
  const distance = axis.length();
  if (distance < 1e-6) return pole;
  axis.multiplyScalar(1 / distance);
  const length = THREE.MathUtils.clamp(distance, Math.abs(upperLength - lowerLength) + 1e-5,
    (upperLength + lowerLength) * 0.999);
  const along = (upperLength * upperLength - lowerLength * lowerLength + length * length) / (2 * length);
  const radius = Math.sqrt(Math.max(0, upperLength * upperLength - along * along));
  const center = shoulder.clone().addScaledVector(axis, along);
  const elbowAt = (option) => {
    const bend = option.clone().applyQuaternion(frameQuaternion);
    bend.addScaledVector(axis, -bend.dot(axis));
    if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(axis, -axis.z);
    return center.clone().addScaledVector(bend.normalize(), radius);
  };
  const gapAt = (option) => armTankClearance(shoulder, elbowAt(option), wrist, toTank, tankHeight);
  const initial = gapAt(pole);
  if (initial >= margin) return pole;

  // Elbow dituntun sedikit ke luar/atas tepi tangki. Besar koreksi dicari dari
  // geometri aktual, bukan gerakan tangan acak atau offset yang mengikuti FPS.
  // Satu jalur pole yang tetap: berpindah antar dua kandidat saat salah satunya
  // melewati ambang clearance membuat siku Moto3 meloncat pada tengah exit.
  // Bisection mencari koreksi kecil di jalur ini pada setiap frame.
  const clearPole = new THREE.Vector3(side * 0.8, 0.65, -0.1);
  const clearGap = gapAt(clearPole);
  if (clearGap <= initial) return pole;
  if (clearGap < margin) return clearPole; // paling aman bila grip membatasi jangkauan

  let lo = 0, hi = 1;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) * 0.5;
    if (gapAt(pole.clone().lerp(clearPole, mid)) >= margin) hi = mid;
    else lo = mid;
  }
  return pole.clone().lerp(clearPole, hi);
}

/**
 * Batasi kecepatan koreksi pole, bukan pergelangan/jarak ruas. Sampel raw mesh
 * dapat meloncat satu grid 1 cm saat lengan melewati bibir tangki; perubahan
 * pose 1 frame tidak boleh menghasilkan siku yang tersentak. Offset disimpan
 * dalam ruang chassis dan di-reset pada replay seek (dt=0).
 */
export function stepTankSafePole(pole, safePole, blend, dt, previousOffset) {
  if (blend === 0 && previousOffset.lengthSq() === 0) return pole;
  const target = safePole.clone().sub(pole).multiplyScalar(blend);
  if (dt <= 0) previousOffset.copy(target);
  else {
    const change = target.sub(previousOffset);
    const max = (change.dot(previousOffset) >= 0 ? 6 : 5) * dt;
    const length = change.length();
    if (length > max) change.multiplyScalar(max / length);
    previousOffset.add(change);
  }
  return pole.clone().add(previousOffset);
}
