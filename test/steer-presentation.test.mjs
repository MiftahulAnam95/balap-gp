import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/game/input.js';
import { BikePhysics } from '../src/game/physics.js';
import { stepVisualLean, stepVisualSteer } from '../src/game/steerPresentation.js';
import { SURFACE } from '../src/game/track.js';

const STEP = 1 / 120;
const straight = {
  N: 100, ds: 4, length: 400, corners: [], pit: null,
  k: new Float32Array(100), lineSpeed: new Float32Array(100).fill(40),
  pose(_s, _d, out) { return Object.assign(out, { x: 0, z: 0, heading: 0, i: 0 }); },
  locate(_x, _z, _i, out) { return Object.assign(out, { i: 0, s: 0, d: 0, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 100; },
};

function steerTrace(classId, speed, fps, mode) {
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const input = new Input(() => {}, () => 'running');
  try {
    const p = new BikePhysics(straight, classId);
    p.auto = false;
    p.v = speed;
    p.gear = 3;
    p.rpm = p.gearRpm(3);
    let visual = 0;
    const leanPose = { visualLean: 0, visualLeanVelocity: 0, visualLeanTarget: 0 };
    let frame = 0;
    const trace = [];
    const toggle = (direction, on) => {
      if (mode === 'touch') input.setTouch(direction, on);
      else {
        const event = new Event(on ? 'keydown' : 'keyup', { cancelable: true });
        Object.defineProperties(event, {
          code: { value: direction === 'right' ? 'KeyD' : 'KeyA' },
          repeat: { value: false },
        });
        window.dispatchEvent(event);
      }
    };
    const step = (frames, stage) => {
      for (let i = 0; i < frames; i++) {
        p.step(STEP, input.read());
        p.v = speed; // khusus ukur input/pose, bukan akselerasi dan drag
        frame++;
        if (frame % (120 / fps) !== 0) continue;
        visual = stepVisualSteer(visual, p.steer, 1 / fps);
        const visualLean = stepVisualLean(leanPose, p.lean, 1 / fps);
        const slow = 1 - Math.min(speed / 14, 1);
        const angle = (steer, lean) => -steer * (0.05 + 0.2 * slow) - lean * 0.045;
        trace.push({ stage, frame, steer: p.steer, lean: p.lean, yaw: p.yawRate,
          visual, visualLean, rawAngle: angle(p.steer, p.lean), smoothAngle: angle(visual, visualLean) });
      }
    };
    for (let i = 0; i < 10; i++) {
      toggle('right', true); step(10, 'tap');
      toggle('right', false); step(8, 'tap');
    }
    step(40, 'rest');
    toggle('right', true); step(72, 'hold');
    toggle('right', false); step(60, 'pickup');
    toggle('left', true); step(100, 'reverse');
    toggle('left', false);
    return trace;
  } finally {
    input.dispose();
    globalThis.window = previousWindow;
  }
}

const maxJerk = (samples, field) => Math.max(...samples.slice(2).map((s, i) =>
  Math.abs(s[field] - 2 * samples[i + 1][field] + samples[i][field])));

test('tap-tap keyboard & sentuh punya fisika sama; animasi setang/helm lebih mulus pada 30/60 Hz', () => {
  for (const [classId, speed] of [['motogp', 9], ['moto2', 42], ['moto3', 28]]) {
    const keyboard = steerTrace(classId, speed, 30, 'keyboard');
    const touch = steerTrace(classId, speed, 30, 'touch');
    assert.deepEqual(touch, keyboard, `${classId}: keyboard dan sentuh memberi input/pose yang sama`);
    const taps = keyboard.filter((s) => s.stage === 'tap' && s.frame >= 72);
    const oldJerk = maxJerk(taps, 'rawAngle');
    const smoothJerk = maxJerk(taps, 'smoothAngle');
    assert.ok(oldJerk > 0.005 && smoothJerk < oldJerk * 0.38,
      `${classId}: ketukan pendek tidak menggetarkan setang (${smoothJerk.toFixed(4)} vs ${oldJerk.toFixed(4)})`);
    // Ukur SELURUH pose: pada versi lama setang mulus tetapi motor/rider/kamera
    // tetap menerima lean fisika berbentuk ayunan cepat saat tombol dikocok.
    const oldLeanJerk = maxJerk(taps, 'lean');
    const smoothLeanJerk = maxJerk(taps, 'visualLean');
    assert.ok(oldLeanJerk > 0.002 && smoothLeanJerk < oldLeanJerk * 0.55,
      `${classId}: rebah motor tidak menghentak (${smoothLeanJerk.toFixed(4)} vs ${oldLeanJerk.toFixed(4)})`);
    const hold = keyboard.filter((s) => s.stage === 'hold');
    assert.ok(hold[8].steer > 0.95 && hold[8].visual > 0.9,
      `${classId}: tombol ditahan 0,3 dtk tetap tampak membelok penuh`);
    assert.ok(hold.at(-1).visual > 0.99, `${classId}: setang menyusul belokan panjang`);
    assert.ok(hold[8].visualLean > hold[8].lean * 0.6 &&
      Math.abs(hold.at(-1).visualLean - hold.at(-1).lean) < 0.025,
      `${classId}: ditahan 0,3 dtk sudah rebah dan setelah ~0,6 dtk menyusul penuh`);
    const reverse = keyboard.filter((s) => s.stage === 'reverse');
    assert.ok(reverse.at(-1).visual < -0.98, `${classId}: setang pindah sisi saat chicane`);
    assert.ok(reverse.at(-1).visualLean < -0.15,
      `${classId}: rebah visual juga bisa pindah sisi saat chicane`);
    for (const fps of [60, 120]) {
      const faster = steerTrace(classId, speed, fps, 'keyboard');
      const holdAt300 = faster.find((s) => s.stage === 'hold' && s.frame >= 256);
      assert.ok(Math.abs(hold[8].visual - holdAt300.visual) < 0.035,
        `${classId}: pose belok tahan stabil pada ${fps} fps`);
      assert.ok(Math.abs(hold[8].visualLean - holdAt300.visualLean) < 0.04,
        `${classId}: rebah tidak bergantung refresh rate ${fps} fps`);
      const pulse = faster.filter((s) => s.stage === 'tap' && s.frame >= 72);
      assert.ok(maxJerk(pulse, 'smoothAngle') < maxJerk(pulse, 'rawAngle') * 0.45,
        `${classId}: ketukan tidak tersentak pada ${fps} fps`);
      assert.ok(maxJerk(pulse, 'visualLean') < maxJerk(pulse, 'lean') * 0.7,
        `${classId}: seluruh motor tetap teredam pada ${fps} fps`);
    }
  }
});

test('pose visual bisa snap pada cut/seek replay dan tidak mewarisi gerak antar sesi', () => {
  let visual = 0;
  const pose = { visualLean: 0, visualLeanVelocity: 0, visualLeanTarget: 0 };
  for (let i = 0; i < 40; i++) {
    visual = stepVisualSteer(visual, 1, 1 / 60);
    stepVisualLean(pose, 0.55, 1 / 60);
  }
  assert.ok(visual > 0.99 && pose.visualLean > 0.54);
  assert.equal(stepVisualSteer(visual, -0.8, 0), visual, 'pause tidak menggerakkan setang');
  const paused = { ...pose };
  assert.equal(stepVisualLean(pose, -0.4, 0), pose.visualLean, 'pause tidak menggerakkan motor/kamera');
  assert.deepEqual(pose, paused, 'pause juga tidak mengubah momentum atau target terakhir');
  assert.equal(stepVisualSteer(visual, -0.8, 0, true), -0.8, 'seek langsung ke state setang');
  assert.equal(stepVisualLean(pose, -0.4, 0, true), -0.4, 'seek langsung ke rebah rekaman');
  assert.deepEqual(pose, { visualLean: -0.4, visualLeanVelocity: 0, visualLeanTarget: -0.4 },
    'cut replay menghapus kecepatan sudut lama');
  assert.equal(stepVisualSteer(0, 0, 1 / 60), 0, 'restart tidak menyimpan setang lama');
  const fresh = { visualLean: undefined, visualLeanVelocity: 2, visualLeanTarget: -0.6 };
  assert.equal(stepVisualLean(fresh, 0.2, 0), 0.2, 'sesi baru langsung sesuai fisika');
  assert.deepEqual(fresh, { visualLean: 0.2, visualLeanVelocity: 0, visualLeanTarget: 0.2 });
  let previous = visual;
  for (let i = 0; i < 60; i++) {
    const next = stepVisualSteer(previous, -1, 1 / 60);
    assert.ok(next <= previous && next >= -1, 'ganti sisi kontinu tanpa overshoot');
    previous = next;
    const lastLean = pose.visualLean;
    const nextLean = stepVisualLean(pose, -0.75, 1 / 60);
    assert.ok(nextLean <= lastLean + 1e-12 && nextLean >= -0.75,
      'motor dan kamera pindah sisi tanpa loncatan atau overshoot');
  }
  assert.ok(previous < -0.99 && pose.visualLean < -0.749, 'setang dan rebah tetap tercapai');
});

test('cut replay saat roll masih bergerak tidak membawa kecepatan sudut ke pose berikutnya', () => {
  const pose = { visualLean: 0, visualLeanVelocity: 0, visualLeanTarget: 0 };
  for (let i = 0; i < 16; i++) stepVisualLean(pose, 0.8, 1 / 120);
  assert.ok(pose.visualLeanVelocity > 0.5, 'cut terjadi di tengah gerakan, bukan setelah settle');
  assert.equal(stepVisualLean(pose, -0.6, 0, true), -0.6);
  assert.deepEqual(pose, { visualLean: -0.6, visualLeanVelocity: 0, visualLeanTarget: -0.6 });
  assert.equal(stepVisualLean(pose, -0.6, 1 / 30), -0.6, 'frame berikutnya tidak hanyut');
  assert.equal(pose.visualLeanVelocity, 0);
});
