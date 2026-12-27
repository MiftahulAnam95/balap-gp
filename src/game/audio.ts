// Audio prosedural (WebAudio): mesin dinamis mengikuti RPM, perpindahan gigi, pengereman, angin, ban.

export interface AudioState {
  rpm: number;
  throttle: number;
  speed: number; // m/s
  brake: number;
  slide: number; // 0..1
  offroad: number; // 0..1
  limiter: boolean;
}

const REDLINE = 16500;

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engGain!: GainNode;
  private engFilter!: BiquadFilterNode;
  private engOsc!: OscillatorNode;
  private screamOsc!: OscillatorNode;
  private screamGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private brakeGain!: GainNode;
  private tireGain!: GainNode;
  private offGain!: GainNode;
  private noise!: AudioBuffer;
  muted = false;
  private paused = false;

  /** Harus dipanggil dari gestur pengguna (klik / tombol). */
  init() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(ctx.destination);

    // derau putih
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // ---- mesin: gelombang periodik dengan harmonisaorde pembakaran (4 silinder)
    const N = 48;
    const real = new Float32Array(N + 1);
    const imag = new Float32Array(N + 1);
    for (let h = 1; h <= N; h++) {
      const m = h % 4;
      let a = 0.1;
      if (m === 0) a = 1 / Math.pow(h / 4, 0.8);
      else if (m === 2) a = 0.34 / Math.pow(h / 2, 0.5);
      imag[h] = a;
    }
    const wave = ctx.createPeriodicWave(real, imag);
    this.engOsc = ctx.createOscillator();
    this.engOsc.setPeriodicWave(wave);
    this.engOsc.frequency.value = 22;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0.0;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    shaper.curve = curve;
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 900;
    this.engFilter.Q.value = 0.9;
    this.engOsc.connect(this.engGain).connect(shaper).connect(this.engFilter).connect(this.master);
    this.engOsc.start();

    // jeritan rpm tinggi
    this.screamOsc = ctx.createOscillator();
    this.screamOsc.type = 'sawtooth';
    this.screamOsc.frequency.value = 200;
    this.screamGain = ctx.createGain();
    this.screamGain.gain.value = 0;
    const sf = ctx.createBiquadFilter();
    sf.type = 'bandpass';
    sf.frequency.value = 1500;
    sf.Q.value = 0.8;
    this.screamOsc.connect(this.screamGain).connect(sf).connect(this.master);
    this.screamOsc.start();

    // ---- derau: angin, rem, ban, luar lintasan
    const noiseSrc = (filterType: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start(0, Math.random() * 1.5);
      return { f, g };
    };
    const wind = noiseSrc('bandpass', 500, 0.5);
    this.windFilter = wind.f;
    this.windGain = wind.g;
    const brake = noiseSrc('bandpass', 3400, 2.5);
    this.brakeGain = brake.g;
    const tire = noiseSrc('bandpass', 1250, 6);
    this.tireGain = tire.g;
    const off = noiseSrc('lowpass', 380, 0.7);
    this.offGain = off.g;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m || this.paused ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (this.ctx) this.master.gain.setTargetAtTime(p || this.muted ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  update(s: AudioState) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const r01 = Math.min(1.05, s.rpm / REDLINE);
    const sp = Math.min(1, s.speed / 95);
    const f0 = s.rpm / 120; // frekuensi siklus mesin
    this.engOsc.frequency.setTargetAtTime(f0, t, 0.025);
    this.engFilter.frequency.setTargetAtTime(500 + r01 * (1700 + 4300 * s.throttle), t, 0.04);
    const load = 0.2 + 0.8 * s.throttle;
    this.engGain.gain.setTargetAtTime((0.16 + 0.3 * load) * (s.limiter ? 0.55 + 0.45 * Math.sin(t * 60) : 1), t, 0.03);
    this.screamOsc.frequency.setTargetAtTime((s.rpm / 30) * 2, t, 0.025);
    this.screamGain.gain.setTargetAtTime(Math.pow(r01, 3) * 0.05 * (0.35 + 0.65 * s.throttle), t, 0.04);
    this.windFilter.frequency.setTargetAtTime(350 + 1000 * sp, t, 0.1);
    this.windGain.gain.setTargetAtTime(sp * sp * 0.55, t, 0.1);
    this.brakeGain.gain.setTargetAtTime(s.brake * Math.min(1, s.speed / 30) * 0.1, t, 0.04);
    this.tireGain.gain.setTargetAtTime(Math.min(1, s.slide * 1.4) * Math.min(1, s.speed / 25) * 0.07, t, 0.05);
    this.offGain.gain.setTargetAtTime(s.offroad * Math.min(1, s.speed / 20) * 0.5, t, 0.05);
  }

  private burst(freq: number, q: number, gain: number, dur: number, type: BiquadFilterType = 'bandpass') {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }

  /** Suara perpindahan gigi. */
  shift(up: boolean) {
    this.burst(up ? 2100 : 1500, 3, 0.5, 0.07);
    this.burst(up ? 420 : 300, 2, 0.35, 0.1, 'lowpass');
  }

  /** Suara tumbukan pagar. */
  bump(strength: number) {
    this.burst(160, 0.8, Math.min(1, 0.3 + strength * 0.05), 0.3, 'lowpass');
  }

  /** Bunyi penanda lap. */
  chime(best: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = best ? [880, 1175, 1568] : [880];
    notes.forEach((fr, k) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = fr;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + k * 0.09);
      g.gain.exponentialRampToValueAtTime(0.16, t + k * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0005, t + k * 0.09 + 0.35);
      o.connect(g).connect(this.master);
      o.start(t + k * 0.09);
      o.stop(t + k * 0.09 + 0.4);
    });
  }
}
