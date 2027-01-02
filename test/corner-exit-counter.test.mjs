import test from 'node:test';
import assert from 'node:assert/strict';
import { cornerExitTuckFactor, exitArmCounterRoll, stepCornerHang, stepExitCounterRotation } from '../src/game/riderPose.js';

const smooth = (t, a, b) => {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const sample = (trace, t) => trace.find((s) => s.t >= t - 1e-7);
function exitTrace(fps, side = 1, speed = 40, throttle = .95, brake = 0, accel = 4, yaw = .3) {
  const dt = 1 / fps;
  const pose = { hang: 0, hangVelocity: 0, hangLean: 0, exitHang: 0,
    upperHang: 0, upperVelocity: 0, kneeHang: 0, kneeVelocity: 0 };
  stepCornerHang(pose, side * .88, throttle, brake, 0, true);
  stepExitCounterRotation(pose, { lean: side * .88 }, 0, true);
  const trace = [];
  for (let i = 1; i <= 2.4 * fps; i++) {
    const t = i * dt;
    const lean = side * .88 * (1 - smooth(t, .18, 1.05));
    const previous = side * .88 * (1 - smooth(t - dt, .18, 1.05));
    const state = { lean, leanRate: (lean - previous) / dt,
      speed, steer: 0, throttle, brake, accel, yawRate: side * yaw * Math.abs(lean) / .88 };
    stepCornerHang(pose, state.lean, throttle, brake, dt, false, state);
    stepExitCounterRotation(pose, state, dt);
    trace.push({ t, lean, hip: pose.hang, upper: pose.upperHang, exit: pose.exitHang,
      pickup: pose.exitPickup, counter: pose.exitCounter,
      tuckFactor: cornerExitTuckFactor(lean / 1.05, pose.hang, pose.upperHang, pose.exitHang, brake) });
  }
  return trace;
}

for (const fps of [30, 60, 120]) {
  test(`exit ${fps} Hz: pickup → rotasi berlawanan → stabil tanpa snap / over-rotation`, () => {
    const trace = exitTrace(fps);
    const peakPickup = trace.reduce((a, b) => a.pickup > b.pickup ? a : b);
    const peakCounter = trace.reduce((a, b) => a.counter > b.counter ? a : b);
    assert.ok(peakPickup.pickup > .2 && peakPickup.t < peakCounter.t,
      'motor mulai pickup ketika pinggul masih di dalam sebelum bahu melawan');
    assert.ok(peakCounter.counter > .125 && peakCounter.counter < .18,
      'counter-rotation lebih besar daripada pose exit lama tetapi tetap dibatasi');
    assert.ok(sample(trace, .8).hip > sample(trace, .8).lean / 1.05,
      'pelvis masih hang-off saat motor hampir tegak');
    assert.ok(sample(trace, 1.05).counter > .085 && Math.abs(sample(trace, 1.05).pickup) < .07,
      'bahu masih counter-rotate setelah motor selesai pickup');
    assert.ok(sample(trace, 1.4).counter > .017 && sample(trace, 1.65).counter < .015,
      'counter-rotation bertahan sedikit lebih lama lalu lepas tanpa menahan motor');
    assert.ok(Math.abs(sample(trace, 2.4).counter) < .002 && Math.abs(sample(trace, 2.4).pickup) < .002,
      'bahu/kepala stabil kembali di lurus');
    for (let i = 1; i < trace.length; i++) {
      assert.ok(Math.abs(trace[i].counter - trace[i - 1].counter) < .9 / fps,
        'sudut antar-frame dibatasi');
      assert.ok(Math.abs(trace[i].pickup) <= 1 && Math.abs(trace[i].counter) <= .19);
    }
    const otherSide = exitTrace(fps, -1);
    for (let i = 0; i < trace.length; i++) {
      assert.ok(Math.abs(trace[i].counter + otherSide[i].counter) < 1e-7,
        'corner exit kiri/kanan simetris');
    }
  });
}

test('bahu tangan luar pulih saat pickup kedua arah, lalu melepas koreksi sebelum lurus/chicane', () => {
  for (const fps of [30, 60, 120]) {
    const right = exitTrace(fps, 1), left = exitTrace(fps, -1);
    const mid = sample(right, .8), late = sample(right, 1.05);
    assert.ok(mid.pickup > .65 && exitArmCounterRoll(mid.pickup, mid.counter) > .14,
      `${fps} Hz: bahu luar maju menuju grip ketika motor mulai pickup`);
    assert.ok(Math.abs(late.pickup) < .1 && late.counter > .085
      && exitArmCounterRoll(late.pickup, late.counter) === 0,
    `${fps} Hz: tubuh tidak terus terguling ketika counter masih tertinggal di lurus`);
    for (let i = 0; i < right.length; i++) {
      const a = exitArmCounterRoll(right[i].pickup, right[i].counter);
      const b = exitArmCounterRoll(left[i].pickup, left[i].counter);
      assert.ok(Math.abs(a + b) < 1e-8, 'koreksi kanan/kiri sama besar dan berlawanan tanda');
      assert.ok(Math.abs(a) <= Math.abs(right[i].counter) * 1.2 + 1e-9,
        'tidak menambah roll bila tak ada counter rotation');
      if (i) assert.ok(Math.abs(a - exitArmCounterRoll(right[i - 1].pickup, right[i - 1].counter)) < 1.8 / fps,
        'koreksi bahu berlangsung kontinu antar frame');
    }
  }
  assert.ok(exitArmCounterRoll(-.8, .1) === 0, 'pickup kiri tidak meneruskan koreksi bahu kanan');
  assert.ok(exitArmCounterRoll(.8, -.1) === 0, 'pickup kanan tidak meneruskan koreksi bahu kiri');
  assert.equal(exitArmCounterRoll(0, 0), 0, 'pose lurus tidak berubah');
});

test('referensi exit: motor pickup, pinggul tetap di dalam, dada/helm rendah sambil bahu melawan lebih jelas', () => {
  const atMid = [30, 60, 120].map((fps) => {
    const trace = exitTrace(fps);
    const mid = sample(trace, .8);
    const straightOnly = (1 - Math.max(Math.abs(mid.lean / 1.05),
      Math.abs(mid.hip) * .82, Math.abs(mid.upper) * .75)) ** 1.5;
    assert.ok(mid.pickup > .65 && mid.hip > mid.lean / 1.05 + .45,
      `${fps} Hz: motor lebih dulu tegak sementara pinggul masih ke dalam`);
    assert.ok(mid.upper > .4 && mid.tuckFactor > straightOnly + .15,
      `${fps} Hz: torso/helm rendah mengikuti motor walau panggul hang-off`);
    assert.ok(mid.counter > .115 && mid.counter < .17,
      `${fps} Hz: perbedaan sudut bahu–motor lebih jelas namun tidak berlebihan`);
    assert.ok(trace.every((frame, i) => i === 0 || Math.abs(frame.tuckFactor - trace[i - 1].tuckFactor) < 5 / fps),
      `${fps} Hz: envelope postur rendah tidak terputus`);
    assert.ok(sample(trace, 2.4).tuckFactor > .99,
      'di lintasan lurus, tuck kembali ke pose biasa tanpa jeda');
    return mid;
  });
  assert.ok(Math.max(...atMid.map((s) => s.tuckFactor)) - Math.min(...atMid.map((s) => s.tuckFactor)) < .01,
    'waktu dan tinggi exit hampir sama pada 30/60/120 Hz');
  const factor = cornerExitTuckFactor(.4, .9, .75, .4);
  assert.ok(factor > .45);
  assert.equal(cornerExitTuckFactor(-.4, -.9, -.75, -.4), factor,
    'kiri/kanan memiliki postur rendah yang sama');
  assert.equal(cornerExitTuckFactor(.4, .9, .75, .4, .8),
    cornerExitTuckFactor(.4, .9, .75, 0, .8), 'pengereman langsung membatalkan bonus tuck exit');
  assert.equal(cornerExitTuckFactor(0, 0, 0, 0), 1, 'di lurus tetap tuck normal');
});

test('kecepatan, yaw, akselerasi, gas/rem, dan perpindahan arah mengontrol intensitas', () => {
  const fast = exitTrace(60);
  const slow = exitTrace(60, 1, 5);
  const braking = exitTrace(60, 1, 40, 0, .8);
  const coasting = exitTrace(60, 1, 40, .95, 0, -4, 0);
  const middle = Math.round(.8 * 60) - 1;
  assert.ok(fast[middle].counter > slow[middle].counter + .02);
  assert.ok(fast[middle].counter > braking[middle].counter + .02);
  assert.ok(fast[middle].counter > coasting[middle].counter,
    'akselerasi dan yaw nyata menambah counter relatif coast tanpa injeksi fase');
  const pose = { exitPickup: .7, exitPickupVelocity: -1, exitCounter: .09,
    exitCounterVelocity: 2, exitHang: .2, exitRotationLean: .4 };
  stepExitCounterRotation(pose, { lean: -.3, leanRate: -1.5, speed: 45,
    steer: -1, throttle: 1, brake: 0, accel: 5, yawRate: -.4 }, 0, true);
  assert.deepEqual([pose.exitPickup, pose.exitPickupVelocity, pose.exitCounter,
    pose.exitCounterVelocity, pose.exitRotationLean], [0, 0, 0, 0, -.3],
  'seek/cut replay menghapus momentum tikungan sebelumnya');
});

test('chicane cepat tidak melompat ke sisi seberang saat setir berbalik', () => {
  const pose = { hang: .8, hangTarget: .8, hangLean: .8, hangVelocity: 0, exitHang: 0,
    upperHang: .8, upperVelocity: 0, kneeHang: .8, kneeVelocity: 0 };
  stepExitCounterRotation(pose, { lean: .84 }, 0, true);
  let previous = 0;
  for (let i = 1; i <= 120; i++) {
    const t = i / 60;
    const lean = .84 - 1.68 * smooth(t, .25, 1.05);
    const oldLean = .84 - 1.68 * smooth(t - 1 / 60, .25, 1.05);
    const state = { lean, leanRate: (lean - oldLean) * 60, speed: 50,
      steer: t > .33 ? -.7 : .2, throttle: .9, brake: 0, accel: 4, yawRate: lean * .4 };
    stepCornerHang(pose, lean, state.throttle, 0, 1 / 60, false, state);
    stepExitCounterRotation(pose, state, 1 / 60);
    assert.ok(Math.abs(pose.exitCounter - previous) < .018, 'counter mengikuti, bukan melompat');
    assert.ok(Math.abs(pose.exitCounter) < .14);
    previous = pose.exitCounter;
  }
});
