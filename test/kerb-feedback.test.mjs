import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio } from '../src/game/audio.js';
import { KerbHaptics } from '../src/game/kerbHaptics.js';
import { SURFACE } from '../src/game/track.js';

test('kerb haptics only pulse while moving on kerb, with a capped rate and an immediate stop', () => {
  const calls = [];
  const haptics = new KerbHaptics((duration) => calls.push(duration));
  const step = 1 / 120;
  for (let i = 0; i < 60; i++) haptics.update(SURFACE.TRACK, 60, step);
  haptics.update(SURFACE.KERB, 0, step);
  assert.deepEqual(calls, []);

  haptics.update(SURFACE.KERB, 35, step);
  assert.equal(calls.length, 1);
  assert.ok(calls[0] >= 12 && calls[0] <= 24);
  for (let i = 0; i < 10; i++) haptics.update(SURFACE.KERB, 35, step);
  assert.equal(calls.length, 1, 'no new pulse before 100 ms');
  for (let i = 0; i < 3; i++) haptics.update(SURFACE.KERB, 35, step);
  assert.equal(calls.length, 2, 'pulse is repeated during contact');

  haptics.update(SURFACE.RUNOFF, 35, step);
  assert.equal(calls.at(-1), 0, 'ending contact cancels the device vibration');
  const afterExit = calls.length;
  haptics.update(SURFACE.GRASS, 35, step);
  assert.equal(calls.length, afterExit, 'no repeated stop calls off kerb');
  haptics.update(SURFACE.KERB, 35, step);
  assert.equal(calls.length, afterExit + 1, 're-entry starts a fresh pulse');
  haptics.stop(); // pause / replay / reset
  assert.equal(calls.at(-1), 0);
  haptics.update(SURFACE.KERB, 3, step);
  assert.equal(calls.at(-1), 0, 'no haptics when nearly stopped on kerb');
});

test('audio rattle is gated by moving kerb contact and silent during replay transitions', () => {
  const audio = new GameAudio();
  const param = () => ({ value: null, setTargetAtTime(v) { this.value = v; } });
  const gain = () => ({ gain: param() });
  const filter = () => ({ frequency: param() });
  const noise = () => ({ out: gain(), f: filter() });
  audio.ctx = { currentTime: 1 };
  audio.osc = [{ frequency: param() }];
  audio.engLP = filter();
  audio.engPeak = filter();
  audio.engGain = gain();
  audio.grit = noise();
  audio.wind = noise();
  audio.windHi = noise();
  audio.tyre = noise();
  audio.squeal = noise();
  audio.brake = noise();
  audio.rough = noise();
  audio.kerbRattle = noise();

  const p = {
    rpm: 9000, throttle: 0.7, wheelspin: 0, v: 32, latAccel: 0,
    slip: 0, brakeF: 0, brakeR: 0, loc: { s: 15 }, surface: SURFACE.TRACK,
  };
  audio.update(p);
  assert.equal(audio.kerbRattle.out.gain.value, 0);
  p.surface = SURFACE.KERB;
  audio.update(p);
  assert.ok(audio.kerbRattle.out.gain.value > 0, 'rattle becomes audible on kerb');
  p.surface = SURFACE.RUNOFF;
  audio.update(p);
  assert.equal(audio.kerbRattle.out.gain.value, 0, 'rattle fades immediately off kerb');
  p.surface = SURFACE.KERB;
  audio.update(p, { silent: true });
  assert.equal(audio.kerbRattle.out.gain.value, 0, 'silent audio state suppresses rattle');
  p.v = 2;
  audio.update(p);
  assert.equal(audio.kerbRattle.out.gain.value, 0, 'no rattle when nearly stationary');
});
