// Sistem Time Attack: timer, checkpoint sektor, dan pencatatan lap.
// Murni matematika (tanpa DOM / Three.js) supaya bisa diuji di Node.

export interface RaceEvents {
  onStart?: () => void;
  onLap?: (lapTime: number, lapNumber: number, isBest: boolean) => void;
  onInvalid?: () => void;
}

export class RaceTiming {
  readonly sectors = 12;
  started = false;
  lap = 1;
  totalTime = 0; // waktu sejak melewati garis start
  lapStartTime = 0;
  lastLap: number | null = null;
  bestLap: number | null = null;
  nextSector = 0; // sektor yang harus dimasuki berikutnya (0 = garis start/finish)
  events: RaceEvents = {};

  reset() {
    this.started = false;
    this.lap = 1;
    this.totalTime = 0;
    this.lapStartTime = 0;
    this.lastLap = null;
    this.bestLap = null;
    this.nextSector = 0;
  }

  get lapTime(): number {
    return this.started ? this.totalTime - this.lapStartTime : 0;
  }

  /**
   * Dipanggil tiap sub-step fisika.
   * sPrev/sNew = posisi sepanjang lintasan (0..L), h = durasi sub-step.
   * Garis finish hanya dihitung jika semua checkpoint dilewati berurutan,
   * sehingga melewati garis dari arah yang salah tidak menambah lap.
   */
  step(sPrev: number, sNew: number, L: number, h: number) {
    const forward = sPrev > L * 0.75 && sNew < L * 0.25; // melewati garis ke arah yang benar
    if (!this.started) {
      if (forward) {
        const ds = sNew + L - sPrev;
        const f = (L - sPrev) / ds;
        this.started = true;
        this.lapStartTime = 0;
        this.totalTime = (1 - f) * h;
        this.nextSector = 1;
        this.events.onStart?.();
      }
      return;
    }
    this.totalTime += h;
    if (forward) {
      const ds = sNew + L - sPrev;
      const f = (L - sPrev) / ds;
      const tCross = this.totalTime - (1 - f) * h;
      if (this.nextSector === 0) {
        const lapTime = tCross - this.lapStartTime;
        const isBest = this.bestLap === null || lapTime < this.bestLap;
        if (isBest) this.bestLap = lapTime;
        this.lastLap = lapTime;
        const done = this.lap;
        this.lap++;
        this.lapStartTime = tCross;
        this.events.onLap?.(lapTime, done, isBest);
      } else {
        this.events.onInvalid?.();
      }
      this.nextSector = 1;
    } else if (this.nextSector !== 0) {
      const sec = Math.floor(sNew / (L / this.sectors));
      if (sec === this.nextSector) this.nextSector = (this.nextSector + 1) % this.sectors;
    }
  }
}

export function formatTime(t: number | null): string {
  if (t === null || !isFinite(t)) return '-:--.---';
  const ms = Math.round(t * 1000);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${m}:${s.toString().padStart(2, '0')}.${r.toString().padStart(3, '0')}`;
}
