import test from 'node:test';
import assert from 'node:assert/strict';
import { BikePhysics } from '../src/game/physics.js';
import { stepCornerHang, stepLegWavePose, stepWheelieBalance, stepWheelieRecovery } from '../src/game/riderPose.js';
import { wheelieSteerCorrection } from '../src/game/wheelieSteer.js';
import { SURFACE } from '../src/game/track.js';

const DT = 1 / 120;
const track = {
  N: 1200, ds: 5, length: 6000, corners: [], pit: null,
  k: new Float32Array(1200), lineSpeed: new Float32Array(1200).fill(90),
  pose(s, d, out) { return Object.assign(out, { x: d, z: s, heading: 0, i: 0 }); },
  locate(x, z, _hint, out) { return Object.assign(out, { i: 0, s: z, d: x, tx: 0, tz: 1, k: 0 }); },
  surfaceAt() { return SURFACE.TRACK; }, wallAt() { return 10000; },
};
const at = (trace, t) => trace.find((s) => s.t >= t - 1e-7);

function cornerTrace(speed, fps, direction, poseEvery = 1) {
  const p = new BikePhysics(track);
  p.assist = false;
  p.auto = false;
  p.v = speed;
  p.gear = 3;
  p.rpm = p.gearRpm(3);
  const pose = { hang: 0, hangVelocity: 0, hangLean: 0, exitHang: 0,
    upperHang: 0, upperVelocity: 0, kneeHang: 0, kneeVelocity: 0 };
  const trace = [];
  for (let i = 1; i <= 4 * 120; i++) {
    const t = i * DT;
    const steer = t < 0.25 ? 0 : t < 1.1 ? direction : t < 2.1 ? -direction : 0;
    p.step(DT, { steer, throttle: t < 2.1 ? 0.3 : 0.9, brake: 0, rearBrake: 0 });
    p.v = speed; // ukur perpindahan roll/bobot tanpa membaurkan perubahan laju mesin
    if (i % (120 / fps) !== 0) continue;
    if ((i / (120 / fps)) % poseEvery === 0) {
      stepCornerHang(pose, p.lean, p.throttle, p.brakeF, poseEvery / fps, false,
        { speed: p.v, steer: p.steer, leanRate: p.leanRate });
    }
    trace.push({ t, lean: p.lean, steer: p.steer, hip: pose.hang,
      upper: pose.upperHang, knee: pose.kneeHang, exit: pose.exitHang });
  }
  return trace;
}

for (const speed of [7, 35, 75]) {
  for (const fps of [30, 60, 120]) {
    test(`body shift berkesinambungan pada ${speed} m/s dan ${fps} Hz`, () => {
      const trace = cornerTrace(speed, fps, 1);
      const d = 1 / fps;
      const apex = at(trace, 1.1);
      assert.ok(apex.lean > 0.55 && apex.hip > 0.5 && apex.upper > 0.5 && apex.knee > 0.5,
        'motor dan seluruh tubuh memasuki apex pada sisi yang sama');
      const shifting = at(trace, 1.35);
      assert.ok(shifting.upper < shifting.hip - (speed === 7 ? 0.035 : 0.1),
        `bahu mulai menuju sisi baru sebelum pinggul di dekat tegak: ${JSON.stringify(shifting)}`);
      const bikeCross = trace.find((s) => s.t > 1.1 && s.lean < 0);
      const upperCross = trace.find((s) => s.t > 1.1 && s.upper < 0);
      const hipCross = trace.find((s) => s.t > 1.1 && s.hip < 0);
      const kneeCross = trace.find((s) => s.t > 1.1 && s.knee < 0);
      assert.ok(bikeCross && upperCross && hipCross && kneeCross);
      assert.ok(upperCross.t <= hipCross.t + d && upperCross.t < bikeCross.t + 0.07,
        'bahu mendahului panggul tanpa terputus dari motor');
      assert.ok(hipCross.t >= bikeCross.t - 0.1 && hipCross.t <= bikeCross.t + 0.12,
        'pinggul melewati tengah saat motor hampir tegak, bukan setelah apex baru');
      assert.ok(kneeCross.t <= bikeCross.t + 0.13,
        'paha/lutut sisi baru mulai membuka sebelum motor rebah jauh');
      const exit = at(trace, 2.65);
      assert.ok(exit.lean < -0.04 && exit.hip < -0.3 && exit.upper < -0.25,
        'di exit pinggul/bahu tetap menggantung sesaat ketika motor terangkat');
      const settled = at(trace, 4);
      assert.ok(Math.abs(settled.hip) < 0.1 && Math.abs(settled.upper) < 0.1 && Math.abs(settled.knee) < 0.1,
        'seluruh tubuh akhirnya kembali ke posisi duduk normal');
      for (let i = 2; i < trace.length; i++) {
        const a = trace[i - 2], b = trace[i - 1], c = trace[i];
        assert.ok(Math.abs(c.hip - b.hip) < 3.1 * d && Math.abs(c.upper - b.upper) < 5.2 * d
          && Math.abs(c.knee - b.knee) < 4.6 * d, 'perpindahan tiap frame terbatas tanpa snap');
        assert.ok(Math.abs(c.upper - 2 * b.upper + a.upper) < 33 * d * d
          && Math.abs(c.knee - 2 * b.knee + a.knee) < 32 * d * d,
        'kecepatan bahu/paha berubah dengan akselerasi teredam');
        assert.ok([c.lean, c.hip, c.upper, c.knee].every(Number.isFinite));
      }
    });
  }
}

test('chicane kiri/kanan simetris dan fase tubuh konsisten di 30/60/120 Hz', () => {
  for (const speed of [7, 35, 75]) {
    const right = cornerTrace(speed, 60, 1);
    const left = cornerTrace(speed, 60, -1);
    for (let i = 0; i < right.length; i++) {
      for (const key of ['lean', 'hip', 'upper', 'knee', 'exit'])
        assert.ok(Math.abs(right[i][key] + left[i][key]) < 1e-8,
          `${speed} m/s: ${key} di ${right[i].t.toFixed(2)} harus simetris`);
    }
  }
  const samples = [30, 60, 120].map((fps) => cornerTrace(35, fps, 1));
  // Waktu pembanding berada di batas frame ketiga FPS, bukan frame 30 Hz
  // yang satu tick lebih lambat daripada sampel 60/120 Hz.
  for (const t of [0.5, 1.3666666666666667, 1.6, 2.4, 3.1]) for (const key of ['hip', 'upper', 'knee']) {
    const values = samples.map((trace) => at(trace, t)[key]);
    assert.ok(Math.max(...values) - Math.min(...values) < 0.075,
      `${key} pada ${t} dtk tetap sama di 30/60/120 Hz: ${values}`);
  }
});

test('pengereman tidak menyamar sebagai exit bergas; pinggul/bahu tetap pulih di berbagai laju dan FPS', () => {
  const trace = (speed, fps, gas) => {
    const pose = { hang: 0, hangVelocity: 0, hangLean: 0, exitHang: 0,
      upperHang: 0, upperVelocity: 0, kneeHang: 0, kneeVelocity: 0 };
    const dt = 1 / fps;
    const samples = [];
    for (let i = 1; i <= 2.5 * fps; i++) {
      const t = i * dt;
      const lean = t < .6 ? .83 * t / .6 : t < 1 ? .83 : t < 1.6 ? .83 * (1.6 - t) / .6 : 0;
      const throttle = t < 1 ? .18 : gas ? .92 : 0;
      const brake = t < 1 || gas ? 0 : .8;
      stepCornerHang(pose, lean, throttle, brake, dt, false,
        { speed: t < 1 ? speed : gas ? speed + (t - 1) * 4 : Math.max(2, speed - (t - 1) * 12),
          steer: t < .55 ? .85 : 0, leanRate: t < .6 ? .83 / .6 : t < 1 || t > 1.6 ? 0 : -.83 / .6 });
      samples.push({ t, hip: pose.hang, upper: pose.upperHang, knee: pose.kneeHang, exit: pose.exitHang });
    }
    return samples;
  };
  for (const speed of [7, 35, 75]) for (const fps of [30, 60, 120]) {
    const gas = trace(speed, fps, true);
    const brake = trace(speed, fps, false);
    const onExit = at(gas, 1.43), braking = at(brake, 1.43);
    assert.ok(onExit.exit > .18 && onExit.hip > braking.hip + .11
      && onExit.upper > braking.upper + .09,
      `${speed} m/s ${fps} Hz: gas menahan tubuh di dalam tikungan, rem tidak: ${JSON.stringify({ onExit, braking })}`);
    assert.ok(Math.abs(at(gas, 2.5).hip) < .08 && Math.abs(at(gas, 2.5).upper) < .08,
      'badan keluar dari jok hanya sementara dan kembali stabil di lintasan lurus');
  }
});

test('AI jauh yang menghemat IK tetap membawa roll setiap frame dan pose mengejar kembali', () => {
  const full = cornerTrace(35, 60, 1);
  const lod = cornerTrace(35, 60, 1, 5);
  for (let i = 0; i < full.length; i++) {
    assert.equal(full[i].lean, lod[i].lean, 'motor tetap rebah mengikuti fisika setiap refresh');
    if (i % 5 !== 4) continue;
    for (const key of ['hip', 'upper', 'knee']) {
      assert.ok(Math.abs(full[i][key] - lod[i][key]) < 0.16,
        `setelah IK AI dijalankan lagi, ${key} tidak boleh tertinggal saat chicane ${full[i].t.toFixed(2)}: ${full[i][key]}/${lod[i][key]}`);
    }
  }
  assert.ok(Math.abs(full.at(-1).hip - lod.at(-1).hip) < 0.015);
});

function wheelieTrace(fps, side = 1) {
  const dt = 1 / fps;
  const pose = { stand: 0, standVelocity: 0, balance: 0, balanceVelocity: 0,
    brace: 0, braceVelocity: 0, lastWheelie: 0 };
  const trace = [];
  const smooth = (x, a, b) => {
    const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  for (let i = 1; i <= 3.6 * fps; i++) {
    const t = i * dt;
    const pitch = 0.9 * smooth(t, 0.3, 1.05) * (1 - smooth(t, 2, 2.55));
    const s = { wheelie: pitch, lean: side * 0.12 * smooth(t, 1.05, 1.3),
      steer: side * 0.55 * smooth(t, 1.05, 1.3), yawRate: side * 0.22 * smooth(t, 1.05, 1.3),
      accel: t < 2 ? 6 : 0 };
    const stand = stepWheelieRecovery(pose, pitch, dt);
    const steer = wheelieSteerCorrection(pitch, s.lean, s.steer, s.yawRate);
    stepWheelieBalance(pose, s, steer, dt);
    trace.push({ t, pitch, stand, steer, balance: pose.balance, brace: pose.brace });
  }
  return trace;
}

test('wheelie exit: bahu/pinggul menyeimbangkan yaw terukur, brace mengikuti pitch, lalu pulih', () => {
  const traces = [30, 60, 120].map((fps) => wheelieTrace(fps));
  for (const [i, fps] of [30, 60, 120].entries()) {
    const trace = traces[i];
    assert.ok(at(trace, 1).stand > 0.8 && at(trace, 1.7).steer < -0.1,
      'ban depan naik berangsur dan stang merespons perubahan arah');
    assert.ok(at(trace, 1.7).balance > 0.08 && at(trace, 1.7).brace > 0,
      'tubuh melawan yaw dan pinggul menahan laju pitch secara bertahap');
    assert.ok(at(trace, 2.2).stand > 0.2 && at(trace, 3.55).stand < 0.005,
      'rider tidak langsung jatuh ke jok saat ban depan mulai turun');
    assert.ok(Math.abs(at(trace, 3.55).balance) < 0.005 && Math.abs(at(trace, 3.55).brace) < 0.002,
      'bahu dan pinggul akhirnya kembali ke tengah');
    for (let j = 1; j < trace.length; j++) {
      const b = trace[j - 1], c = trace[j];
      assert.ok(Math.abs(c.balance) <= 0.28 && Math.abs(c.brace) <= 0.03,
        'gerak kecil: grip/boot tetap terjangkau tanpa badan meloncat');
      assert.ok(Math.abs(c.balance - b.balance) < 1.9 / fps
        && Math.abs(c.brace - b.brace) < 0.12 / fps,
        'kemudi, bahu, dan hip bergerak kontinu');
    }
  }
  const left = wheelieTrace(60, -1), right = traces[1];
  for (let i = 0; i < left.length; i++) {
    assert.ok(Math.abs(left[i].balance + right[i].balance) < 1e-10,
      'koreksi bahu simetris kanan/kiri');
    assert.ok(Math.abs(left[i].brace - right[i].brace) < 1e-10,
      'perpindahan berat maju tetap sama di dua arah');
  }
  for (const t of [1, 1.4, 1.8, 2.4, 3]) for (const key of ['stand', 'balance', 'brace']) {
    const values = traces.map((trace) => at(trace, t)[key]);
    assert.ok(Math.max(...values) - Math.min(...values) < 0.035,
      `wheelie ${key} pada ${t} dtk tidak bergantung FPS: ${values}`);
  }
});

test('seek/cut menghapus momentum badan, lutut, dan wheelie tanpa menyimpan fase sebelumnya', () => {
  const pose = { hang: 0.8, hangVelocity: -1.3, hangTarget: 0.9,
    upperHang: 0.7, upperVelocity: -1.5, upperHangTarget: 0.85,
    kneeHang: 0.65, kneeVelocity: -1, kneeHangTarget: 0.8, hangLean: 0.8, exitHang: 0.3,
    stand: 1, standVelocity: -1, balance: 0.2, balanceVelocity: -0.5, balanceTarget: 0.22,
    brace: 0.02, braceVelocity: -0.2, braceTarget: 0.018, lastWheelie: 0.85,
    legWave: 0.8, legSide: -1 };
  stepCornerHang(pose, -0.63, 0.9, 0, 0, true, { speed: 40, steer: -0.8 });
  stepWheelieRecovery(pose, 0, 0, true);
  stepWheelieBalance(pose, { wheelie: 0, lean: -0.63, steer: 0, yawRate: 0, accel: 0 }, 0, 0, true);
  stepLegWavePose(pose, 0, 0, 0, true);
  for (const key of ['hang', 'upperHang', 'kneeHang', 'hangTarget', 'upperHangTarget', 'kneeHangTarget'])
    assert.ok(Math.abs(pose[key] + 0.6) < 1e-12, `${key} snap ke lean dari sampel baru`);
  for (const key of ['hangVelocity', 'upperVelocity', 'kneeVelocity', 'standVelocity',
    'balanceVelocity', 'braceVelocity', 'exitHang', 'stand', 'balance', 'balanceTarget',
    'brace', 'braceTarget', 'lastWheelie', 'legWave', 'legSide'])
    assert.equal(pose[key], 0, `${key} tidak membawa momentum dari sampel sebelumnya`);
});
