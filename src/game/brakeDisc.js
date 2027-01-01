/**
 * Pijar piringan hanya muncul saat rem depan sedang ditekan. `discHeat` adalah
 * riwayat pengereman untuk intensitas, bukan izin untuk tetap menyala setelah
 * rem dilepas (termasuk pada rekaman lama yang masih menyimpan panas residual).
 */
export function brakeDiscGlow(brake = 0, discHeat = 0) {
  const pressure = Math.max(0, Math.min(1, brake || 0));
  const heat = Math.max(0, Math.min(1, discHeat || 0));
  const t = Math.max(0, Math.min(1, (pressure - 0.02) / 0.13));
  return 2.6 * heat * heat * (t * t * (3 - 2 * t));
}

/** Material aset tiap motor mandiri; fallback prosedural ikut disetel saat aset tersedia. */
export function applyBrakeDiscGlow(procedural, asset, brake, heat) {
  const glow = brakeDiscGlow(brake, heat);
  procedural.emissiveIntensity = glow;
  if (asset?.brakeMaterial) asset.brakeMaterial.emissiveIntensity = glow;
}
