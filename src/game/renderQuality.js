/**
 * Batas resolusi 3D (berbeda dari HUD browser yang tetap memakai DPR layar).
 * GPU mobile tidak boleh dialokasikan target besar hanya karena DPR tinggi;
 * saat frame lambat, render 3D boleh turun sampai satu piksel per CSS pixel.
 */
export function renderQuality(width, height, devicePixelRatio, mobileLandscape, closeUp) {
  const area = Math.max(1, width * height);
  const dpr = devicePixelRatio || 1;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  if (closeUp) {
    // Replay mulai tajam, namun perangkat yang kewalahan boleh menurunkan
    // resolusi bertahap. Mode foto tetap merender ulang dengan resolusi ekspor.
    const pixelRatio = Math.min(dpr, clamp(Math.sqrt(1_250_000 / area), 1, 2));
    return { pixelRatio, minScale: Math.min(1, 1 / pixelRatio) };
  }
  if (!mobileLandscape) return { pixelRatio: Math.min(dpr, 1.5), minScale: 0.55 };

  // Maksimal ~1,6 juta piksel saat kualitas penuh, termasuk tablet landscape.
  // Ponsel kecil dapat mencapai 2x CSS jika GPU sanggup; HUD tidak terpengaruh.
  const pixelRatio = Math.min(dpr, clamp(Math.sqrt(1_600_000 / area), 1, 2));
  return { pixelRatio, minScale: Math.min(1, 1 / pixelRatio) };
}

/** Tidak mengubah jumlah AI, timestep, atau kontrol saat kualitas menurun. */
export function nextFrameQuality(change, scale, minScale, tier, mobile) {
  if (change === 'down') {
    if (scale > minScale + 0.002) return { scale: Math.max(minScale, scale - 0.12), tier };
    if (mobile && tier < 2) return { scale, tier: tier + 1 };
  } else if (change === 'up') {
    if (mobile && tier > 0) return { scale, tier: tier - 1 };
    if (scale < 1) return { scale: Math.min(1, scale + 0.09), tier };
  }
  return { scale, tier };
}

/** Efek tingkat mobile: baru dikurangi setelah skala 3D mencapai batasnya. */
export function graphicsQuality(mobileLandscape, tier, photo, condition) {
  const mobile = mobileLandscape && !photo;
  const level = mobile ? tier : 0;
  return {
    samples: mobile ? (level >= 1 ? 0 : 2) : 4,
    shadowSize: mobile ? (level >= 1 ? 512 : 1024) : 2048,
    castShadow: level < 2,
    reflectionInterval: mobile ? (level >= 1 ? 6 : 4) : 3,
    reflectionVisible: condition === 'wet' && level < 2,
  };
}
