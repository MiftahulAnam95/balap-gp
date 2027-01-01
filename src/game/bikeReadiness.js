/** Menahan grid sampai motor pabrikan, rider, dan peta kontak yang terpilih
 * benar-benar terpasang, bukan hanya sampai berkas glTF selesai diunduh. */
export async function requireBikeAssets(model, name) {
  try {
    await model.whenReady();
    if (!model.motorAsset || !model.assetRider || !model.topSurface)
      throw new Error('Aset belum terpasang lengkap');
  } catch (error) {
    throw new Error(`Model 3D ${name} gagal dimuat. Periksa koneksi dan coba lagi.`, { cause: error });
  }
}
