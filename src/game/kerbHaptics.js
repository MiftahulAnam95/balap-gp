import { SURFACE } from './track.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function vibrate(duration) {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(duration);
  } catch {
    // Browser/perangkat boleh menolak getaran; suara dan permainan tetap berjalan.
  }
}

/** Denyut haptik pendek selama kerb dilintasi; jangan memanggil API tiap langkah fisika. */
export class KerbHaptics {
  constructor(vibrateDevice = vibrate) {
    this.vibrateDevice = vibrateDevice;
    this.active = false;
    this.elapsed = 0;
  }

  update(surface, speed, dt) {
    if (surface !== SURFACE.KERB || speed <= 4) {
      this.stop();
      return;
    }
    this.elapsed += dt;
    // Rumble makin rapat saat cepat, tetapi maksimum 10 denyut/detik.
    const interval = clamp(1.8 / speed, 0.1, 0.24);
    if (!this.active || this.elapsed >= interval) {
      this.active = true;
      this.elapsed = 0;
      this.vibrateDevice(Math.round(clamp(12 + speed * 0.16, 12, 24)));
    }
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.elapsed = 0;
    this.vibrateDevice(0);
  }
}
