/** Pemetaan jari dari bawah (0%) ke atas (100%); tanpa dead zone/snap digital. */
export function sliderValueFromY(clientY, top, height) {
  if (!Number.isFinite(clientY) || !Number.isFinite(top) || height <= 0) return 0;
  return Math.max(0, Math.min(1, (top + height - clientY) / height));
}
