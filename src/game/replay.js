/**
 * Rekaman replay sesi balapan. Sampel diambil dari state fisika pada fixed
 * timestep, bukan dari rendering, sehingga replay tidak bergantung pada FPS.
 */

export const SAMPLE_INTERVAL = 1 / 30;
const CHECKPOINTS = 24;
const MAX_FRAMES_PER_LAP = 12000; // ±400 detik pada 30 Hz

// State yang dibutuhkan BikeModel, kamera, dan dashboard. Aliases visual
// (speed/brake/rearBrake/disc) disimpan agar player tidak perlu mengetahui
// detail interpolasi game.
const FIELDS = [
  'x', 'z', 'course', 'slip', 'v', 'lean', 'suspF', 'suspR', 'wheelie',
  'wheelF', 'wheelR', 'accel', 'yawRate', 'wheelspin', 'latAccel', 'surface', 's',
  'steer', 'throttle', 'brakeF', 'brakeR', 'discHeat', 'rpm', 'gear', 'speed', 'brake', 'rearBrake', 'disc',
];
const ANGLE_FIELDS = new Set(['course', 'slip']);
const DISCRETE_FIELDS = new Set(['surface']);

function capture(p, t) {
  const frame = { t };
  for (const key of FIELDS) {
    const value = key === 'speed' ? p.v
      : key === 'brake' ? p.brakeF
        : key === 'rearBrake' ? p.brakeR
          : key === 'disc' ? p.discHeat
            : key === 's' ? p.loc?.s
              : p[key];
    frame[key] = Number.isFinite(value) ? value : 0;
  }
  return frame;
}

function lerpAngle(a, b, t) {
  const delta = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + delta * t;
}

/** Ambil state terinterpolasi pada waktu replay (detik dalam timeline lap). */
export function sampleReplay(frames, time) {
  if (!frames?.length) return null;
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (time <= first.t) return { ...first };
  if (time >= last.t) return { ...last };

  // Binary search lebih ringan daripada memindai seluruh lap tiap frame.
  let low = 0;
  let high = frames.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (frames[middle].t <= time) low = middle;
    else high = middle;
  }
  const a = frames[low];
  const b = frames[high];
  const f = (time - a.t) / Math.max(1e-9, b.t - a.t);
  const out = { ...a };
  for (const key of FIELDS) {
    const av = Number.isFinite(a[key]) ? a[key] : 0;
    const bv = Number.isFinite(b[key]) ? b[key] : av;
    out[key] = DISCRETE_FIELDS.has(key)
      ? f < 0.5 ? av : bv
      : ANGLE_FIELDS.has(key)
        ? lerpAngle(av, bv, f)
        : av + (bv - av) * f;
  }
  out.t = time;
  return out;
}

/**
 * Menyimpan satu lap terakhir yang sah di memori sesi. Lap yang belum selesai
 * tidak pernah menggantikan lap terakhir yang sudah valid.
 */
export class ReplayRecorder {
  constructor(length = 0) {
    this.length = length;
    this.reset();
  }

  reset(s = null) {
    this.lapClock = 0;
    this.nextSample = SAMPLE_INTERVAL;
    this.currentLap = [];
    this.lastLap = null;
    this.lapActive = false;
    this.nextCheckpoint = 1;
    this.timerTimed = false;
    this.lastS = s;
  }

  /** Batalkan kandidat lap aktif tanpa menghapus lap sah sebelumnya. */
  resetCurrentLap(s = this.lastS) {
    this.currentLap = [];
    this.lapActive = false;
    this.lapClock = 0;
    this.nextSample = SAMPLE_INTERVAL;
    this.nextCheckpoint = 1;
    this.timerTimed = false;
    this.lastS = s;
  }

  beginLap(frame, timerTimed = false) {
    this.currentLap = [frame];
    this.lapActive = true;
    this.lapClock = 0;
    this.nextSample = SAMPLE_INTERVAL;
    this.nextCheckpoint = 1;
    this.timerTimed = timerTimed;
  }

  push(frame) {
    const frames = this.currentLap;
    const previous = frames[frames.length - 1];
    if (previous && Math.abs(previous.t - frame.t) < 1e-7) frames[frames.length - 1] = frame;
    else if (!previous || frame.t > previous.t) frames.push(frame);
    if (frames.length > MAX_FRAMES_PER_LAP) frames.splice(0, frames.length - MAX_FRAMES_PER_LAP);
  }

  /** Lacak checkpoint untuk kandidat yang dimulai setelah lintasan tidak sah. */
  processCheckpoints(previousS, s) {
    if (!this.lapActive || this.length <= 0 || previousS === null || previousS === undefined || !Number.isFinite(s)) return;
    let ds = s - previousS;
    if (ds < -this.length / 2) ds += this.length;
    else if (ds > this.length / 2) ds -= this.length;
    if (ds <= 0) return;
    const to = previousS + ds;
    while (this.nextCheckpoint < CHECKPOINTS) {
      const mark = (this.nextCheckpoint * this.length) / CHECKPOINTS;
      if (previousS < mark && to >= mark) this.nextCheckpoint++;
      else break;
    }
  }

  finishLap(p, event, dt) {
    if (!this.lapActive || !Number.isFinite(event.time) || event.time <= 0) {
      this.resetCurrentLap(p.loc?.s);
      return;
    }
    // Kandidat yang dimulai oleh event start/lap memakai waktu LapTimer.
    // Kandidat pemulihan setelah lintasan tidak sah memakai clock-nya sendiri.
    const duration = this.timerTimed ? event.time : this.lapClock + dt;
    if (!Number.isFinite(duration) || duration <= 0) {
      this.resetCurrentLap(p.loc?.s);
      return;
    }
    // Event lap terjadi di dalam fixed step; potong sampel yang melampaui
    // garis finish lalu tambahkan frame finish pada waktu lap yang tepat.
    while (this.currentLap.length > 1 && this.currentLap[this.currentLap.length - 1].t >= duration - 1e-7) {
      this.currentLap.pop();
    }
    this.push(capture(p, duration));
    const frames = this.currentLap;
    if (frames.length > 1 && frames[frames.length - 1].t > frames[0].t) {
      this.lastLap = { frames, lapTime: duration, duration };
    }
    // Event lap mereset lapStart LapTimer, sehingga kandidat berikutnya lagi
    // selaras dengan timer. Salin state agar lap sebelumnya tetap utuh.
    this.beginLap(capture(p, 0), true);
  }

  /**
   * @param {object} p state BikePhysics
   * @param {number} dt fixed timestep
   * @param {object|null} event event LapTimer
   */
  update(p, dt, event = null) {
    const s = p.loc?.s;
    const previousS = this.lastS;
    const rawDelta = Number.isFinite(s) && previousS !== null && previousS !== undefined ? s - previousS : 0;
    const crossedLine = this.length > 0 && previousS !== null && previousS !== undefined
      && Number.isFinite(s) && Math.abs(rawDelta) > this.length / 2;
    this.lastS = s;

    if (event?.type === 'start') {
      this.beginLap(capture(p, 0), true);
      return;
    }
    if (event?.type === 'lap') {
      // Event start/lap dari LapTimer sudah membuktikan lap sah. Jika kandidat
      // dimulai setelah lintasan tidak sah, checkpoint-nya harus lengkap juga.
      const valid = this.lapActive && (this.timerTimed || this.nextCheckpoint >= CHECKPOINTS);
      if (valid) this.finishLap(p, event, dt);
      else {
        this.resetCurrentLap(s);
        // LapTimer tetap mereset lapStart pada event lap; kandidat berikutnya
        // dapat langsung memakai timer kembali.
        this.beginLap(capture(p, 0), true);
      }
      return;
    }

    // Lintasan finish tanpa event lap tidak boleh disimpan. Mulai kandidat
    // pemulihan pada wrap maju agar lap sah berikutnya tetap bisa direkam.
    if (crossedLine) {
      this.resetCurrentLap(s);
      if (rawDelta < -this.length / 2) this.beginLap(capture(p, 0), false);
      return;
    }
    if (!this.lapActive) return;

    this.processCheckpoints(previousS, s);
    this.lapClock += dt;
    if (this.lapClock + 1e-9 < this.nextSample) return;
    this.push(capture(p, this.lapClock));
    // dt fixed lebih kecil dari interval sampel, sehingga satu sampel sudah
    // cukup; while tetap aman untuk pemakaian recorder di luar game loop.
    while (this.nextSample <= this.lapClock + 1e-9) this.nextSample += SAMPLE_INTERVAL;
  }

  get canReplay() {
    return Boolean(this.lastLap && this.lastLap.frames.length > 1);
  }
}

/** Pemutar lap dengan waktu independen dari physics dan timer balapan. */
export class ReplayPlayer {
  constructor() {
    this.lap = null;
    this.time = 0;
    this.playing = false;
    this.speed = 1;
  }

  load(lap) {
    this.lap = lap && lap.frames?.length > 1 ? lap : null;
    this.time = 0;
    this.playing = Boolean(this.lap);
    return Boolean(this.lap);
  }

  stop() {
    this.playing = false;
    this.time = 0;
    this.lap = null;
  }

  update(dt) {
    if (!this.lap) return null;
    if (this.playing && this.lap.duration > 0) {
      const next = this.time + Math.max(0, dt) * this.speed;
      // Replay siaran terus berulang sampai user menjeda atau keluar.
      // Modulo juga menjaga timeline tetap benar setelah frame yang lama.
      this.time = next % this.lap.duration;
    }
    return sampleReplay(this.lap.frames, this.time);
  }

  seek(time) {
    if (!this.lap) return;
    this.time = Math.max(0, Math.min(this.lap.duration, Number.isFinite(time) ? time : 0));
    this.playing = false;
  }

  toggle() {
    if (!this.lap) return;
    if (!this.playing && this.time >= this.lap.duration - 1e-6) this.time = 0;
    this.playing = !this.playing;
  }

  restart() {
    if (!this.lap) return;
    this.time = 0;
    this.playing = true;
  }

  get duration() {
    return this.lap?.duration ?? 0;
  }
}
