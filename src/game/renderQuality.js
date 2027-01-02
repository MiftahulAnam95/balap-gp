export const normalizeGraphicsQuality = (value) =>
  value === 'low' || value === 'medium' ? value : 'high';

/**
 * Batas resolusi 3D (berbeda dari HUD browser yang tetap memakai DPR layar).
 * GPU mobile tidak boleh dialokasikan target besar hanya karena DPR tinggi;
 * pada High, ponsel mempertahankan minimal 1,5 piksel 3D per CSS pixel
 * (atau batas DPR/budget jika lebih rendah), bahkan setelah frame melambat.
 */
export function renderQuality(width, height, devicePixelRatio, mobileLandscape, closeUp, preset = 'high') {
  const area = Math.max(1, width * height);
  const dpr = devicePixelRatio || 1;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  // High di ponsel tidak lagi turun sampai 1x CSS: upscaling post-FX dari
  // 1x adalah sumber blur saat frame pacer mengurangi kualitas. Tablet/desktop
  // dan preset Medium/Low tetap boleh menghemat piksel seperti sebelumnya.
  const sharpFloor = mobileLandscape && Math.min(width, height) < 600 &&
    normalizeGraphicsQuality(preset) === 'high' ? 1.5 : 1;
  let base;
  if (closeUp) {
    // Replay memakai budget tersendiri; foto tetap dirender ulang saat ekspor.
    const pixelRatio = Math.min(dpr, clamp(Math.sqrt(1_250_000 / area), 1, 2));
    base = { pixelRatio, minScale: Math.min(1, sharpFloor / pixelRatio) };
  } else if (!mobileLandscape) base = { pixelRatio: Math.min(dpr, 1.5), minScale: 0.55 };
  else {
    // Maksimal ~1,6 juta piksel saat kualitas penuh, termasuk tablet landscape.
    // Ponsel kecil dapat mencapai 2x CSS jika GPU sanggup; HUD tidak terpengaruh.
    const pixelRatio = Math.min(dpr, clamp(Math.sqrt(1_600_000 / area), 1, 2));
    base = { pixelRatio, minScale: Math.min(1, sharpFloor / pixelRatio) };
  }
  if (normalizeGraphicsQuality(preset) === 'high') return base;
  const low = preset === 'low';
  const pixelRatio = Math.min(base.pixelRatio, low ? 1 : 1.25, Math.sqrt((low ? 800_000 : 1_200_000) / area));
  return { pixelRatio, minScale: mobileLandscape
    ? Math.min(1, (low ? 0.8 : 1) / pixelRatio)
    : low ? 0.75 : 0.7 };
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

/** Preset membatasi plafon efek; tier mobile baru turun lagi saat frame lambat. */
export function graphicsQuality(mobileLandscape, tier, photo, condition, preset = 'high') {
  const mobile = mobileLandscape && !photo;
  const level = mobile ? tier : 0;
  const base = {
    samples: mobile ? (level >= 1 ? 0 : 2) : 4,
    shadowSize: mobile ? (level >= 1 ? 512 : 1024) : 2048,
    castShadow: level < 2,
    reflectionInterval: mobile ? (level >= 1 ? 6 : 4) : 3,
    reflectionVisible: condition === 'wet' && level < 2,
  };
  // Ekspor foto tetap mengikuti jalur kualitas foto lama; level adaptif tidak
  // pernah mempromosikan preferensi Low/Medium melebihi batas yang dipilih.
  if (photo || normalizeGraphicsQuality(preset) === 'high') return base;
  if (preset === 'low') return { samples: 0, shadowSize: 512, castShadow: false,
    reflectionInterval: 8, reflectionVisible: false };
  return { ...base, samples: Math.min(base.samples, mobile ? 0 : 2),
    shadowSize: Math.min(base.shadowSize, mobile ? 512 : 1024),
    reflectionInterval: Math.max(base.reflectionInterval, mobile ? 6 : 4) };
}
