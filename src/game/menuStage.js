/**
 * Tata letak panggung menu dalam ruang lokal BikeModel.root.
 * Kamera berada di +z dan melihat ke -z, jadi +x = kanan layar.
 *
 * Komposisi mengikuti referensi studio: rider berdiri di KIRI dengan tangan
 * bersedekap, motor di KANAN diparkir menyamping dengan moncong sedikit
 * menghadap kamera (three-quarter front) di atas paddock stand.
 */
export const MENU_STAGE = {
  /**
   * Titik pinggul rider di sisi kiri komposisi. `yaw` kecil mengoreksi arah
   * badan agar tetap menghadap lurus ke kamera panggung.
   */
  rider: { x: -1.02, z: 0.52, yaw: -0.07 },
  /**
   * Titik tengah motor di kanan rider. yaw π + 0,62 memutar moncong (−x lokal
   * aset) ke kiri-depan: profil tiga perempat depan dan nomor fairing terbaca.
   */
  bike: { x: 0.48, z: 0, yaw: Math.PI + 0.62 },
  /** Titik tengah komposisi rider + motor, dipakai kamera dan lantai studio. */
  center: { x: -0.14, z: 0.25 },
};
