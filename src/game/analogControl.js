const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// Kedua slider pegas kembali ke tengah: strip kosong kecil di tengah mencegah
// sentuhan netral memberi gas/rem atau membuat motor belok tanpa sengaja.
function centeredAxis(position, start, size, reverse, deadZone) {
  if (![position, start, size].every(Number.isFinite) || size <= 0) return 0;
  const offset = (position - start - size / 2) / (size * 0.42) * (reverse ? -1 : 1);
  const magnitude = clamp(Math.abs(offset), 0, 1);
  return magnitude <= deadZone ? 0 : Math.sign(offset) * (magnitude - deadZone) / (1 - deadZone);
}

/** Slider belok: kiri -1, tengah 0, kanan +1; batas thumb 8–92% lebar track. */
export function steeringSliderValueFromX(clientX, left, width) {
  return centeredAxis(clientX, left, width, false, 0.07);
}

/** Satu pedal: atas +1 (gas), tengah 0, bawah -1 (rem kedua roda). */
export function driveSliderValueFromY(clientY, top, height) {
  return centeredAxis(clientY, top, height, true, 0.1);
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
