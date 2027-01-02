import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GameAudio } from '../src/game/audio.js';
import { BikePhysics } from '../src/game/physics.js';
import { createTrack } from '../src/game/track.js';

test('upshift clicks; downshift is a short mechanical clack without a falling-pitch whistle or layered explosions', () => {
  const tones = [];
  const bursts = [];
  const param = () => {
    const calls = [];
    return {
      calls,
      cancelScheduledValues(t) { calls.push(['cancel', t]); },
      setValueAtTime(v, t) { calls.push(['set', v, t]); },
      exponentialRampToValueAtTime(v, t) { calls.push(['ramp', v, t]); },
      setTargetAtTime(v, t, tau) { calls.push(['target', v, t, tau]); },
    };
  };
  const audio = new GameAudio();
  audio.ctx = {
    currentTime: 3,
    createOscillator() {
      const tone = { frequency: param(), connect(next) { return next; }, start(t) { this.started = t; }, stop(t) { this.stopped = t; }, disconnect() { this.disconnected = true; } };
      tones.push(tone);
      return tone;
    },
    createGain() { return { gain: param(), connect(next) { return next; }, disconnect() {} }; },
  };
  audio.master = {};
  audio.cut = { gain: param() };
  audio.burst = (...args) => bursts.push(args);

  const physics = new BikePhysics(createTrack('tanjung'));
  assert.equal(physics.shift(1, true), true);
  assert.deepEqual(physics.events.map((e) => e.type), ['up']);
  audio.event(physics.events[0]);
  const upBursts = bursts.length;
  physics.events.length = 0;
  assert.equal(physics.shift(-1, true), true);
  assert.deepEqual(physics.events.map((e) => e.type), ['down']);
  audio.event(physics.events[0]);

  assert.equal(tones.length, 1, 'upshift keeps its audible tone; downshift has no pitch-sweeping oscillator');
  assert.equal(tones[0].type, 'triangle');
  assert.ok(tones[0].stopped - tones[0].started <= 0.11);
  assert.equal(upBursts, 2, 'upshift quickshifter remains unchanged');
  assert.equal(bursts.length - upBursts, 2, 'only a click and a single low exhaust thump on downshift');
  const [click, exhaust] = bursts.slice(upBursts);
  assert.ok(click[0] <= 1000 && click[3] <= 0.04, 'clack is short and has no high whistle');
  assert.equal(exhaust[4], 'lowpass');
  assert.ok(exhaust[2] < 0.2 && exhaust[3] < 0.1, 'the engine stays louder than the exhaust transient');
  const downGain = audio.cut.gain.calls.slice(-3);
  assert.deepEqual(downGain.map(([name]) => name), ['cancel', 'set', 'target']);
  assert.equal(downGain[2][1], 1, 'rev-match returns to normal volume instead of overshooting');
  tones[0].onended();
  assert.equal(tones[0].disconnected, true, 'audio nodes are released');
});

test('timbre V4 MotoGP, triple Moto2 dan single Moto3 berbeda di gameplay, replay, serta rival', () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  const source = readFileSync(new URL('../src/game/audio.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /ducati-engine-loop|loadEngineSample|createEngineSample/,
    'berkas loop gagal uji dengar tidak dihubungkan lagi ke game');
  const requests = [];
  globalThis.fetch = (...args) => { requests.push(args); throw new Error('Audio should not fetch a sample'); };
  const oscillators = [];
  const sources = [];
  const param = () => ({
    value: 0,
    setTargetAtTime(value) { this.value = value; },
  });
  const node = () => ({ connect(other) { return other; }, start() {}, stop() {} });
  class AudioContextMock {
    sampleRate = 8000;
    currentTime = 2;
    destination = node();
    closed = false;
    createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
    createPeriodicWave(re, im) { return { re: [...re], im: [...im] }; }
    createGain() { return { ...node(), gain: param() }; }
    createOscillator() {
      const osc = { ...node(), frequency: param(), detune: param(), setPeriodicWave(wave) { this.wave = wave; } };
      oscillators.push(osc);
      return osc;
    }
    createDynamicsCompressor() { return { ...node(), threshold: param(), ratio: param() }; }
    createBufferSource() { const src = node(); sources.push(src); return src; }
    createBiquadFilter() { return { ...node(), frequency: param(), Q: param(), gain: param() }; }
    createWaveShaper() { return node(); }
    close() { this.closed = true; }
  }
  globalThis.window = { AudioContext: AudioContextMock };
  const audio = new GameAudio('moto3');
  try {
    audio.start();
    assert.equal(requests.length, 0, 'tidak mengunduh rekaman Ducati saat audio dimulai');
    assert.equal(sources.length, 8, 'hanya sumber noise prosedural lama, tanpa buffer mesin loop');
    assert.equal(audio.sample, undefined, 'tidak ada sample player tersembunyi');
    const ctx = audio.ctx;
    const { moto3, moto2, motogp } = audio.waves;
    assert.notEqual(moto3, motogp);
    assert.notEqual(moto2, motogp);
    assert.notEqual(moto2, moto3);
    const harmonic = (wave, n) => Math.hypot(wave.re[n], wave.im[n]);
    assert.ok(harmonic(motogp, 4) > harmonic(motogp, 1) * 3, 'V4 kuat pada empat pengapian');
    assert.ok(harmonic(moto2, 3) > harmonic(moto2, 1) * 4 && harmonic(moto2, 3) > harmonic(moto2, 4) * 2,
      'Triumph triple kuat pada pengapian ketiga, bukan V4 atau single');
    assert.ok(harmonic(moto3, 1) > harmonic(moto3, 4) * 3, 'single bersuara berbeda pada siklus satu silinder');
    assert.ok(audio.osc.every((osc) => osc.wave === moto3), 'Moto3 sebelum start langsung memilih suara single');
    assert.equal(audio.engPeak.gain.value, 3.5);

    const state = { rpm: 14000, throttle: 0.75, wheelspin: 0, v: 40,
      surface: 0, latAccel: 0, slip: 0, brakeF: 0, brakeR: 0, loc: { s: 120 } };
    audio.update(state);
    const moto3Peak = audio.engPeak.frequency.value;
    audio.setClass('motogp'); // sama dengan mengganti kelas di menu / fokus replay
    assert.equal(audio.ctx, ctx, 'AudioContext tetap hidup');
    assert.equal(audio.osc.length, 3, 'tidak menambah voice mesin saat ganti kelas');
    assert.ok(audio.osc.every((osc) => osc.wave === motogp));
    assert.equal(audio.engPeak.gain.value, 6);
    audio.update(state);
    const gpPeak = audio.engPeak.frequency.value;
    const fullGain = (0.085 + 0.1 * (14000 / 18000)) * (0.45 + 0.55 * 0.75);
    assert.ok(Math.abs(audio.engGain.gain.value - fullGain) < 1e-12,
      'volume sintesis MotoGP pulih penuh, bukan 20% saat sampel tersedia');
    assert.ok(moto3Peak > gpPeak * 1.3, 'Moto3 lebih tipis/nyaring; MotoGP tetap menggeram');
    audio.setClass('moto2');
    assert.ok(audio.osc.every((osc) => osc.wave === moto2));
    assert.equal(audio.engPeak.gain.value, 4.5);
    audio.update(state);
    assert.ok(audio.engPeak.frequency.value > gpPeak && audio.engPeak.frequency.value < moto3Peak,
      'resonansi triple berada di antara V4 dan single');

    audio.updateRival({ ...state, classId: 'moto3' }, 5);
    assert.equal(audio.rival.classId, 'moto3');
    assert.ok(audio.rival.osc.every((osc) => osc.wave === moto3));
    assert.equal(oscillators.length, 5, 'hanya satu pasangan oscillator rival');
    audio.updateRival({ ...state, classId: 'moto2' }, 5);
    assert.equal(audio.rival.classId, 'moto2');
    assert.ok(audio.rival.osc.every((osc) => osc.wave === moto2));
    audio.updateRival({ ...state, classId: 'motogp' }, 5);
    assert.equal(audio.rival.classId, 'motogp');
    assert.ok(audio.rival.osc.every((osc) => osc.wave === motogp));
    assert.equal(oscillators.length, 5, 'rival memakai ulang voice yang sama');
    audio.setClass('moto3');
    assert.ok(audio.osc.every((osc) => osc.wave === moto3), 'kembali ke Moto3 saat motor kelas itu difokuskan');
    audio.updateRival(null);
    assert.equal(audio.rival.gain.gain.value, 0);
    assert.equal(sources.length, 8, 'rival tetap satu voice oscillator, tanpa sample player');
    assert.equal(requests.length, 0, 'replay/rival tidak mengunduh MP3 atau WAV');
  } finally {
    audio.dispose();
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});
