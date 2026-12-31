/**
 * Pilih resolusi 3D dalam batas piksel yang wajar untuk GPU mobile.
 * UI tetap dirender browser dengan DPR asli; kanvas WebGL dan target post-FX
 * tidak boleh turun hingga kurang dari satu piksel per CSS pixel di ponsel.
 */
export function renderQuality(width, height, devicePixelRatio, mobileLandscape, closeUp) {
  const area = Math.max(1, width * height);
  const dpr = devicePixelRatio || 1;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  if (closeUp) {
    // Replay close-up sudah memakai resolusi lebih tinggi; pertahankan batasnya.
    const pixelRatio = Math.min(dpr, clamp(Math.sqrt(1_250_000 / area), 1.5, 2));
    return { pixelRatio, minScale: clamp(1 / pixelRatio, 0.82, 1) };
  }
  if (!mobileLandscape) return { pixelRatio: Math.min(dpr, 1.5), minScale: 0.55 };

  // Pada ponsel kecil naik hingga 2x CSS. Pada tablet besar tetap 1,5x
  // agar ukuran framebuffer dan MSAA tidak membengkak tanpa batas.
  const pixelRatio = Math.min(dpr, clamp(Math.sqrt(1_600_000 / area), 1.5, 2));
  // Adaptasi FPS boleh menurunkan detail, tetapi 3D tetap setidaknya 1,5x
  // piksel CSS di ponsel biasa (844×390), 1,1x di layar besar.
  const densityFloor = clamp(Math.sqrt(900_000 / area), 1.1, 1.5);
  return { pixelRatio, minScale: Math.min(1, densityFloor / pixelRatio) };
}
