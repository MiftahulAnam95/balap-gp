import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BikePhysics } from '../src/game/physics.js';
import { SURFACE } from '../src/game/track.js';
import { parseLeaningAnimation, sampleLeaningPelvisX, sampleLeaningReposition } from '../src/game/leaningAnimation.js';
import { cornerSeatTransfer, stepCornerHang } from '../src/game/riderPose.js';
import { stepVisualLean } from '../src/game/steerPresentation.js';

const file = readFileSync(new URL('../rider animation/leaning.anm', import.meta.url));
const clip = parseLeaningAnimation(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const DT = 1 / 120;
const track = {
  N: 1200, ds: 5, length: 6000, corners: [], pit: null,
  k: new Float32Array(1200), lineSpeed: new Float32Array(1200).fill(90),
  pose(s, d, out) { return Object.assign(out, { x: d, z: s, heading: 0, i: 0 }); },
  locate(x, z, _hint, out) { return Object.assign(out, { i: 0, s: z, d: x, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 10000; },
};
const at = (samples, time) => samples.find((s) => s.t >= time - 1e-7);
const bike = (speed) => {
  const p = new BikePhysics(track);
  p.assist = false;
  p.auto = false;
  p.v = speed;
  p.gear = 3;
  p.rpm = p.gearRpm(3);
  return p;
};

// Fisika tetap 120 Hz; hanya pose/interpolasi render yang 30/60/120 Hz.
function directionTrace(speed, fps, side) {
  const p = bike(speed);
  const pose = { hang: 0, hangVelocity: 0, hangTarget: 0, hangLean: 0, exitHang: 0,
    upperHang: 0, upperVelocity: 0, kneeHang: 0, kneeVelocity: 0,
    visualLean: 0, visualLeanVelocity: 0, visualLeanTarget: 0 };
  const samples = [];
  const reference = {};
  for (let i = 1; i <= 4 * 120; i++) {
    const t = i * DT;
    const steer = t < 0.25 ? 0 : t < 1.1 ? side : t < 2.1 ? -side : 0;
    p.step(DT, { steer, throttle: t < 2.1 ? 0.3 : 0.9, brake: 0, rearBrake: 0 });
    p.v = speed;
    if (i % (120 / fps)) continue;
    stepVisualLean(pose, p.lean, 1 / fps);
    stepCornerHang(pose, pose.visualLean, p.throttle, p.brakeF, 1 / fps, false,
      { speed: p.v, steer: p.steer, leanRate: p.leanRate });
    sampleLeaningReposition(clip, pose.hang, pose.kneeHang, reference);
    samples.push({ t, physical: p.lean, visual: pose.visualLean, hip: pose.hang,
      upper: pose.upperHang, knee: pose.kneeHang,
      hipX: sampleLeaningPelvisX(clip, pose.hang),
      lift: clip.seatRise * reference.hipLift * cornerSeatTransfer(pose.hangVelocity, 0, p.steer),
      kneeSide: reference.rightKnee - reference.leftKnee });
  }
  return samples;
}

test('sumber .anm mengangkat panggul di upright yang bergerak, menyiapkan lutut baru, lalu duduk di lurus', () => {
  for (const speed of [7, 35, 75]) for (const fps of [30, 60, 120]) {
    const traces = [-1, 1].map((side) => directionTrace(speed, fps, side));
    for (let j = 0; j < 2; j++) {
      const side = j ? 1 : -1, samples = traces[j];
      const apex = at(samples, 1.1);
      const cross = samples.find((s) => s.t > 1.1 && s.hip * side < 0);
      const upright = samples.filter((s) => s.t > 1.2 && s.t < 2 && Math.abs(s.hip) < 0.08);
      const newCorner = at(samples, 1.8);
      const straight = at(samples, 4);
      assert.ok(apex.physical * side > 0.5 && apex.hip * side > 0.5,
        `${speed} m/s ${fps} Hz: apex tetap di sisi asal`);
      assert.ok(cross && cross.t > 1.1 && cross.t < 1.85,
        'panggul melintasi tengah setelah motor pickup, tidak teleport ke sisi baru');
      assert.ok(upright.length && Math.max(...upright.map((s) => s.lift)) > 0.018,
        'key tengah referensi mengangkat bokong saat benar-benar bergeser melintasi jok');
      assert.ok(newCorner.kneeSide * side < -0.25,
        'lutut sisi baru sudah disiapkan sebelum posisi apex baru selesai');
      assert.ok(newCorner.upper * side < newCorner.hip * side,
        'bahu memimpin pinggul selama chicane, tangan tetap ditangani oleh IK');
      assert.ok(Math.abs(straight.lift) < 0.001 && Math.abs(straight.hip) < 0.1,
        'ketika sudah lurus, klip tidak membuat pantat melayang permanen');
      for (let i = 1; i < samples.length; i++) {
        assert.ok(Math.abs(samples[i].lift - samples[i - 1].lift) < 0.022,
          'lift referensi tidak berpindah satu key utuh dalam satu frame');
        assert.ok(Math.abs(samples[i].hipX - samples[i - 1].hipX) * 0.15 < 0.02,
          'residu kurva pinggul pada rig tidak berpindah seluruh key dalam satu frame');
      }
    }
    for (let i = 0; i < traces[0].length; i++) {
      const a = traces[0][i], b = traces[1][i];
      for (const key of ['physical', 'visual', 'hip', 'upper', 'knee', 'hipX', 'kneeSide'])
        assert.ok(Math.abs(a[key] + b[key]) < 0.002,
          `${speed} m/s ${fps} Hz: ${key} simetris kiri/kanan pada ${a.t.toFixed(2)} dtk`);
      assert.ok(Math.abs(a.lift - b.lift) < 1e-6);
    }
  }
  for (const speed of [7, 35, 75]) {
    const traces = [30, 60, 120].map((fps) => directionTrace(speed, fps, 1));
    for (const t of [0.6, 1.4, 1.6, 1.7, 2.3, 2.8, 3.4]) {
      const samples = traces.map((trace) => at(trace, t));
      const lifts = samples.map((s) => s.lift);
      const knees = samples.map((s) => s.kneeSide);
      assert.ok(Math.max(...lifts) - Math.min(...lifts) < 0.007,
        `${speed} m/s pada ${t}: tinggi bokong sama di 30/60/120 Hz (${lifts})`);
      assert.ok(Math.max(...knees) - Math.min(...knees) < 0.12,
        `${speed} m/s pada ${t}: fase lutut tetap sejalan (${knees})`);
    }
  }
});

test('motor lean visual sedikit lebih gradual, setir/yaw fisik dan chicane tetap responsif', () => {
  // Snapshot 0,3 dtk dari fisika/visual sebelum penyesuaian kecil pegas visual.
  // Pose .anm adalah kurva key, BUKAN dasar durasi angka-angka uji handling ini.
  const baseline = {
    7: { entry: [0.269079, 0.217166], exit: [0.314817, 0.367473], reverse: [0.209093, 0.278122] },
    42: { entry: [0.365899, 0.292564], exit: [0.580460, 0.661382], reverse: [0.477728, 0.567944] },
    75: { entry: [0.315751, 0.250675], exit: [0.635705, 0.711709], reverse: [0.525300, 0.613620] },
  };
  for (const speed of [7, 42, 75]) for (const side of [-1, 1]) {
    for (const [mode, from, to] of [['entry', 0, side], ['exit', side, 0], ['reverse', side, -side]]) {
      const p = bike(speed);
      const pose = { visualLean: 0, visualLeanVelocity: 0, visualLeanTarget: 0 };
      const input = (steer) => ({ steer, throttle: 0.3, brake: 0, rearBrake: 0 });
      for (let i = 0; i < 180; i++) {
        p.step(DT, input(from)); p.v = speed;
        stepVisualLean(pose, p.lean, DT);
      }
      const samples = [];
      for (let i = 0; i < 120; i++) {
        p.step(DT, input(to)); p.v = speed;
        samples.push({ lean: side * p.lean, visual: side * stepVisualLean(pose, p.lean, DT),
          rate: side * p.leanRate, steer: side * p.steer });
      }
      const [oldPhysical, oldVisual] = baseline[speed][mode];
      const current = samples[35];
      assert.ok(Math.abs(current.lean - oldPhysical) < 0.001,
        `${mode} ${speed} m/s: fisika penentu yaw/racing line tidak diubah`);
      assert.ok(mode === 'entry' ? current.visual < oldVisual - 0.0006
        : current.visual > oldVisual + 0.0006,
      `${mode} ${speed} m/s: visual motor sedikit lebih berbobot (${current.visual})`);
      assert.ok(Math.abs(current.visual - oldVisual) < 0.003,
        'penyesuaian lean kecil, bukan filter kedua yang melambatkan permainan');
      assert.ok(mode === 'reverse' ? current.steer < -0.4 : Math.abs(current.steer - to * side) < 0.01,
        'setir mengikuti input asli, tidak menunggu lean visual');
      if (mode === 'reverse') {
        const crossed = samples.findIndex((s) => s.lean <= 0);
        assert.ok(crossed >= 0 && crossed < 60,
          'fisika melewati tegak dalam setengah detik meski tampilan sedikit lebih halus');
      }
      for (let i = 1; i < samples.length; i++) {
        assert.ok(Math.abs(samples[i].lean - samples[i - 1].lean) < 0.029,
          'sudut fisik roll kontinu, bukan teleport');
        assert.ok(Math.abs(samples[i].rate - samples[i - 1].rate) < 0.23,
          'percepatan dan pengereman roll fisik tetap terkontrol');
        assert.ok(Math.abs(samples[i].visual - samples[i].lean) < 0.095,
          'siluet visual dekat yaw dan grip motor tanpa lag berlapis');
      }
      assert.equal(stepVisualLean(pose, 0, 0, true), 0, 'seek replay langsung memakai sudut sampel');
      assert.equal(pose.visualLeanVelocity, 0, 'seek membuang momentum chicane');
    }
  }
});
