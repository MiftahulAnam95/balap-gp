import test from 'node:test';
import assert from 'node:assert/strict';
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
