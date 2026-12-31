import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../src/game/track.js';
import { BikePhysics } from '../src/game/physics.js';

const DT = 1 / 120;
const scenarios = [
  { id: 'sentul', i: 1035, side: -1, approach: 0.65, speed: 8 },
  { id: 'samudra', i: 1184, side: -1, approach: 0.25, speed: 28 },
];

test('batas tabrakan mengikuti dinding antarsampel, bukan meloncat di setiap indeks', () => {
  for (const { id, i, side } of scenarios) {
    const track = createTrack(id);
    const walls = track.sides[side < 0 ? 0 : 1].collisionWall;
    const midpoint = (i + 0.5) * track.ds;
    const expected = (walls[i] + walls[(i + 1) % track.N]) * 0.5;
    assert.ok(Math.abs(walls[i] - walls[i + 1]) > 0.5, `${id}: ruas cukup miring untuk mengetes interpolasi`);
    assert.ok(Math.abs(track.wallAt(i, side, midpoint) - expected) < 1e-5, `${id}: batas selaras dengan permukaan wall`);
  }
});

test('motor yang menyilang wall di Sentul dan Samudra tidak teleport saat bergeser ke sampel berikutnya', () => {
  for (const { id, i, side, approach, speed } of scenarios) {
    const track = createTrack(id);
    const width = track.sides[side < 0 ? 0 : 1].collisionWall[i];
    const distance = i * track.ds;
    const d = side * (width - 0.77);
    const pose = track.pose(distance, d);
    const p = new BikePhysics(track);
    p.placeAt(distance, d);
    p.course = pose.heading - side * approach;
    p.v = speed;
    let worstExtra = 0;
    let contacts = 0;
    let moved = 0;
    for (let tick = 0; tick < 270; tick++) {
      const x = p.x, z = p.z, before = p.v;
      p.step(DT, { throttle: 0.35, brake: 0, rearBrake: 0, steer: side * 0.8 });
      const step = Math.hypot(p.x - x, p.z - z);
      moved += step;
      // Satu langkah sejajar tembok boleh mencakup kecepatan motor ditambah
      // koreksi kontak kecil, tetapi tidak lompatan 1-2 m akibat indeks baru.
      worstExtra = Math.max(worstExtra, step - before * DT);
      if (p.wallTouch) contacts++;
      const gap = track.nearestWall(p.x, p.z, side, p.loc.i, {}).gap;
      assert.ok(gap >= 0.74, `${id} tick ${tick}: motor menembus ruas wall (${gap.toFixed(3)} m)`);
    }
    assert.ok(contacts > 40 && moved > 2, `${id}: motor benar-benar menyilang dan menyusuri wall`);
    assert.ok(worstExtra < 0.3, `${id}: koreksi wall meloncat ${worstExtra.toFixed(3)} m dalam satu tick`);
  }
});
