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

  update(touchingKerb, speed, dt) {
    if (!touchingKerb || speed <= 2.5) {
      this.stop();
      return;
    }
    this.elapsed += dt;
    // Pulsa lebih panjang agar terasa seperti permukaan gravel, tetap dibatasi
    // supaya API getaran tidak dipanggil pada setiap frame/step fisika.
    const interval = clamp(1.6 / speed, 0.11, 0.22);
    if (!this.active || this.elapsed >= interval) {
      this.active = true;
      this.elapsed = 0;
      this.vibrateDevice(Math.round(clamp(34 + speed * 0.4, 35, 60)));
    }
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.elapsed = 0;
    this.vibrateDevice(0);
  }
}
