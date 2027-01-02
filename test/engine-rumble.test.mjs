import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio } from '../src/game/audio.js';

const param = (value = 0) => ({ value, calls: [],
  setTargetAtTime(v, time) { this.calls.push(['target', v, time]); this.value = v; },
  setValueAtTime(v, time) { this.calls.push(['set', v, time]); this.value = v; },
  cancelScheduledValues() {} });
const node = () => ({ links: [], connect(next) { this.links.push(next); return next; }, start() {}, stop() {} });
class AudioContextMock {
  sampleRate = 8000;
  currentTime = 1;
  destination = node();
  shapers = [];
  oscillators = [];
  sources = [];
  closed = false;
  createBuffer(_channels, size) { return { getChannelData: () => new Float32Array(size) }; }
  createPeriodicWave() { return {}; }
  createGain() { return { ...node(), gain: param(1) }; }
  createBiquadFilter() { return { ...node(), frequency: param(), Q: param(), gain: param() }; }
  createDynamicsCompressor() { return { ...node(), threshold: param(), ratio: param() }; }
  createWaveShaper() { const shaper = node(); this.shapers.push(shaper); return shaper; }
  createOscillator() {
    const osc = { ...node(), frequency: param(), detune: param(), setPeriodicWave() {} };
    this.oscillators.push(osc);
    return osc;
  }
  createBufferSource() { const src = node(); this.sources.push(src); return src; }
  close() { this.closed = true; }
}
const state = (rpm, throttle = 0) => ({ rpm, throttle, wheelspin: 0, v: 20,
  surface: 0, latAccel: 0, slip: 0, brakeF: 0, brakeR: 0, loc: { s: 10 } });

test('getaran mesin mengambil mid-bass dari synth asli, ikut gas/RPM/kelas, dan dipotong quickshifter', () => {
  const oldWindow = globalThis.window;
  globalThis.window = { AudioContext: AudioContextMock };
  const audio = new GameAudio('motogp');
  try {
    audio.start();
    const ctx = audio.ctx;
    assert.equal(ctx.oscillators.length, 3, 'tanpa oscillator tambahan yang berpotensi berdengung tidak selaras');
    assert.equal(ctx.sources.length, 8, 'tanpa loop sampel atau unduhan rekaman');
    assert.equal(audio.rumble.filter.type, 'bandpass');
    assert.equal(audio.rumble.filter.Q.value, 0.7, 'bukan resonansi sempit yang bersiul');
    assert.ok(ctx.shapers[0].links.includes(audio.rumble.filter), 'denyut berasal dari suara mesin yang sama');
    assert.ok(audio.rumble.filter.links.includes(audio.rumble.gain));
    assert.ok(audio.rumble.gain.links.includes(audio.cut), 'quickshifter memotong bass dan suara utama bersamaan');
    assert.ok(audio.engDrive.links.includes(ctx.shapers[0]), 'beban mesin melewati shaper lama, bukan voice tambahan');

    audio.update(state(4200));
    const idle = { hz: audio.rumble.filter.frequency.value, gain: audio.rumble.gain.gain.value,
      drive: audio.engDrive.gain.value, grit: audio.grit.out.gain.value, peak: audio.engPeak.gain.value };
    audio.update(state(17500, 1));
    const accelerating = { hz: audio.rumble.filter.frequency.value, gain: audio.rumble.gain.gain.value,
      drive: audio.engDrive.gain.value, grit: audio.grit.out.gain.value, peak: audio.engPeak.gain.value };
    assert.ok(idle.hz === 140 && accelerating.hz <= 480 && accelerating.hz > idle.hz);
    assert.ok(idle.gain > 0.085 && idle.grit < 0.1 && idle.drive === 1 &&
      accelerating.drive > 1.28 && accelerating.drive < 1.35 &&
      accelerating.grit > idle.grit * 5 && accelerating.peak > idle.peak + 1.5,
      'idle mengutamakan denyut; beban meningkatkan grit dan harmonik secara halus');
    assert.ok(idle.gain > 0 && accelerating.gain > idle.gain * 1.8 &&
      accelerating.gain < audio.engGain.gain.value,
      'idle punya denyut nyata; gas menambah bobot tanpa mengalahkan main engine');
    audio.update(state(12000, 0.7));
    const gpGain = audio.rumble.gain.gain.value;
    const gpHz = audio.rumble.filter.frequency.value;
    audio.update(state(12000, 0.7), { doppler: 1.2, gain: 0.5, external: true });
    assert.ok(Math.abs(audio.rumble.filter.frequency.value - gpHz * 1.2) < 1e-9);
    assert.ok(Math.abs(audio.rumble.gain.gain.value - gpGain * 0.5) < 1e-9,
      'kamera/replay mengikuti Doppler dan attenuasi, bukan loop statis');
    audio.update(state(12000, 0.7));

    audio.setClass('moto2');
    audio.update(state(12000, 0.7));
    const moto2Gain = audio.rumble.gain.gain.value;
    const moto2Hz = audio.rumble.filter.frequency.value;
    audio.update(state(4200));
    assert.equal(audio.rumble.filter.frequency.value, 110,
      'triple idle menonjolkan harmonik ketiga, bukan low-end V4');
    audio.setClass('moto3');
    audio.update(state(4200));
    assert.equal(audio.rumble.filter.frequency.value, 110,
      'single idle menjaga harmonik rendah tanpa sub-bass yang tidak terdengar di HP');
    audio.update(state(12000, 0.7));
    assert.ok(gpGain > moto2Gain && moto2Gain > audio.rumble.gain.gain.value,
      'Moto2 dan Moto3 tetap berbeda, tidak diberi karakter Ducati yang sama');
    assert.ok(moto2Hz > audio.rumble.filter.frequency.value,
      'Moto2 triple menonjolkan denyut ketiga, Moto3 single menjaga body lebih rendah');
    assert.equal(ctx.oscillators.length, 3, 'ganti kelas tidak membangun ulang mesin');
    assert.equal(audio.cut.gain.value, 1);
    audio.gearClick = () => {};
    audio.burst = () => {};
    audio.event({ type: 'up' });
    assert.ok(audio.cut.gain.calls.some(([kind, v]) => kind === 'set' && v === 0.12),
      'quickshifter meredam suara utama dan rumble melalui cut yang sama');
    audio.update(state(12000, 0.7), { silent: true });
    assert.equal(audio.engGain.gain.value, 0);
    assert.equal(audio.rumble.gain.gain.value, 0, 'silent juga membungkam body');
    audio.update(state(12000, 0.7));
    assert.ok(audio.rumble.gain.gain.value > 0, 'body kembali ketika replay dilanjutkan');
    audio.setMuted(true);
    assert.equal(audio.master.gain.value, 0);
    audio.setMuted(false);
    assert.equal(audio.master.gain.value, 0.8);
  } finally {
    audio.dispose();
    globalThis.window = oldWindow;
  }
});

test('body rival dekat ikut RPM/Doppler, jauh memudar, dan mati ketika tidak ada lawan', () => {
  const oldWindow = globalThis.window;
  globalThis.window = { AudioContext: AudioContextMock };
  const audio = new GameAudio('motogp');
  try {
    audio.start();
    audio.updateRival({ ...state(10000, 0.8), classId: 'moto2' }, 5, 20);
    const { rival } = audio;
    assert.equal(rival.rumble.filter.type, 'bandpass');
    assert.ok(rival.lp.links.includes(rival.rumble.filter));
    assert.ok(rival.rumble.filter.links.includes(rival.rumble.gain));
    assert.ok(rival.rumble.gain.links.includes(audio.master));
    assert.equal(audio.ctx.oscillators.length, 5, 'rival tetap satu voice dari dua oscillator');
    const near = rival.rumble.gain.gain.value;
    const approaching = rival.rumble.filter.frequency.value;
    audio.updateRival({ ...state(10000, 0.8), classId: 'moto2' }, 45, -20);
    assert.ok(rival.rumble.gain.gain.value < near / 10, 'rival jauh tidak mendominasi bass pemain');
    assert.ok(rival.rumble.filter.frequency.value < approaching, 'Doppler mengikuti arah relatif');
    audio.updateRival(null);
    assert.equal(rival.gain.gain.value, 0);
    assert.equal(rival.rumble.gain.gain.value, 0, 'rival hilang tidak meninggalkan dengung');
  } finally {
    audio.dispose();
    globalThis.window = oldWindow;
  }
});
