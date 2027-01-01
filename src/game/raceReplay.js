import { REPLAY_STRIDE, ReplaySystem, createReplaySample, writeReplaySample } from './replay.js';

/**
 * Replay Quick Race: merekam seluruh motor (enam di MotoGP, satu di Moto2/Moto3)
 * dalam satu garis waktu, lalu memutarnya kembali setelah balapan selesai. Decoder, kamera TV, heli, gyro, chase,
 * helmet, dolly, dan mode foto dipakai ulang dari ReplaySystem Time Attack.
 *
 * Rekaman disimpan per motor dalam potongan (chunk) 2048 sampel agar tidak perlu memesan
 * buffer puluhan megabyte di awal. Saat balapan selesai, chunk diratakan menjadi satu
 * Float32Array per motor dan buffer kerja dilepas.
 */

const STRIDE = REPLAY_STRIDE;
const CHUNK = 2048; // sampel per potongan (±34 dtk pada 60 Hz)
const MAX_RACE_SECONDS = 20 * 60; // pagar memori untuk balapan yang sangat panjang
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function arcDelta(a, b, length) {
  let d = (b - a) % length;
  if (d > length * 0.5) d -= length;
  else if (d < -length * 0.5) d += length;
  return d;
}

/** Jumlah sampel dengan waktu <= end (data per motor sudah urut waktu). */
function countUntil(chunks, buf, count, end) {
  let n = 0;
  let remaining = count;
  for (const chunk of [...chunks, buf]) {
    const take = Math.min(CHUNK, remaining);
    for (let k = 0; k < take; k++) {
      if (chunk[k * STRIDE] > end + 1e-6) return n;
      n++;
    }
    remaining -= take;
    if (remaining <= 0) break;
  }
  return n;
}

function flatten(chunks, buf, count) {
  const data = new Float32Array(count * STRIDE);
  let offset = 0;
  let remaining = count;
  for (const chunk of [...chunks, buf]) {
    const take = Math.min(CHUNK, remaining) * STRIDE;
    data.set(chunk.subarray(0, take), offset);
    offset += take;
    remaining -= take / STRIDE;
    if (remaining <= 0) break;
  }
  return data;
}

/** Jarak tempuh maju (m) dari kolom s; negatif saat masih di belakang garis start. */
function unwrapProgress(data, count, length) {
  const progress = new Float32Array(count);
  if (!count) return progress;
  let prev = data[22];
  let pos = prev > length / 2 ? prev - length : prev;
  let furthest = pos;
  for (let k = 0; k < count; k++) {
    const s = data[k * STRIDE + 22];
    pos += arcDelta(prev, s, length);
    prev = s;
    furthest = Math.max(furthest, pos);
    progress[k] = furthest;
  }
  return progress;
}

export class RaceReplaySystem extends ReplaySystem {
  reset() {
    super.reset();
    this.raceClip = null;
    this.raceRecord = null;
    this.raceEvents = [];
    this.samples = [this.sample];
    this.focusIndex = 0;
  }

  get hasRaceReplay() {
    return Boolean(this.raceClip);
  }

  get isRaceReplay() {
    return this.activeLap?.kind === 'race';
  }

  /** Mulai merekam balapan baru. Dipanggil setelah Race.reset() menyusun grid. */
  startRaceRecording(race) {
    this.reset();
    this.raceRecord = {
      recording: true,
      tick: 0,
      duration: 0,
      laps: race.laps,
      difficulty: race.difficulty,
      riders: race.riders.map((r) => ({
        info: r.info,
        isPlayer: r.isPlayer,
        chunks: [],
        buf: new Float32Array(CHUNK * STRIDE),
        count: 0,
      })),
    };
    this.recordRaceStep(race, true); // keadaan grid pada t = 0
  }

  /** Dipanggil tiap langkah fisika saat balapan berjalan; menyimpan 60 Hz. */
  recordRaceStep(race, force = false) {
    const rec = this.raceRecord;
    if (!rec?.recording) return;
    if (!force && race.state !== 'racing') return;
    if (!force && rec.tick++ % 2 !== 0) return;
    const t = race.clock;
    if (t > MAX_RACE_SECONDS) {
      rec.recording = false;
      return;
    }
    for (let i = 0; i < rec.riders.length; i++) {
      const r = rec.riders[i];
      const local = r.count % CHUNK;
      if (local === 0 && r.count > 0) {
        r.chunks.push(r.buf);
        r.buf = new Float32Array(CHUNK * STRIDE);
      }
      writeReplaySample(r.buf, local * STRIDE, race.riders[i].physics, t);
      r.count++;
    }
    rec.duration = t;
  }

  /** Simpan momen penting (salipan, lap, finish) sebagai penanda di garis waktu replay. */
  markRaceEvent(e, t, race) {
    if (!this.raceRecord?.recording || t > MAX_RACE_SECONDS) return;
    const index = (r) => (r ? race.riders.indexOf(r) : -1);
    if (e.type === 'pass') this.raceEvents.push({ type: 'pass', t, by: index(e.by), on: index(e.on) });
    else if (e.type === 'finish') this.raceEvents.push({ type: 'finish', t, rider: index(e.rider), position: e.position });
    else if (e.type === 'lap') this.raceEvents.push({ type: 'lap', t, rider: index(e.rider), lap: e.lap });
  }

  /** Bekukan rekaman menjadi klip yang bisa diputar. Dipanggil saat Race.done. */
  finishRaceRecording(race) {
    const rec = this.raceRecord;
    if (!rec || this.raceClip) return this.raceClip;
    // Rekaman 60 Hz, fisika 120 Hz: finish bisa jatuh di tick yang dilewati.
    // Simpan frame terakhir agar penanda finish tidak terpotong oleh rec.duration.
    if (rec.duration < race.clock - 1e-6) this.recordRaceStep(race, true);
    rec.recording = false;
    // Sertakan momen semua rider melewati garis (bukan hanya pemenang), lalu sedikit ekor.
    const lastFinish = Math.max(0, ...race.riders.map((r) => r.finishTime ?? 0));
    const end = Math.max(1, Math.min(rec.duration, lastFinish + 4));
    const length = this.track.length;

    const riders = rec.riders.map((r, i) => {
      const live = race.riders[i];
      const count = Math.max(2, countUntil(r.chunks, r.buf, r.count, end));
      const data = flatten(r.chunks, r.buf, count);
      return {
        info: r.info,
        isPlayer: r.isPlayer,
        data,
        count,
        duration: end,
        progress: unwrapProgress(data, count, length),
        finishTime: live.finishTime,
        position: live.position,
        bestLap: live.bestLap,
        lapsDone: live.lapsDone,
      };
    });

    const clip = {
      id: `quick-race-${race.runs ?? 1}`,
      kind: 'race',
      lapNumber: 0,
      isBest: false,
      duration: end,
      count: riders[0].count,
      data: riders[0].data,
      progress: riders[0].progress,
      riders,
      events: this.raceEvents.filter((e) => e.t <= end),
      laps: rec.laps,
      difficulty: rec.difficulty,
      focusIndex: 0,
      tvEdit: null,
    };
    this.raceClip = clip;
    this.raceRecord = null; // lepas chunk kerja
    this.samples = riders.map(() => createReplaySample());
    this.focusIndex = 0;
    return clip;
  }

  startRacePlayback() {
    if (!this.raceClip) return false;
    this.activeLap = this.raceClip;
    this.time = 0;
    this.playing = true;
    this.speed = 1;
    this.mode = 'tv';
    this.hideHud = false;
    this.camIndex = -1;
    this.justCut = true;
    this.setRaceFocus(0);
    this.evaluateAt(0);
    this.prevGear = this.sample.gear;
    return true;
  }

  /** Pilih motor yang diikuti kamera (0 = pemain, 1..5 = AI). */
  setRaceFocus(index) {
    const clip = this.raceClip;
    if (!clip) return;
    const i = clamp(Math.round(index), 0, clip.riders.length - 1);
    this.focusIndex = i;
    clip.focusIndex = i;
    clip.data = clip.riders[i].data;
    clip.count = clip.riders[i].count;
    clip.progress = clip.riders[i].progress;
    clip.tvEdit = null; // susun ulang cut TV untuk motor ini
    this.sample = this.samples[i];
    this.camIndex = -1;
    this.justCut = true;
    this.prevGear = this.sample.gear;
  }

  /** Replay balapan berhenti di garis finish terakhir; tombol Putar memulainya dari awal. */
  stepPlayback(dt) {
    if (this.isRaceReplay && this.playing && this.activeLap) {
      const next = this.time + dt * this.speed;
      if (next >= this.activeLap.duration) {
        this.time = this.activeLap.duration;
        this.playing = false;
        this.evaluateAt(this.time);
        return null;
      }
    }
    return super.stepPlayback(dt);
  }

  evaluateAt(t) {
    if (!this.isRaceReplay) return super.evaluateAt(t);
    const clip = this.activeLap;
    const tc = clamp(t, 0, clip.duration);
    for (let i = 0; i < clip.riders.length; i++) this.evaluateEntry(clip.riders[i], tc, this.samples[i]);
    this.sample = this.samples[this.focusIndex];
    return this.sample;
  }

  selectLap(id) {
    if (this.raceClip && id === this.raceClip.id) {
      this.startRacePlayback();
      return;
    }
    super.selectLap(id);
  }

  /** Klasemen pada waktu replay saat ini (bukan klasemen akhir balapan live). */
  get raceOrder() {
    const clip = this.raceClip;
    if (!clip || !this.isRaceReplay) return [];
    const t = this.time;
    const rows = clip.riders.map((entry, index) => {
      const sample = this.samples[index];
      const finished = entry.finishTime !== null && entry.finishTime !== undefined && t >= entry.finishTime;
      return { entry, index, sample, finished, prog: sample.prog || 0 };
    });
    rows.sort((a, b) => {
      if (a.finished && b.finished) return a.entry.finishTime - b.entry.finishTime;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.prog - a.prog;
    });
    return rows.map((row, i) => ({
      index: row.index,
      info: row.entry.info,
      isPlayer: row.entry.isPlayer,
      position: i + 1,
      finished: row.finished,
      lap: clamp(Math.floor(row.prog / this.track.length) + 1, 1, clip.laps),
      sample: row.sample,
    }));
  }
}
