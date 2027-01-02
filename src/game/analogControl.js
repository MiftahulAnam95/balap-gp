/** Pemetaan jari dari bawah (0%) ke atas (100%); tanpa dead zone/snap digital. */
export function sliderValueFromY(clientY, top, height) {
  if (!Number.isFinite(clientY) || !Number.isFinite(top) || height <= 0) return 0;
  return Math.max(0, Math.min(1, (top + height - clientY) / height));
}

/** Stik dua sumbu: kanan positif, tarik ke bawah untuk wheelie; pusat bebas drift. */
export function stickValueFromPoint(clientX, clientY, centerX, centerY, travel) {
  const idle = { steer: 0, wheelie: 0, x: 0, y: 0 };
  if (![clientX, clientY, centerX, centerY, travel].every(Number.isFinite) || travel <= 0) return idle;
  const dx = clientX - centerX;
  const dy = clientY - centerY;
  const distance = Math.hypot(dx, dy);
  if (!distance) return idle;
  const fraction = Math.min(1, distance / travel);
  const magnitude = Math.max(0, (fraction - 0.12) / 0.88); // dead zone radial 12%
  const x = dx / distance;
  const y = dy / distance;
  return {
    steer: x * magnitude,
    wheelie: Math.max(0, y * magnitude),
    x: x * fraction * travel,
    y: y * fraction * travel,
  };
}
