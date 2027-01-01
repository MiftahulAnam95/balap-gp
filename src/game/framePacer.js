// Hanya mengamati interval requestAnimationFrame, tidak mengubah timestep fisika
// atau melewati frame (keduanya akan menambah latensi kontrol/minimap).
const WINDOW = 1.35;

export class FramePacer {
  constructor() { this.reset(); }

  reset() {
    this.elapsed = 0;
    this.frames = 0;
    this.slowWindows = 0;
    this.fastWindows = 0;
    this.hasSlowed = false;
  }

  /** Kembalikan arah perubahan hanya setelah beberapa jendela stabil. */
  sample(raw) {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    // Satu shader compile, pindah tab, atau GC bukan alasan langsung menurunkan
    // kualitas. Jika macet berulang, sampel 100 ms tetap masuk dan akan terdeteksi.
    this.elapsed += Math.min(raw, 0.1);
    this.frames++;
    if (this.elapsed < WINDOW) return null;
    const avg = this.elapsed / this.frames;
    this.elapsed = this.frames = 0;

    if (avg > 1 / 50) {
      this.fastWindows = 0;
      if (++this.slowWindows >= 2 || avg > 1 / 34) {
        this.slowWindows = 0;
        this.hasSlowed = true;
        return 'down';
      }
    } else if (avg < 1 / 58) {
      this.slowWindows = 0;
      // Pulihkan perangkat cepat segera; setelah pernah melambat tunggu lebih
      // lama supaya skala/efek tidak bolak-balik dan alokasi GPU tak berulang.
      if (++this.fastWindows >= (this.hasSlowed ? 6 : 2)) {
        this.fastWindows = 0;
        return 'up';
      }
    } else {
      this.slowWindows = this.fastWindows = 0;
    }
    return null;
  }
}
