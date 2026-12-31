/**
 * Kamera helm hanya menggambar lengan bawah/sarung tangan dari SkinnedMesh suit
 * asli. Sisa suit/helm/visor/boots tidak digambar supaya lensa tidak tertutup;
 * skeleton dan pose tetap utuh. Jika glTF tidak tersedia/tidak punya geometri
 * lengan, forearm + sarung tangan prosedural menjadi fallback.
 */
export function applyRiderVisibility(bike, firstPerson) {
  const asset = bike.assetRider;
  const assetMode = Boolean(asset);
  const hasHelmetArms = Boolean(asset?.helmetArms?.length);
  // Panggung menu menyembunyikan rider prosedural. Wajib dibuka kembali saat
  // endPresent() mengembalikan motor ke trek (meskipun aset sudah dimuat).
  bike.rider.visible = !bike.presenting;
  if (assetMode) {
    asset.root.visible = !firstPerson || hasHelmetArms;
    for (const { mesh, visible } of asset.exterior ?? []) mesh.visible = !firstPerson && visible;
    for (const mesh of asset.helmetArms ?? []) mesh.visible = firstPerson;
  }
  bike.head.visible = !assetMode && !firstPerson;
  bike.torso.visible = !assetMode && !firstPerson;
  // Pangkal upper-arm tepat di dekat lensa: cap mesh-nya menutupi tepi layar.
  for (const m of bike.upper) m.visible = !assetMode && !firstPerson;
  const fallbackHands = !assetMode || (firstPerson && !hasHelmetArms);
  for (const m of [...bike.fore, ...bike.hands]) m.visible = fallbackHands;
  for (const m of [...bike.thigh, ...bike.shin, ...bike.knee, ...bike.boots]) m.visible = !assetMode && !firstPerson;
  bike.screen.visible = !bike.motorAsset;
}
