/**
 * Sistem Time Attack.
 *
 * Lap hanya sah bila seluruh checkpoint dilewati berurutan dan garis finish dilintasi ke arah
 * maju. Waktu lintas garis dihitung dengan interpolasi di dalam satu langkah fisika.
 */
import { normalizeClass } from './classes.js';
import { normalizeCondition } from './raceConditions.js';

export const CHECKPOINTS = 24;
// Kunci MotoGP/Moto3 lama tidak diubah; Moto2 mendapat ruang rekor sendiri.
// Wet dan Afternoon mendapat kunci sendiri supaya catatan waktu tidak tercampur.
const recordKey = (id, classId, condition) => {
  const selected = normalizeClass(classId);
  const base = selected === 'motogp'
    ? (id === 'tanjung' ? 'tanjung-angin-record-v1' : `record-v1-${id}`)
    : `record-v1-${id}-${selected}`;
  const weather = normalizeCondition(condition);
  return weather === 'day' ? base : `${base}-${weather}`;
};

export function loadRecord(id, classId = 'motogp', condition = 'day') {
  try {
    const v = parseFloat(localStorage.getItem(recordKey(id, classId, condition)));
    return Number.isFinite(v) && v > 10 ? v : null;
  } catch {
    return null;
  }
}

export class LapTimer {
  constructor(length, trackId = 'tanjung', classId = 'motogp', condition = 'day') {
    this.length = length;
    this.trackId = trackId;
    this.classId = normalizeClass(classId);
    this.condition = normalizeCondition(condition);
    this.record = loadRecord(trackId, this.classId, this.condition);
    // Quick Race mematikan ini: lap balapan (ada slipstream) tidak menjadi rekor Time Attack.
    this.persist = true;
    this.reset(0);
  }

  setClass(classId, s = 0) {
    this.classId = normalizeClass(classId);
    this.record = loadRecord(this.trackId, this.classId, this.condition);
    this.reset(s);
  }

  setCondition(condition, s = 0) {
    this.condition = normalizeCondition(condition);
    this.record = loadRecord(this.trackId, this.classId, this.condition);
    this.reset(s);
  }

  reset(s) {
    this.running = false;
    this.clock = 0; // waktu sesi sejak garis start pertama kali dilewati
    this.lapStart = 0;
    this.lap = 0;
    this.last = null;
    this.best = null;
    this.laps = [];
    this.next = 1;
    this.splits = [];
    this.bestSplits = null;
    this.delta = null;
    this.prevS = s;
    this.wrongWay = false;
    this.back = 0;
  }

  /** Sinkronkan posisi setelah motor dipindahkan, tanpa dihitung sebagai gerakan. */
  sync(s) {
    this.prevS = s;
    this.back = 0;
    this.wrongWay = false;
  }

  get lapTime() {
    return this.running ? this.clock - this.lapStart : 0;
  }

  /** @returns {null | {type:'start'|'lap', time?:number, best?:boolean, record?:boolean}} */
  update(dt, s) {
    const L = this.length;
    let ds = s - this.prevS;
    if (ds > L / 2) ds -= L;
    else if (ds < -L / 2) ds += L;
    const from = this.prevS;
    this.prevS = s;
    if (this.running) this.clock += dt;

    // Deteksi arah salah dengan akumulasi jarak mundur.
    if (ds < 0) this.back = Math.min(20, this.back - ds);
    else this.back = Math.max(0, this.back - ds * 2);
    this.wrongWay = this.back > 6;

    if (ds <= 0) return null;
    const to = from + ds;

    if (this.running && this.next < CHECKPOINTS) {
      const mark = (this.next * L) / CHECKPOINTS;
      if (from < mark && to >= mark) {
        const t = this.lapTime - dt * ((to - mark) / ds);
        this.splits[this.next] = t;
        if (this.bestSplits) this.delta = t - this.bestSplits[this.next];
        this.next++;
      }
    }

    if (to < L) return null;
    const after = dt * ((to - L) / ds); // waktu yang sudah berjalan setelah garis

    if (!this.running) {
      this.running = true;
      this.clock = after;
      this.lapStart = 0;
      this.lap = 1;
      this.next = 1;
      this.splits = [];
      return { type: 'start' };
    }
    if (this.next < CHECKPOINTS) return null; // melintas garis tanpa lap penuh

    const now = this.clock - after;
    const time = now - this.lapStart;
    const best = this.best === null || time < this.best;
    if (this.best !== null) this.delta = time - this.best;
    this.last = time;
    this.laps.push(time);
    if (this.laps.length > 50) this.laps.shift();
    if (best) {
      this.best = time;
      this.bestSplits = this.splits;
    }
    const record = this.persist && (this.record === null || time < this.record);
    if (record) {
      this.record = time;
      try {
        localStorage.setItem(recordKey(this.trackId, this.classId, this.condition), String(time));
      } catch {
        /* penyimpanan tidak tersedia: rekor hanya berlaku di sesi ini */
      }
    }
    this.splits = [];
    this.lapStart = now;
    this.lap++;
    this.next = 1;
    return { type: 'lap', time, best, record };
  }
}

export function formatTime(t) {
  if (t === null || t === undefined) return '--:--.---';
  const ms = Math.floor(t * 1000 + 1e-6);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
