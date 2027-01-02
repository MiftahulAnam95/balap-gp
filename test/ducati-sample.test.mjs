import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DUCATI_LOOP_URL, GameAudio } from '../src/game/audio.js';

const wav = readFileSync(new URL('../sound/Ducati/mesin/ducati-engine-loop.wav', import.meta.url));
const state = (rpm, classId = 'motogp') => ({ classId, rpm, throttle: 0.8, wheelspin: 0, v: 35,
  surface: 0, latAccel: 0, slip: 0, brakeF: 0, brakeR: 0, loc: { s: 10 } });
const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; },
  setValueAtTime(v) { this.value = v; }, exponentialRampToValueAtTime(v) { this.value = v; },
  cancelScheduledValues() {} });
const node = () => ({ connects: [], connect(other) { this.connects.push(other); return other; }, start() {}, stop() {} });
class AudioContextMock {
  sampleRate = 8000;
  currentTime = 1;
  destination = node();
  sources = [];
  closed = false;
  createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
  createGain() { return { ...node(), gain: param() }; }
  createBiquadFilter() { return { ...node(), frequency: param(), Q: param(), gain: param() }; }
  createDynamicsCompressor() { return { ...node(), threshold: param(), ratio: param() }; }
  createPeriodicWave() { return {}; }
  createWaveShaper() { return node(); }
  createOscillator() { return { ...node(), frequency: param(), detune: param(), setPeriodicWave() {} }; }
  createBufferSource() {
    const src = { ...node(), playbackRate: param(), loop: false };
    this.sources.push(src);
    return src;
  }
  async decodeAudioData(data) {
    assert.equal(data.byteLength, wav.length);
    return { duration: (wav.length - 44) / 2 / 24000, id: 'ducati-loop' };
  }
  suspend() { return Promise.resolve(); }
  resume() { return Promise.resolve(); }
  close() { this.closed = true; return Promise.resolve(); }
}
const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));

// Loop terpisah dari dua MP3 asli: kecil, tanpa tail senyap dan tidak klik di sambungan.
test('rekaman Ducati menjadi loop mono ringkas dengan sambungan halus', () => {
  assert.match(DUCATI_LOOP_URL, /sound\/Ducati\/mesin\/ducati-engine-loop\.wav$/);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.ok(wav.length > 40000 && wav.length < 60000, 'bukan rekaman 51 detik yang di-loop mentah');
  const first = wav.readInt16LE(44);
  const last = wav.readInt16LE(wav.length - 2);
  assert.ok(Math.abs(first - last) < 500 && Math.max(Math.abs(first), Math.abs(last)) < 1000,
    'fase awal dan akhir bertemu dekat zero-crossing');
});

test('semua kelas, replay, dan motor rival memakai sampel Ducati yang mengikuti RPM/Doppler; mute & silent tetap bekerja', async () => {
  const oldWindow = globalThis.window, oldFetch = globalThis.fetch;
  const fetched = [];
  globalThis.window = { AudioContext: AudioContextMock };
  globalThis.fetch = async (url) => {
    fetched.push(url);
    return { ok: true, arrayBuffer: async () => Uint8Array.from(wav).buffer };
  };
  const audio = new GameAudio('moto3');
  try {
    audio.start();
    const ctx = audio.ctx;
    assert.deepEqual(fetched, [DUCATI_LOOP_URL], 'berkas diminta setelah audio diaktifkan');
    await nextTick();
    const sample = audio.sample;
    assert.equal(sample?.source.loop, true);
    assert.equal(sample.source.buffer, audio.sampleBuffer);
    assert.ok(sample.source.connects.includes(sample.filter), 'sampel tersambung melalui filter');
    assert.ok(sample.gain.connects.includes(audio.cut), 'quickshifter memotong sampel juga');

    for (const id of ['moto3', 'moto2', 'motogp']) {
      audio.setClass(id);
      audio.update(state(4200, id));
      const idle = sample.source.playbackRate.value;
      const idleGain = sample.gain.gain.value;
      audio.update(state(17500, id), { doppler: 1.08, gain: 0.6, external: true });
      assert.ok(sample.source.playbackRate.value > idle * 3.5, `${id}: nada naik mengikuti RPM`);
      assert.ok(idleGain > 0 && sample.gain.gain.value > 0, `${id}: sampel terdengar`);
      assert.equal(sample.source.buffer, audio.sampleBuffer, `${id}: tidak mengunduh ulang`);
    }
    assert.equal(audio.ctx, ctx);
    audio.updateRival(state(10000, 'moto2'), 5, 15);
    assert.equal(audio.rival.sample.source.buffer, audio.sampleBuffer, 'rival berbagi buffer yang sama');
    const nearGain = audio.rival.sample.gain.gain.value;
    const nearPitch = audio.rival.sample.source.playbackRate.value;
    audio.updateRival(state(10000, 'motogp'), 45, -20);
    assert.ok(audio.rival.sample.gain.gain.value < nearGain / 10, 'rival jauh lebih pelan');
    assert.ok(audio.rival.sample.source.playbackRate.value < nearPitch, 'Doppler mendekat/menjauh');
    audio.updateRival(null);
    assert.equal(audio.rival.sample.gain.gain.value, 0);
    audio.update(state(8000), { silent: true });
    assert.equal(sample.gain.gain.value, 0);
    audio.setMuted(true);
    assert.equal(audio.master.gain.value, 0);
    audio.setMuted(false);
    assert.equal(audio.master.gain.value, 0.8);
  } finally {
    audio.dispose();
    assert.equal(audio.ctx, null);
    globalThis.window = oldWindow;
    globalThis.fetch = oldFetch;
  }
});

test('jika fetch gagal atau game ditutup saat decode, suara prosedural tetap tersedia tanpa node sampel bocor', async () => {
  const oldWindow = globalThis.window, oldFetch = globalThis.fetch;
  globalThis.window = { AudioContext: AudioContextMock };
  globalThis.fetch = () => Promise.reject(new Error('offline'));
  const audio = new GameAudio();
  try {
    audio.start();
    await nextTick();
    audio.update(state(12000));
    assert.equal(audio.sample, null);
    assert.ok(audio.engGain.gain.value > 0.05, 'fallback sintetis masih berbunyi');
    let resolveFetch;
    globalThis.fetch = () => new Promise((resolve) => { resolveFetch = resolve; });
    const pending = new GameAudio();
    pending.start();
    const sources = pending.ctx.sources;
    const count = sources.length;
    pending.dispose();
    resolveFetch({ ok: true, arrayBuffer: async () => Uint8Array.from(wav).buffer });
    await nextTick();
    assert.equal(sources.length, count, 'hasil decode usang tidak diputar lagi');
  } finally {
    audio.dispose();
    globalThis.window = oldWindow;
    globalThis.fetch = oldFetch;
  }
});
