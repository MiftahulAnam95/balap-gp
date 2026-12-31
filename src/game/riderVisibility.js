/**
 * Rider glTF tetap utuh di chase/replay; di kamera helm disembunyikan agar kepala
 * tidak menutupi lensa. Lengan prosedural mengikuti socket grip motor aset sehingga
 * pergelangan dan sarung tangan masih bisa dirender tanpa helm/torso di depannya.
 */
export function applyRiderVisibility(bike, firstPerson) {
  const assetMode = Boolean(bike.assetRider);
  // Panggung menu menyembunyikan rider prosedural. Wajib dibuka kembali saat
  // endPresent() mengembalikan motor ke trek (meskipun aset sudah dimuat).
  bike.rider.visible = !bike.presenting;
  if (assetMode) bike.assetRider.root.visible = !firstPerson;
  bike.head.visible = !assetMode && !firstPerson;
  bike.torso.visible = !assetMode && !firstPerson;
  // Pangkal upper-arm tepat di dekat lensa: cap mesh-nya menutupi tepi layar.
  // Hanya forearm + sarung tangan yang masuk bingkai dari sudut pandang kepala.
  for (const m of bike.upper) m.visible = !assetMode && !firstPerson;
  for (const m of [...bike.fore, ...bike.hands]) m.visible = firstPerson || !assetMode;
  for (const m of [...bike.thigh, ...bike.shin, ...bike.knee, ...bike.boots]) m.visible = !assetMode && !firstPerson;
  bike.screen.visible = !bike.motorAsset;
}
