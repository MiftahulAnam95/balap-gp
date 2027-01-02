import { RPM_LIMIT } from './physics.js';
import { SURFACE } from './track.js';
import { normalizeClass } from './classes.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// Potongan mesin Ducati mono yang di-loop tanpa jeda (lihat scripts/build_ducati_loop.py).
// Vite menyalinnya sebagai aset terpisah; Node test tetap dapat mengimpor modul ini.
export const DUCATI_LOOP_URL = new URL('../../sound/Ducati/mesin/ducati-engine-loop.wav', import.meta.url).href;

// Sintesis cadangan per motor yang terdengar: V4 MotoGP, triple Triumph Moto2,
// dan single Moto3. Sampel Ducati yang sama melapisi semuanya saat tersedia;
// RPM fisika tetap menggerakkan suara pemain, rival terdekat, dan replay.
const ENGINES = {
  motogp: {
    amps: [0, 0.2, 0.42, 0.26, 1, 0.3, 0.42, 0.22, 0.72, 0.2, 0.26, 0.13, 0.42, 0.1, 0.14, 0.07, 0.24, 0.05, 0.08, 0.04, 0.14],
    phase: 0.7, peak: 6, peakBase: 700, peakRun: 900,
    lpBase: 700, lpRun: 2600, lpThrottle: 3600, body: 1, grit: 1, gritBase: 500,
    rivalBase: 450, rivalRun: 1700,
  },
  moto2: {
    amps: [0, 0.16, 0.12, 1, 0.31, 0.16, 0.72, 0.16, 0.1, 0.48, 0.12, 0.08, 0.32, 0.08, 0.05, 0.18],
    phase: 0.53, peak: 4.5, peakBase: 1050, peakRun: 1050,
    lpBase: 820, lpRun: 2750, lpThrottle: 3200, body: 0.96, grit: 0.85, gritBase: 680,
    rivalBase: 560, rivalRun: 1850,
  },
  moto3: {
    amps: [0, 0.88, 0.58, 0.76, 0.22, 0.46, 0.28, 0.38, 0.16, 0.22, 0.12, 0.14, 0.08, 0.1, 0.06],
    phase: 0.37, peak: 3.5, peakBase: 1350, peakRun: 950,
    lpBase: 950, lpRun: 3000, lpThrottle: 2900, body: 0.92, grit: 0.7, gritBase: 850,
    rivalBase: 700, rivalRun: 2100,
  },
};

function engineWave(ctx, sound) {
  const re = new Float32Array(sound.amps.length);
  const im = new Float32Array(sound.amps.length);
  sound.amps.forEach((amp, i) => {
    re[i] = amp * Math.cos(i * i * sound.phase);
    im[i] = amp * Math.sin(i * i * sound.phase);
  });
  return ctx.createPeriodicWave(re, im);
}

/** Engine bed Ducati diputar untuk tiap kelas; sintesis tetap jadi fallback dan lapis bawah. */
export class GameAudio {
  constructor(classId = 'motogp') {
    this.muted = false;
    this.ctx = null;
    this.classId = normalizeClass(classId);
    this.wet = false;
    this.rain = null;
    this.wantRunning = false;
    this.sampleBuffer = null;
    this.sample = null;
  }

  /** Ganti timbre fallback tanpa membangun ulang AudioContext atau menambah oscillator. */
  setClass(classId) {
    const next = normalizeClass(classId);
    if (next === this.classId) return;
    this.classId = next;
    if (!this.ctx || !this.waves) return;
    this.wave = this.waves[next];
    for (const osc of this.osc) osc.setPeriodicWave(this.wave);
    this.engPeak.gain.setTargetAtTime(ENGINES[next].peak, this.ctx.currentTime, 0.05);
    this.engPeak.frequency.setTargetAtTime(ENGINES[next].peakBase, this.ctx.currentTime, 0.05);
  }

  /** Dua lapis hujan dibuat hanya untuk Wet Race, tidak membebani sesi kering. */
  setCondition(condition) {
    this.wet = condition === 'wet';
    if (!this.ctx) return;
    if (this.wet && !this.rain) {
      this.rain = {
        wash: this.noise('lowpass', 1050, 0.6, this.master),
        patter: this.noise('bandpass', 2800, 0.7, this.master),
      };
    } else if (!this.wet && this.rain) {
      const t = this.ctx.currentTime;
      this.rain.wash.out.gain.setTargetAtTime(0, t, 0.15);
      this.rain.patter.out.gain.setTargetAtTime(0, t, 0.15);
    }
  }

  /** Harus dipanggil dari interaksi pengguna. */
  start() {
    if (this.ctx) return this.resume();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.wantRunning = true;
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

    // ---- Sintesis cadangan: dasar = satu siklus kerja (rpm/120); gelombang
    // menyediakan harmoni pengapian tiap kelas saat sampel belum siap/gagal.
    this.waves = {
      motogp: engineWave(ctx, ENGINES.motogp),
      moto2: engineWave(ctx, ENGINES.moto2),
      moto3: engineWave(ctx, ENGINES.moto3),
    };
    this.wave = this.waves[this.classId];
    this.osc = [0, 7, -9].map((det) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(this.wave);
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
    this.engPeak.frequency.value = this.classId === 'moto3' ? 1750 : this.classId === 'moto2' ? 1450 : 1150;
    this.engPeak.gain.value = ENGINES[this.classId].peak;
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
    // Rattle kerb berbagi karakter kasar gravel, dengan lapisan renyah tambahan.
    this.kerbRattle = this.noise('bandpass', 560, 0.9, this.master);
    if (this.wet) this.setCondition('wet'); // kondisi dapat dipilih sebelum AudioContext aktif
    // Browser mengunduh 46 KB hanya setelah user memulai audio; sesi tanpa
    // decode/fetch tetap memakai sintesis lama, bukan suara mesin yang hilang.
    if (typeof fetch === 'function' && typeof ctx.decodeAudioData === 'function') void this.loadEngineSample(ctx);
  }

  async loadEngineSample(ctx) {
    try {
      const response = await fetch(DUCATI_LOOP_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      if (this.ctx !== ctx || !buffer?.duration) return; // dispose saat permintaan masih berjalan
      this.sampleBuffer = buffer;
      this.sample = this.createEngineSample(this.cut);
      if (this.rival) this.rival.sample = this.createEngineSample(this.master);
    } catch {
      // Tetap dengarkan mesin prosedural bila berkas offline/codec tidak tersedia.
    }
  }

  createEngineSample(destination) {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = this.sampleBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1500;
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.value = 0; // tunggu update fisika: jangan mengaum di menu/jeda
    source.connect(filter).connect(gain).connect(destination);
    source.start();
    return { source, filter, gain };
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

  /** Bunyi mekanis transmisi; downshift tidak boleh seperti laser yang menurun nadanya. */
  gearClick(up) {
    if (!up) {
      // Klik pendek dari noise terfilter, bukan oscillator yang menyapu 780–340 Hz.
      this.burst(900, 0.8, 0.17, 0.035);
      return;
    }
    const { ctx } = this;
    const t = ctx.currentTime;
    const tone = ctx.createOscillator();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(1200, t);
    tone.frequency.exponentialRampToValueAtTime(600, t + 0.065);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.3, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    tone.connect(gain).connect(this.master);
    tone.start(t);
    tone.stop(t + 0.1);
    tone.onended = () => { tone.disconnect(); gain.disconnect(); };
  }

  event(ev) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (ev.type === 'up') {
      // quickshifter: kait gigi terdengar jelas di atas mesin, lalu letupan knalpot
      this.gearClick(true);
      this.cut.gain.cancelScheduledValues(t);
      this.cut.gain.setValueAtTime(0.12, t);
      this.cut.gain.setTargetAtTime(1, t + 0.05, 0.014);
      this.burst(420, 1.2, 0.5, 0.11, 'bandpass', 0.035);
      this.burst(2400, 1.5, 0.1, 0.03);
    } else if (ev.type === 'down') {
      this.gearClick(false);
      // RPM motor sungguhan sudah naik saat masuk gigi lebih rendah; jangan
      // menimpa blip itu dengan sweep nada serta tiga letupan yang bertumpuk.
      this.cut.gain.cancelScheduledValues(t);
      this.cut.gain.setValueAtTime(0.82, t);
      this.cut.gain.setTargetAtTime(1, t + 0.018, 0.025);
      this.burst(330, 0.7, 0.14, 0.085, 'lowpass', 0.016);
    } else if (ev.type === 'wall') {
      this.burst(200, 0.7, 0.9 * ev.power, 0.32, 'lowpass');
      this.burst(1800, 1, 0.4 * ev.power, 0.25);
    }
  }

  update(p, mod) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const set = (param, v, tc = 0.03) => param.setTargetAtTime(v, t, tc);
    if (mod?.silent) {
      set(this.engGain.gain, 0, 0.03);
      if (this.sample) set(this.sample.gain.gain, 0, 0.03);
      set(this.grit.out.gain, 0, 0.03);
      set(this.wind.out.gain, 0, 0.04);
      set(this.windHi.out.gain, 0, 0.04);
      set(this.tyre.out.gain, 0, 0.03);
      set(this.squeal.out.gain, 0, 0.03);
      set(this.brake.out.gain, 0, 0.03);
      set(this.rough.out.gain, 0, 0.03);
      set(this.kerbRattle.out.gain, 0, 0.008);
      if (this.rain) {
        set(this.rain.wash.out.gain, 0, 0.1);
        set(this.rain.patter.out.gain, 0, 0.1);
      }
      return;
    }
    const doppler = mod?.doppler ?? 1;
    const gain = mod?.gain ?? 1;
    const windMul = mod?.external ? 0.28 : 1;

    const r = clamp(p.rpm / RPM_LIMIT, 0, 1.05);
    const sound = ENGINES[this.classId];
    for (const o of this.osc) set(o.frequency, (p.rpm / 120) * doppler, 0.014);
    set(this.engLP.frequency, (sound.lpBase + r * sound.lpRun + p.throttle * sound.lpThrottle * (0.4 + r)) * clamp(gain + 0.25, 0.55, 1.1), 0.04);
    set(this.engPeak.frequency, (sound.peakBase + r * sound.peakRun) * doppler);
    // Potongan rekaman menjadi mesin utama semua kelas; sintesis kelas asli
    // diturunkan (bukan dimatikan) agar transisi/fallback tanpa suara terputus.
    set(this.engGain.gain, (0.085 + 0.1 * r) * (0.45 + 0.55 * p.throttle) * gain * sound.body
      * (this.sample ? 0.2 : 1), 0.04);
    set(this.grit.out.gain, (0.1 + 0.34 * r * p.throttle + 0.2 * p.wheelspin) * gain * sound.grit
      * (this.sample ? 0.45 : 1));
    set(this.grit.f.frequency, sound.gritBase + r * 1500);
    if (this.sample) {
      const { source, filter, gain: sampleGain } = this.sample;
      // RPM + Doppler dari fisika/replay, BUKAN rev sweep yang tertanam di MP3 panjang.
      set(source.playbackRate, clamp(p.rpm / 15500 * doppler, 0.25, 1.4), 0.035);
      set(filter.frequency, (1200 + r * 2400 + p.throttle * 1400) * (mod?.external ? 0.75 : 1), 0.05);
      set(sampleGain.gain, (0.17 + 0.15 * r) * (0.55 + 0.45 * p.throttle) * gain, 0.04);
    }

    const vn = clamp(p.v / 92, 0, 1.05);
    set(this.wind.out.gain, vn * vn * 0.34 * windMul * gain, 0.1);
    set(this.wind.f.frequency, 250 + vn * 900, 0.1);
    set(this.windHi.out.gain, vn ** 3 * 0.11 * windMul * gain, 0.1);

    const road = p.surface === SURFACE.TRACK || p.surface === SURFACE.KERB || p.surface === SURFACE.RUNOFF;
    const g = clamp((Math.abs(p.latAccel) / 9.81 - 0.75) / 1, 0, 1) * (road ? 1 : 0);
    set(this.tyre.out.gain, g * 0.13 * clamp(p.v / 14, 0, 1) * gain, 0.07);
    set(this.tyre.f.frequency, 620 + g * 320 + vn * 260, 0.07);
    const slide = clamp(Math.abs(p.slip) / 0.12 - 0.12, 0, 1) * clamp(p.v / 8, 0, 1) * (road ? 1 : 0);
    set(this.squeal.out.gain, slide * 0.3 * gain, 0.05);

    const b = Math.max(p.brakeF, p.brakeR * 0.5) * clamp(p.v / 30, 0, 1);
    set(this.brake.out.gain, b * 0.12 * gain, 0.05);
    set(this.brake.f.frequency, 1700 + clamp(p.v / 80, 0, 1) * 2300, 0.08);

    // Kontak bisa datang dari ban, siku, atau sol; titik tengah motor masih bisa
    // berada di aspal. Replay lama tanpa probe tetap memakai surface rekaman.
    const kerb = mod?.kerb ?? (p.surface === SURFACE.KERB);
    const rough = kerb ? 1.2 : p.surface === SURFACE.GRASS ? 0.75 : p.surface === SURFACE.GRAVEL ? 1.1 : 0;
    const flutter = kerb ? 0.9 + 0.1 * Math.sin(p.loc.s * 3.9) : 1;
    set(this.rough.out.gain, rough * flutter * clamp(p.v / (kerb ? 18 : 25), 0, 1) * gain, 0.012);
    set(this.rough.f.frequency, kerb || p.surface === SURFACE.GRAVEL ? 700 : 190, 0.025);

    // Karakter gravel yang terang ditambah rattle berdenyut mengikuti strip kerb.
    const kerbSpeed = kerb ? clamp((p.v - 2.5) / 16, 0, 1) : 0;
    const rib = 0.65 + 0.35 * Math.max(0, Math.sin(p.loc.s * 3.9));
    set(this.kerbRattle.out.gain, kerbSpeed * 0.6 * rib * gain, 0.01);
    set(this.kerbRattle.f.frequency, 480 + clamp(p.v, 0, 85) * 3, 0.025);

    if (this.rain) {
      // Guyuran berfrekuensi rendah tetap terdengar saat motor diam; lapisan
      // tetesan lebih rapat saat melaju. Kamera TV di luar motor menangkap
      // suasana hujan lebih luas, helmet cam mendengar tetesan lebih dekat.
      const weather = this.wet ? 1 : 0;
      const motion = clamp(p.v / 60, 0, 1);
      const flutter = 0.96 + 0.04 * Math.sin(t * 2.1) * Math.sin(t * 4.7);
      set(this.rain.wash.out.gain, weather * (0.07 + 0.025 * motion) * (mod?.external ? 1.15 : 0.85) * flutter, weather ? 0.25 : 0.12);
      set(this.rain.patter.out.gain, weather * (0.055 + 0.035 * motion) * (mod?.external ? 0.85 : 1) * flutter, weather ? 0.25 : 0.12);
      set(this.rain.wash.f.frequency, 950 + motion * 350, 0.15);
      set(this.rain.patter.f.frequency, 2500 + motion * 600, 0.15);
    }
  }

  /**
   * Mesin lawan terdekat di Quick Race. Satu voice ringan (bukan satu per motor) yang dibuat
   * saat pertama kali dibutuhkan, jadi Time Attack tidak menanggung biaya apa pun.
   * @param q fisika motor lawan terdekat; null = tidak ada lawan dalam jangkauan dengar
   * @param dist jarak ke motor pemain (m)
   * @param closing laju mendekat (m/s, positif = mendekat) untuk efek Doppler
   */
  updateRival(q, dist = 0, closing = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!q) {
      this.rival?.gain.gain.setTargetAtTime(0, t, 0.08);
      this.rival?.sample?.gain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    const classId = normalizeClass(q.classId ?? this.classId);
    const sound = ENGINES[classId];
    if (!this.rival) {
      const ctx = this.ctx;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.7;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const osc = [0, 11].map((det) => {
        const o = ctx.createOscillator();
        o.setPeriodicWave(this.waves[classId]);
        o.detune.value = det;
        o.connect(lp);
        o.start();
        return o;
      });
      lp.connect(gain).connect(this.master);
      this.rival = { osc, lp, gain, classId,
        sample: this.sampleBuffer ? this.createEngineSample(this.master) : null };
    } else if (this.rival.classId !== classId) {
      for (const o of this.rival.osc) o.setPeriodicWave(this.waves[classId]);
      this.rival.classId = classId;
    }
    const { osc, lp, gain } = this.rival;
    const r = clamp(q.rpm / RPM_LIMIT, 0, 1.05);
    const near = 1 / (1 + (dist / 7) ** 2); // 7 m = setengah keras, 30 m nyaris tak terdengar
    const doppler = 343 / (343 - clamp(closing, -70, 70));
    for (const o of osc) o.frequency.setTargetAtTime((q.rpm / 120) * doppler, t, 0.02);
    lp.frequency.setTargetAtTime(sound.rivalBase + r * sound.rivalRun + q.throttle * 1900 * near, t, 0.05);
    gain.gain.setTargetAtTime((0.05 + 0.07 * r) * (0.5 + 0.5 * q.throttle) * near * sound.body
      * (this.rival.sample ? 0.2 : 1), t, 0.06);
    if (this.rival.sample) {
      const { source, filter, gain: sampleGain } = this.rival.sample;
      source.playbackRate.setTargetAtTime(clamp(q.rpm / 15500 * doppler * 1.03, 0.25, 1.4), t, 0.035);
      filter.frequency.setTargetAtTime(1000 + r * 2200 + q.throttle * 1000 * near, t, 0.06);
      sampleGain.gain.setTargetAtTime((0.17 + 0.15 * r) * (0.5 + 0.5 * q.throttle) * near, t, 0.06);
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.03);
  }

  suspend() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.wantRunning = false;
    // Pause dan Replay TV dapat berganti dalam frame yang sama. WebAudio memproses
    // suspend/resume secara async; setelah suspend selesai, pulihkan jika pemain
    // sudah memilih lanjut sebelum operasi lama itu sempat selesai.
    void Promise.resolve(ctx.suspend()).then(() => {
      if (this.ctx === ctx && this.wantRunning) this.resume();
    }).catch(() => {});
  }

  resume() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.wantRunning = true;
    // Panggil saat user activation masih ada, lalu koreksi jika pause yang lebih
    // baru tiba sebelum resume lama selesai (mis. keluar fullscreen/Mode Foto).
    void Promise.resolve(ctx.resume()).then(() => {
      if (this.ctx === ctx && !this.wantRunning) this.suspend();
    }).catch(() => {});
  }

  dispose() {
    this.wantRunning = false;
    // fetch/decode yang masih berjalan akan melihat this.ctx !== ctx dan batal.
    this.ctx?.close();
    this.ctx = null;
    this.sample = null;
    this.sampleBuffer = null;
    this.rival = null;
    this.rain = null;
  }
}
