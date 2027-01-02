import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio } from '../src/game/audio.js';
import { KerbContact } from '../src/game/kerbContact.js';
import { KerbHaptics } from '../src/game/kerbHaptics.js';
import { createTrack, SURFACE } from '../src/game/track.js';

test('kerb haptics only pulse while moving on kerb, with a capped rate and an immediate stop', () => {
  const calls = [];
  const haptics = new KerbHaptics((duration) => calls.push(duration));
  const step = 1 / 120;
  for (let i = 0; i < 60; i++) haptics.update(false, 60, step);
  haptics.update(true, 0, step);
  assert.deepEqual(calls, []);

  haptics.update(true, 35, step);
  assert.equal(calls.length, 1);
  assert.ok(calls[0] >= 35 && calls[0] <= 60, 'pulse is long enough to feel');
  for (let i = 0; i < 12; i++) haptics.update(true, 35, step);
  assert.equal(calls.length, 1, 'no new pulse before 110 ms');
  for (let i = 0; i < 3; i++) haptics.update(true, 35, step);
  assert.equal(calls.length, 2, 'pulse is repeated during contact');

  haptics.update(false, 35, step);
  assert.equal(calls.at(-1), 0, 'ending contact cancels the device vibration');
  const afterExit = calls.length;
  haptics.update(false, 35, step);
  assert.equal(calls.length, afterExit, 'no repeated stop calls off kerb');
  haptics.update(true, 35, step);
  assert.equal(calls.length, afterExit + 1, 're-entry starts a fresh pulse');
  haptics.stop(); // pause / replay / reset
  assert.equal(calls.at(-1), 0);
  haptics.update(true, 2, step);
  assert.equal(calls.at(-1), 0, 'no haptics when nearly stopped on kerb');
});

test('wheel, elbow, and leg trigger only when physically low over a real kerb', () => {
  for (const id of ['tanjung', 'samudra', 'sentul']) {
    const track = createTrack(id);
    const contact = new KerbContact(track);
    const corner = track.corners.find((c) => track.sides[c.dir > 0 ? 1 : 0].kerb[c.apex] > 1);
    const s = corner.apex * track.ds;
    const side = corner.dir;
    const at = (d, y = 0) => ({ ...track.pose(s, d * side), y });
    const empty = () => ({ wheels: [at(6.5), at(6.5)], elbows: [at(6.5, 0.085)], soles: [at(6.5, 0.012)] });
    assert.equal(contact.detect(empty(), corner.apex).active, false, `${id}: asphalt is silent`);

    const elbow = empty();
    elbow.elbows[0] = at(7.4, 0.085);
    assert.deepEqual({ ...contact.detect(elbow, corner.apex) }, { wheel: false, elbow: true, foot: false, active: true });
    elbow.elbows[0].y = 0.3;
    assert.equal(contact.detect(elbow, corner.apex).active, false, 'airborne elbow is silent');

    const foot = empty();
    foot.soles[0] = at(7.4, 0.012);
    assert.deepEqual({ ...contact.detect(foot, corner.apex) }, { wheel: false, elbow: false, foot: true, active: true });
    foot.soles[0].y = 0.16;
    assert.equal(contact.detect(foot, corner.apex).active, false, 'raised foot is silent');
    const knee = { ...empty(), knees: [at(7.4, 0.105)] };
    assert.equal(contact.detect(knee, corner.apex).foot, true, 'knee slider is part of the leg contact');
    knee.knees[0].y = 0.3;
    assert.equal(contact.detect(knee, corner.apex).active, false, 'raised knee is silent');

    const wheel = empty();
    wheel.wheels[0] = at(6.96, -0.004);
    assert.deepEqual({ ...contact.detect(wheel, corner.apex) }, { wheel: true, elbow: false, foot: false, active: true }, 'tyre patch reaches kerb before bike center');
    wheel.wheels[0].y = 0.2;
    assert.equal(contact.detect(wheel, corner.apex).active, false, 'wheel in air is silent');

    const noKerb = track.sides[side > 0 ? 1 : 0].kerb.findIndex((width, i) => width === 0 && track.surfaceAt(i, side * 7.4) !== SURFACE.KERB);
    const bare = { ...track.pose(noKerb * track.ds, side * 7.4), y: 0.012 };
    assert.equal(contact.detect({ wheels: [], elbows: [], soles: [bare] }, noKerb).active, false, 'no kerb painted there');
  }
});

test('left-side kerb also responds to a lowered leg', () => {
  const track = createTrack('tanjung');
  const corner = track.corners.find((c) => c.dir < 0 && track.sides[0].kerb[c.apex] > 1);
  const detector = new KerbContact(track);
  const at = (d, y) => ({ ...track.pose(corner.apex * track.ds, d), y });
  const probes = { wheels: [at(-6.4, 0)], elbows: [], soles: [at(-7.4, 0.012)] };
  assert.equal(detector.detect(probes, corner.apex).foot, true);
  probes.soles[0] = at(-6.4, 0.012);
  assert.equal(detector.detect(probes, corner.apex).active, false);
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
  audio.engDrive = gain();
  audio.engPeak = { ...filter(), gain: param() };
  audio.engGain = gain();
  audio.rumble = { filter: filter(), gain: gain() };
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
  audio.update(p, { kerb: true }); // hanya sol/siku, pusat motor masih di aspal
  const kerbRough = audio.rough.out.gain.value;
  assert.ok(audio.kerbRattle.out.gain.value > 0, 'rattle becomes audible on any kerb contact');
  assert.equal(audio.rough.f.frequency.value, 700, 'kerb shares the bright gravel filter');
  p.surface = SURFACE.GRAVEL;
  audio.update(p, { kerb: false });
  assert.ok(kerbRough >= audio.rough.out.gain.value * 0.9, 'kerb is comparable to gravel volume');
  p.surface = SURFACE.KERB;
  audio.update(p, { kerb: false });
  assert.equal(audio.kerbRattle.out.gain.value, 0, 'no surface sound without actual contact');
  assert.equal(audio.rough.out.gain.value, 0);
  audio.update(p, { silent: true });
  assert.equal(audio.kerbRattle.out.gain.value, 0, 'silent audio state suppresses rattle');
  assert.equal(audio.rumble.gain.gain.value, 0, 'silent replay also suppresses engine body');
  p.v = 2;
  audio.update(p);
  assert.equal(audio.kerbRattle.out.gain.value, 0, 'no rattle when nearly stationary');
});
