import { RPM_LIMIT } from './physics.js';
import { SURFACE } from './track.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Semua suara disintesis dengan WebAudio, digerakkan langsung oleh keadaan fisika. */
export class GameAudio {
  constructor() {
    this.muted = false;
    this.ctx = null;
    this.lastReplayUpdate = -Infinity;
  }

  /** Harus dipanggil dari interaksi pengguna. */
  start() {
    if (this.ctx) return this.resume();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    this.master.connect(comp).connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    const nb = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = nb.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;

    // ---- mesin: gelombang dasar = satu siklus kerja (rpm/120), harmonik ke-4 = pengapian V4
    const amps = [0, 0.2, 0.42, 0.26, 1, 0.3, 0.42, 0.22, 0.72, 0.2, 0.26, 0.13, 0.42, 0.1, 0.14, 0.07, 0.24, 0.05, 0.08, 0.04, 0.14];
    const re = new Float32Array(amps.length);
    const im = new Float32Array(amps.length);
    amps.forEach((a, i) => {
      re[i] = a * Math.cos(i * i * 0.7);
      im[i] = a * Math.sin(i * i * 0.7);
    });
    const wave = ctx.createPeriodicWave(re, im);
    this.osc = [0, 7, -9].map((det) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave);
      o.detune.value = det;
      o.start();
      return o;
    });
    const mix = ctx.createGain();
    mix.gain.value = 0.5;
    this.osc.forEach((o) => o.connect(mix));
    // kasar karena pembakaran: noise dimodulasi mesin
    this.grit = this.noise('bandpass', 900, 0.7);
    this.grit.out.connect(mix);
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) curve[i] = Math.tanh(((i / 511.5) - 1) * 2.6);
    shaper.curve = curve;
    this.engLP = ctx.createBiquadFilter();
    this.engLP.type = 'lowpass';
    this.engLP.Q.value = 0.8;
    this.engPeak = ctx.createBiquadFilter();
    this.engPeak.type = 'peaking';
    this.engPeak.frequency.value = 1150;
    this.engPeak.gain.value = 6;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.cut = ctx.createGain();
    mix.connect(shaper).connect(this.engPeak).connect(this.engLP).connect(this.engGain).connect(this.cut).connect(this.master);

    this.wind = this.noise('lowpass', 500, 0.4, this.master);
    this.windHi = this.noise('bandpass', 2600, 0.5, this.master);
    this.tyre = this.noise('bandpass', 780, 2.2, this.master);
    this.squeal = this.noise('bandpass', 1350, 9, this.master);
    this.brake = this.noise('bandpass', 3400, 3, this.master);
    this.rough = this.noise('lowpass', 170, 1, this.master);
  }

  noise(type, freq, q, dest) {
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.start(0, Math.random() * 1.5);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const out = ctx.createGain();
    out.gain.value = 0;
    src.connect(f).connect(out);
    if (dest) out.connect(dest);
    return { f, out };
  }

  burst(freq, q, vol, dur, type = 'bandpass', delay = 0) {
    const { ctx } = this;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.45), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  event(ev) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (ev.type === 'up') {
      // quickshifter: pembakaran terputus sesaat, lalu letupan knalpot
      this.cut.gain.cancelScheduledValues(t);
      this.cut.gain.setValueAtTime(0.12, t);
      this.cut.gain.setTargetAtTime(1, t + 0.05, 0.014);
      this.burst(420, 1.2, 0.5, 0.11, 'bandpass', 0.035);
      this.burst(2400, 1.5, 0.1, 0.03);
    } else if (ev.type === 'down') {
      this.cut.gain.cancelScheduledValues(t);
      this.cut.gain.setValueAtTime(0.35, t);
      this.cut.gain.setTargetAtTime(1.25, t + 0.03, 0.012);
      this.cut.gain.setTargetAtTime(1, t + 0.12, 0.05);
      this.burst(300, 1, 0.42, 0.14, 'bandpass', 0.05);
      this.burst(520, 1.4, 0.26, 0.08, 'bandpass', 0.13);
      this.burst(1900, 2, 0.09, 0.03);
    } else if (ev.type === 'wall') {
      this.burst(200, 0.7, 0.9 * ev.power, 0.32, 'lowpass');
      this.burst(1800, 1, 0.4 * ev.power, 0.25);
    }
  }

  update(p = {}, replay = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // 30 Hz sudah cukup untuk parameter replay yang dihaluskan; mengurangi
    // automation event tanpa mengubah update audio gameplay atau FPS render.
    if (replay) {
      if (t - this.lastReplayUpdate < 1 / 30) return;
      this.lastReplayUpdate = t;
    }
    const set = (param, value, tc = 0.03) => param.setTargetAtTime(value, t, tc);
    // Replay memakai frame yang mungkin berasal dari sesi lama; default ini
    // menjaga audio tetap finite tanpa mengubah perilaku physics running.
    const rpm = Number.isFinite(p.rpm) ? p.rpm : 0;
    const throttle = Number.isFinite(p.throttle) ? p.throttle : 0;
    const v = Number.isFinite(p.v) ? p.v : 0;
    const wheelspin = Number.isFinite(p.wheelspin) ? p.wheelspin : 0;
    const latAccel = Number.isFinite(p.latAccel) ? p.latAccel : 0;
    const slip = Number.isFinite(p.slip) ? p.slip : 0;
    const brakeF = Number.isFinite(p.brakeF) ? p.brakeF : 0;
    const brakeR = Number.isFinite(p.brakeR) ? p.brakeR : 0;
    const surface = Number.isFinite(p.surface) ? p.surface : SURFACE.TRACK;
    const trackS = Number.isFinite(p.s) ? p.s : Number.isFinite(p.loc?.s) ? p.loc.s : 0;
    const r = clamp(rpm / RPM_LIMIT, 0, 1.05);
    for (const o of this.osc) set(o.frequency, rpm / 120, 0.012);
    set(this.engLP.frequency, 700 + r * 2600 + throttle * 3600 * (0.4 + r), 0.04);
    set(this.engPeak.frequency, 700 + r * 900);
    set(this.engGain.gain, (0.085 + 0.1 * r) * (0.45 + 0.55 * throttle), 0.04);
    set(this.grit.out.gain, 0.1 + 0.34 * r * throttle + 0.2 * wheelspin);
    set(this.grit.f.frequency, 500 + r * 1500);

    const vn = clamp(v / 92, 0, 1.05);
    set(this.wind.out.gain, vn * vn * 0.34, 0.1);
    set(this.wind.f.frequency, 250 + vn * 900, 0.1);
    set(this.windHi.out.gain, vn ** 3 * 0.11, 0.1);

    const road = surface === SURFACE.TRACK || surface === SURFACE.KERB || surface === SURFACE.RUNOFF;
    const g = clamp((Math.abs(latAccel) / 9.81 - 0.75) / 1, 0, 1) * (road ? 1 : 0);
    set(this.tyre.out.gain, g * 0.13 * clamp(v / 14, 0, 1), 0.07);
    set(this.tyre.f.frequency, 620 + g * 320 + vn * 260, 0.07);
    const slide = clamp(Math.abs(slip) / 0.12 - 0.12, 0, 1) * clamp(v / 8, 0, 1) * (road ? 1 : 0);
    set(this.squeal.out.gain, slide * 0.3, 0.05);

    const b = Math.max(brakeF, brakeR * 0.5) * clamp(v / 30, 0, 1);
    set(this.brake.out.gain, b * 0.12, 0.05);
    set(this.brake.f.frequency, 1700 + clamp(v / 80, 0, 1) * 2300, 0.08);

    const rough = surface === SURFACE.KERB ? 0.8 : surface === SURFACE.GRASS ? 0.75 : surface === SURFACE.GRAVEL ? 1.1 : 0;
    const flutter = surface === SURFACE.KERB ? 0.55 + 0.45 * Math.sign(Math.sin(trackS * 3.9)) : 1;
    set(this.rough.out.gain, rough * flutter * clamp(v / 25, 0, 1), 0.012);
    set(this.rough.f.frequency, surface === SURFACE.GRAVEL ? 700 : 190, 0.05);
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.03);
  }

  suspend() {
    const result = this.ctx?.suspend();
    result?.catch?.(() => {});
  }

  resume() {
    const result = this.ctx?.resume();
    result?.catch?.(() => {});
  }

  dispose() {
    this.ctx?.close();
    this.ctx = null;
  }
}
