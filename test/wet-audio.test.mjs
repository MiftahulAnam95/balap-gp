import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio } from '../src/game/audio.js';

const param = () => ({
  value: 0,
  setTargetAtTime(value) { this.value = value; },
});
const node = () => ({ connect(other) { return other; }, start() {}, stop() {} });

class AudioContextMock {
  sampleRate = 8000;
  currentTime = 2;
  destination = node();
  sources = 0;
  suspended = false;
  closed = false;
  createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
  createBufferSource() { this.sources++; return node(); }
  createPeriodicWave() { return {}; }
  createGain() { return { ...node(), gain: param() }; }
  createOscillator() { return { ...node(), frequency: param(), detune: param(), setPeriodicWave() {} }; }
  createDynamicsCompressor() { return { ...node(), threshold: param(), ratio: param() }; }
  createBiquadFilter() { return { ...node(), frequency: param(), Q: param(), gain: param() }; }
  createWaveShaper() { return node(); }
  suspend() { this.suspended = true; }
  resume() { this.suspended = false; }
  close() { this.closed = true; }
}

const state = { rpm: 12000, throttle: 0.5, wheelspin: 0, v: 0,
  surface: 0, latAccel: 0, slip: 0, brakeF: 0, brakeR: 0, loc: { s: 10 } };

test('hujan dua lapis hanya dibuat untuk Wet Race, terdengar bahkan saat grid diam lalu mengikuti kecepatan/replay', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { AudioContext: AudioContextMock };
  const audio = new GameAudio();
  try {
    audio.start();
    const ctx = audio.ctx;
    const drySources = ctx.sources;
    assert.equal(audio.rain, null, 'kondisi kering tidak mengalokasikan noise hujan');
    audio.update(state);
    audio.setCondition('wet');
    assert.equal(ctx.sources, drySources + 2, 'wash rendah dan patter tetesan hanya sekali dibuat');
    assert.equal(audio.rain.wash.f.type, 'lowpass');
    assert.equal(audio.rain.patter.f.type, 'bandpass');
    audio.update(state);
    const idleWash = audio.rain.wash.out.gain.value;
    const idlePatter = audio.rain.patter.out.gain.value;
    assert.ok(idleWash > 0.05 && idlePatter > 0.05, 'hujan terdengar sejak grid start');
    audio.update({ ...state, v: 60 });
    const chaseWash = audio.rain.wash.out.gain.value;
    const chasePatter = audio.rain.patter.out.gain.value;
    assert.ok(chaseWash > idleWash && chasePatter > idlePatter, 'laju menambah deru dan tetesan');
    audio.update({ ...state, v: 60 }, { external: true });
    assert.ok(audio.rain.wash.out.gain.value > chaseWash, 'kamera TV menangkap ambience lebih luas');
    assert.ok(audio.rain.patter.out.gain.value < chasePatter, 'tetesan dekat lebih terdengar dari motor');
    audio.update(state, { silent: true });
    assert.equal(audio.rain.wash.out.gain.value, 0);
    assert.equal(audio.rain.patter.out.gain.value, 0);
    audio.update(state);
    audio.setMuted(true);
    assert.equal(audio.master.gain.value, 0, 'mute global juga membungkam hujan');
    audio.suspend();
    assert.equal(ctx.suspended, true, 'jeda balapan menghentikan seluruh bus audio');
    audio.resume();
    assert.equal(ctx.suspended, false);
    audio.setCondition('day');
    assert.equal(audio.rain.wash.out.gain.value, 0, 'cuaca normal memadamkan hujan');
    assert.equal(audio.rain.patter.out.gain.value, 0);
    audio.setCondition('afternoon');
    audio.setCondition('wet');
    assert.equal(ctx.sources, drySources + 2, 'balapan berikutnya memakai sumber yang sama');
    audio.dispose();
    assert.ok(ctx.closed && audio.rain === null);
  } finally {
    audio.dispose();
    globalThis.window = previousWindow;
  }
});

test('jeda lalu Replay TV cepat tidak membuat audio hujan tertinggal suspended (dan sebaliknya)', async () => {
  class DelayedAudioContext extends AudioContextMock {
    state = 'running';
    requests = [];
    transition(type) {
      return new Promise((resolve) => {
        this.requests.push({ type, settle: () => {
          this.state = type === 'suspend' ? 'suspended' : 'running';
          resolve();
        } });
      });
    }
    suspend() { return this.transition('suspend'); }
    resume() { return this.transition('resume'); }
  }
  const previousWindow = globalThis.window;
  globalThis.window = { AudioContext: DelayedAudioContext };
  const audio = new GameAudio();
  try {
    audio.start();
    audio.setCondition('wet');
    const ctx = audio.ctx;
    audio.suspend(); // game.pause() selesai belakangan
    audio.start(); // Game.enterReplay() memanggil start dan resume
    audio.resume();
    assert.deepEqual(ctx.requests.map(({ type }) => type), ['suspend', 'resume', 'resume']);
    ctx.requests[1].settle();
    ctx.requests[2].settle();
    await Promise.resolve();
    ctx.requests[0].settle(); // suspend lama menyusul, harus re-resume
    await Promise.resolve();
    assert.equal(ctx.requests[3].type, 'resume');
    ctx.requests[3].settle();
    assert.equal(ctx.state, 'running');

    audio.resume();
    audio.suspend(); // beralih ke foto saat resume Replay masih pending
    ctx.requests[5].settle();
    ctx.requests[4].settle();
    await Promise.resolve();
    assert.equal(ctx.requests[6].type, 'suspend');
    ctx.requests[6].settle();
    assert.equal(ctx.state, 'suspended');

    audio.resume();
    audio.suspend();
    ctx.requests[8].settle();
    ctx.requests[7].settle(); // resume lama meninggalkan context running
    await Promise.resolve();
    assert.equal(ctx.requests[9].type, 'suspend');
    audio.resume(); // sebelum suspend korektif selesai, user melanjutkan lagi
    ctx.requests[10].settle();
    ctx.requests[9].settle();
    await Promise.resolve();
    assert.equal(ctx.requests[11].type, 'resume', 'koreksi pun menghormati keputusan terakhir');
    ctx.requests[11].settle();
    assert.equal(ctx.state, 'running');
  } finally {
    audio.dispose();
    globalThis.window = previousWindow;
  }
});

test('Wet Race yang dipilih sebelum audio aktif menyiapkan hujan ketika pemain mengetuk Mulai', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { AudioContext: AudioContextMock };
  const audio = new GameAudio('moto2');
  try {
    audio.setCondition('wet');
    assert.equal(audio.ctx, null, 'tanpa ketukan pengguna AudioContext belum dibuat');
    audio.start();
    assert.ok(audio.rain?.wash && audio.rain.patter);
    audio.update(state);
    assert.ok(audio.rain.wash.out.gain.value > 0);
  } finally {
    audio.dispose();
    globalThis.window = previousWindow;
  }
});
