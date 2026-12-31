import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio } from '../src/game/audio.js';
import { BikePhysics } from '../src/game/physics.js';
import { createTrack } from '../src/game/track.js';

test('upshift and downshift events include a short, distinct mechanical click over the engine', () => {
  const tones = [];
  const bursts = [];
  const param = () => {
    const calls = [];
    return {
      calls,
      cancelScheduledValues() {},
      setValueAtTime(v) { calls.push(['set', v]); },
      exponentialRampToValueAtTime(v) { calls.push(['ramp', v]); },
      setTargetAtTime() {},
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
  physics.events.length = 0;
  assert.equal(physics.shift(-1, true), true);
  assert.deepEqual(physics.events.map((e) => e.type), ['down']);
  audio.event(physics.events[0]);

  assert.equal(tones.length, 2, 'both gear directions synthesize a pitched transient');
  assert.deepEqual(tones.map((o) => o.type), ['triangle', 'triangle']);
  assert.ok(tones[0].frequency.calls[0][1] > tones[1].frequency.calls[0][1], 'upshift clicks at a higher pitch');
  assert.ok(tones.every((o) => o.stopped - o.started <= 0.11), 'sounds stay short');
  assert.ok(bursts.length >= 5, 'existing quickshifter and downshift exhaust bursts remain');
  for (const tone of tones) {
    tone.onended();
    assert.equal(tone.disconnected, true, 'audio nodes are released');
  }
});
