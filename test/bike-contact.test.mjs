import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack, SURFACE } from '../src/game/track.js';
import { BikePhysics } from '../src/game/physics.js';
import { Race } from '../src/game/race.js';
import { bikeOverlap, resolveBikes } from '../src/game/bikeContact.js';

const STEP = 1 / 120;
const RIDERS = ['P', 'A', 'B', 'C', 'D', 'E'].map((id, i) => ({ id, name: `Rider ${id}`, number: i + 1, main: '#000000', accent: '#ffffff' }));
const track = createTrack('sentul');
const run = track.straights.reduce((a, b) => (b.len > a.len ? b : a));
const S0 = run.i0 * track.ds + 40;

function put(p, s, d, v) {
  p.placeAt(s, d);
  p.v = v;
  p.gear = 5;
  p.throttle = 1;
  p.rpm = p.gearRpm(5);
}

/** Pemain gas penuh di trek lurus dengan satu AI di posisi tertentu. */
function duel({ gap, side, steer = 0, v = 60, vAi = v, seconds = 4 }) {
  const race = new Race(track, new BikePhysics(track), { player: RIDERS[0], rivals: RIDERS.slice(1, 2), laps: 3, difficulty: 100, gridPos: 1, seed: 3 });
  while (race.state === 'countdown') race.step(STEP);
  race.clock = 20;
  const [me, ai] = race.riders;
  put(me.physics, S0, 0, v);
  put(ai.physics, S0 + gap, side, vAi);
  for (const r of race.riders) r.prevS = r.physics.loc.s;
  ai.driver.reset();
  const out = { me: me.physics, ai: ai.physics, contacts: 0, deepest: 0, closest: Infinity };
  for (let t = 0; t < seconds; t += STEP) {
    race.step(STEP, { throttle: 1, brake: 0, rearBrake: 0, steer });
    out.contacts += race.events.filter((e) => e.type === 'contact').length;
    race.events.length = 0;
    me.physics.events.length = 0;
    out.deepest = Math.max(out.deepest, bikeOverlap(me.physics, ai.physics)?.depth ?? 0);
    out.closest = Math.min(out.closest, Math.abs(ai.physics.loc.d - me.physics.loc.d));
    if (me.physics.surface !== SURFACE.TRACK) break;
  }
  return out;
}

test('berdekatan dengan AI tidak memperlambat pemain maupun AI', () => {
  const alone = duel({ gap: 300, side: 3 }).me.v;
  for (const gap of [-1.2, 0, 1.2]) {
    for (const side of [0.85, -0.85, 1.5, -1.5]) {
      const r = duel({ gap, side });
      assert.ok(r.me.v > alone - 0.5, `gap ${gap} sisi ${side}: pemain ${r.me.v.toFixed(1)} vs sendirian ${alone.toFixed(1)}`);
      assert.ok(r.ai.v > alone - 1.5, `gap ${gap} sisi ${side}: AI ${r.ai.v.toFixed(1)} vs ${alone.toFixed(1)}`);
    }
  }
});

test('AI yang berdampingan menjaga jarak, tidak tertarik ke pemain', () => {
  for (const side of [1.5, -1.5, 2.2, -2.2]) {
    const r = duel({ gap: 0, side });
    assert.equal(r.contacts, 0, `mulai ${side}: bersentuhan`);
    assert.ok(r.closest > 1, `mulai ${side}: merapat sampai ${r.closest.toFixed(2)} m`);
  }
});

test('menekan AI ke samping atau menabrak buritannya tidak pernah tembus', () => {
  for (const o of [{ gap: 0, side: 1, steer: 0.35 }, { gap: 0, side: -1, steer: -0.35 }, { gap: 0, side: 1, steer: 1 }, { gap: 5, side: 0, v: 70, vAi: 45 }]) {
    const r = duel(o);
    assert.ok(r.contacts > 0, `${JSON.stringify(o)}: skenario harus bersentuhan`);
    assert.ok(r.deepest < 0.03, `${JSON.stringify(o)}: tembus ${(r.deepest * 100).toFixed(1)} cm`);
  }
});

test('senggolan samping mempertahankan laju; tabrakan belakang mempertahankan momentum', () => {
  const a = new BikePhysics(track);
  const b = new BikePhysics(track);
  put(a, S0, 0, 60);
  put(b, S0, 0.7, 58);
  a.course -= 0.05; // mengarah ke b
  assert.ok(resolveBikes(track, a, b) > 0);
  assert.equal(a.v, 60);
  assert.equal(b.v, 58);
  put(a, S0, 0, 60);
  put(b, S0 + 2, 0, 50);
  resolveBikes(track, a, b);
  assert.ok(Math.abs(a.v + b.v - 110) < 1e-6);
  assert.ok(a.v <= b.v + 1e-6, 'yang di belakang tidak lagi mendekat');
});

test('ruang yang dibutuhkan mengikuti sudut rebah', () => {
  const a = new BikePhysics(track);
  const b = new BikePhysics(track);
  put(a, S0, 0, 40);
  put(b, S0, 1.1, 40);
  assert.equal(bikeOverlap(a, b), null, 'tegak: 1,1 m cukup');
  a.lean = 0.9;
  assert.ok(bikeOverlap(a, b), 'badan yang rebah ke arah lawan harus terdeteksi');
});

test('rombongan enam motor tidak pernah saling tembus sepanjang balapan', () => {
  for (const id of ['tanjung', 'samudra']) {
    const t = createTrack(id);
    const race = new Race(t, new BikePhysics(t), { player: RIDERS[0], rivals: RIDERS.slice(1), laps: 2, difficulty: 60, gridPos: 6, seed: 5, autoPlayer: 85 });
    let deepest = 0;
    for (let time = 0; !race.done && time < 600; time += STEP) {
      race.step(STEP);
      race.events.length = 0;
      race.player.physics.events.length = 0;
      for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) deepest = Math.max(deepest, bikeOverlap(race.riders[i].physics, race.riders[j].physics)?.depth ?? 0);
    }
    assert.ok(race.done);
    assert.ok(deepest < 0.05, `${id}: tembus ${(deepest * 100).toFixed(1)} cm`);
  }
});

test('motor yang bertumpuk (mis. setelah reset posisi) selalu terpisah, termasuk saat rebah', () => {
  for (const [la, lb] of [[0, 0], [0.9, 0.9], [-0.9, -0.9], [0.6, -0.6], [-0.6, 0.6], [1.1, 0]]) {
    for (const side of [0.05, 0.3, 0.5, 0.7, -0.3, -0.6]) {
      for (const gap of [0, 0.8, -0.8]) {
        const a = new BikePhysics(track);
        const b = new BikePhysics(track);
        put(a, S0, 0, 50);
        put(b, S0 + gap, side, 50);
        a.lean = la;
        b.lean = lb;
        for (let k = 0; k < 60; k++) resolveBikes(track, a, b);
        const label = `rebah ${la}/${lb} sisi ${side} gap ${gap}`;
        assert.equal(bikeOverlap(a, b), null, label);
        assert.equal(Math.sign(b.loc.d - a.loc.d), Math.sign(side), `${label}: tidak bertukar sisi`);
      }
    }
  }
});
