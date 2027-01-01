// Kabuto dan Alpinestars tampak lebih kecil dari rata-rata helm MotoGP lain
// ketika dipasang pada tulang helm yang sama. Skala ringan ini menyamakan
// proporsi bawaan tanpa mengubah posisi tulang, suit, atau aset model bersama.
export const HELMET_SCALE = Object.freeze({ kabuto: 1.07, alpinestars: 1.025 });

/** Helm dan visor harus selalu membesar bersama agar kaca tetap pas di bukaan. */
export function fitHelmetPair(helmetScene, visorScene, brand) {
  const scale = HELMET_SCALE[brand] ?? 1;
  if (scale !== 1) {
    helmetScene.scale.multiplyScalar(scale);
    visorScene.scale.multiplyScalar(scale);
  }
  return scale;
}
