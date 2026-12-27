import { HALF_WIDTH, SURFACE } from './track.js';

/**
 * Fisika motor. Berjalan di fixed timestep (lihat game.js), tanpa ketergantungan ke Three.js.
 *
 * Inti handling: input setir TIDAK memutar motor secara langsung. Input menentukan target
 * kemiringan, motor rebah menuju target itu seperti pegas teredam, dan kemiringanlah yang
 * menghasilkan belokan:  yawRate = g * tan(lean) / v.  Karena itu kecepatan tinggi otomatis
 * berarti radius belok besar, dan pemain wajib mengerem sebelum tikungan.
 */

const G = 9.81;
const MASS = 235; // motor + pembalap (kg)
const REAR_RADIUS = 0.335;
export const RPM_IDLE = 4200;
export const RPM_LIMIT = 18000;
export const RPM_MAX = 19000;
const RPM_UPSHIFT = 17500;
const PEAK_POWER = 212000; // W
const DRAG = 0.196; // 0.5 * rho * CdA (posisi menunduk)
const MAX_LEAN = (61 * Math.PI) / 180;
const MIN_RADIUS = 6.5;
const ASSIST = 0.82;

// Kecepatan (m/s) tiap gigi pada RPM_LIMIT.
const GEAR_TOP = [0, 128, 172, 214, 256, 300, 350].map((k) => k / 3.6);
export const GEAR_COUNT = 6;

const GRIP = {
  [SURFACE.TRACK]: { mu: 1, drag: 0, rough: 0.12 },
  [SURFACE.KERB]: { mu: 0.97, drag: 0, rough: 1 },
  [SURFACE.RUNOFF]: { mu: 0.93, drag: 0.4, rough: 0.25 },
  [SURFACE.GRASS]: { mu: 0.66, drag: 2.6, rough: 1.5 },
  [SURFACE.GRAVEL]: { mu: 0.62, drag: 4.6, rough: 2.2 },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/** Kurva torsi ternormalisasi (1 = torsi puncak). */
function torqueCurve(rpm) {
  const x = rpm / RPM_LIMIT;
  const base = 0.62 + 0.62 * x - 0.02 * Math.sin(x * 9);
  const fall = x > 0.82 ? 1 - (x - 0.82) * 1.15 : 1;
  return Math.min(1, base) * fall;
}
const PEAK_TORQUE = PEAK_POWER / ((RPM_LIMIT * 0.92 * Math.PI) / 30) / torqueCurve(RPM_LIMIT * 0.92);

export class BikePhysics {
  constructor(track) {
    this.track = track;
    this.auto = true;
    this.loc = { i: 0, s: 0, d: 0, tx: 1, tz: 0, k: 0 };
    this._pose = {};
    this.time = 0;
    this.events = [];
    this.placeAt(0, 0);
  }

  placeAt(s, d = 0) {
    const p = this.track.pose(s, d, this._pose);
    this.x = p.x;
    this.z = p.z;
    this.course = p.heading; // arah kecepatan
    this.slip = 0; // sudut badan motor terhadap arah laju
    this.v = 0;
    this.lean = 0;
    this.leanRate = 0;
    this.steer = 0;
    this.throttle = 0;
    this.brakeF = 0;
    this.brakeR = 0;
    this.gear = 1;
    this.rpm = RPM_IDLE;
    this.shiftTimer = 0;
    this.shiftHold = 0;
    this.accel = 0;
    this.latAccel = 0;
    this.yawRate = 0;
    this.suspF = 0;
    this.suspFv = 0;
    this.suspR = 0;
    this.suspRv = 0;
    this.wheelie = 0;
    this.wheelspin = 0;
    this.discHeat = 0;
    this.wheelF = this.wheelF || 0;
    this.wheelR = this.wheelR || 0;
    this.surface = SURFACE.TRACK;
    this.wallTouch = 0;
    this.track.locate(this.x, this.z, p.i, this.loc);
  }

  get heading() {
    return this.course - this.slip;
  }

  gearRpm(gear, v = this.v) {
    return (v / GEAR_TOP[gear]) * RPM_LIMIT;
  }

  shift(dir, manual = false) {
    const next = this.gear + dir;
    if (next < 1 || next > GEAR_COUNT) return false;
    if (this.shiftTimer > 0 && !manual) return false;
    // Tolak turun gigi yang akan membuat mesin over-rev.
    if (dir < 0 && this.gearRpm(next) > RPM_LIMIT * 1.04) return false;
    this.gear = next;
    this.shiftTimer = dir > 0 ? 0.055 : 0.09;
    if (manual) this.shiftHold = 1.6;
    this.events.push({ type: dir > 0 ? 'up' : 'down' });
    return true;
  }

  autoShift(input) {
    if (!this.auto || this.shiftHold > 0 || this.shiftTimer > 0) return;
    const rpm = this.gearRpm(this.gear);
    if (this.gear < GEAR_COUNT && rpm > RPM_UPSHIFT && input.throttle > 0) {
      this.shift(1);
    } else if (this.gear > 1) {
      const lower = this.gearRpm(this.gear - 1);
      const limit = input.brake > 0 ? 14800 : 13200;
      if (lower < limit) this.shift(-1);
    }
  }

  /**
   * @param input { throttle:0|1, brake:0|1, rearBrake:0|1, steer:-1..1 (kanan positif), riderLean:-1|0|1 }
   */
  step(dt, input) {
    this.time += dt;
    const { track, loc } = this;
    const surf = GRIP[this.surface];
    const mu = surf.mu;
    const v = this.v;

    // ---- Input keyboard (0/1) dihaluskan jadi input analog ----
    this.throttle = approach(this.throttle, input.throttle, dt * (input.throttle > this.throttle ? 4.5 : 9));
    this.brakeF = approach(this.brakeF, input.brake, dt * (input.brake > this.brakeF ? 6 : 10));
    this.brakeR = approach(this.brakeR, input.rearBrake, dt * (input.rearBrake > this.brakeR ? 7 : 9));
    let sr = 3.6;
    if (input.steer === 0) sr = 4.6;
    else if (input.steer * this.steer < 0) sr = 6.5;
    this.steer = approach(this.steer, input.steer, dt * sr);

    // ---- Kemiringan ----
    const brakeLoad = clamp(this.brakeF, 0, 1);
    // Sudut rebah yang membuat radius belok = MIN_RADIUS: membatasi rebah saat pelan.
    let maxLean = Math.min(MAX_LEAN * (0.45 + 0.55 * mu), Math.atan((v * v) / (MIN_RADIUS * G)));
    maxLean *= 1 - 0.2 * brakeLoad - 0.05 * this.throttle;
    // Respons sedikit progresif: ketukan pendek = koreksi halus.
    const shaped = this.steer * (0.72 + 0.28 * Math.abs(this.steer));
    let target = shaped * maxLean;

    // Keyboard hanya on/off, jadi saat tombol ditahan motor direbahkan secukupnya untuk
    // mengikuti lengkung lintasan + sedikit ke arah dalam, bukan selalu rebah maksimum.
    // Bantuan ini hanya MENGURANGI rebah: masuk terlalu cepat tetap membuat motor melebar.
    if (input.steer !== 0 && v > 6) {
      const dir = Math.sign(input.steer);
      const err = this.headingError();
      if (dir * this.steer > 0 && Math.abs(err) < 1) {
        const ahead = track.k[(loc.i + Math.round((v * 0.22) / track.ds)) % track.N];
        const kk = Math.max(0, dir * (loc.k * 0.5 + ahead * 0.5));
        const aim = 0.32 - 0.23 * clamp(v / 75, 0, 1);
        const want = v * kk + (aim + err * dir) / 0.7;
        const lim = Math.atan((Math.max(0, want) * v) / G);
        const mag = Math.abs(target);
        if (lim < mag) target = dir * (lim * ASSIST + mag * (1 - ASSIST));
      }
    }

    // Bantuan halus saat setir dilepas: motor merapikan arah agar sejajar lintasan lurus.
    if (input.steer === 0 && v > 12 && this.surface <= SURFACE.KERB) {
      const err = this.headingError();
      if (Math.abs(err) < 0.4) {
        const fade = 1 - Math.abs(err) / 0.4;
        const want = err * v * 0.9 + v * v * loc.k * 0.55;
        target += clamp(Math.atan(want / G), -0.38, 0.38) * (0.3 + 0.7 * fade);
      }
    }

    const speedN = clamp(v / 92, 0, 1);
    let wn = 8.6 - 2.9 * speedN;
    wn *= 1 - 0.22 * brakeLoad;
    this.leanRate += (wn * wn * (target - this.lean) - 2 * 0.95 * wn * this.leanRate) * dt;
    this.leanRate = clamp(this.leanRate, -2.7, 2.7);
    this.lean += this.leanRate * dt;
    this.lean = clamp(this.lean, -1.12, 1.12);

    // ---- Belok: lean -> gaya sentripetal -> yaw rate ----
    const latMax = Math.tan(MAX_LEAN) * G * mu * 1.02;
    let lat = clamp(Math.tan(this.lean) * G, -latMax, latMax);
    const tighten = 1 + 0.1 * this.brakeR * (v > 8 ? 1 : v / 8);
    let yaw = v > 0.3 ? (lat * tighten) / v : 0;
    const yawCap = v / MIN_RADIUS;
    yaw = clamp(yaw, -yawCap, yawCap);
    lat = yaw * v;
    this.latAccel = lat;
    this.yawRate = yaw;
    this.course -= yaw * dt;
    const gripUse = clamp(Math.abs(lat) / latMax, 0, 1);
    const gripLeft = Math.sqrt(1 - 0.86 * gripUse * gripUse);

    // ---- Transmisi ----
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.shiftHold = Math.max(0, this.shiftHold - dt);
    this.autoShift(input);
    const wheelRpm = this.gearRpm(this.gear);
    // Kopling slip saat start: rpm naik mengikuti gas walau roda masih pelan.
    const launch = RPM_IDLE + this.throttle * 6800;
    let rpmTarget = this.gear === 1 ? Math.max(wheelRpm, launch * (1 - clamp(v / 24, 0, 1)) + wheelRpm * 0.6) : wheelRpm;
    rpmTarget = clamp(rpmTarget * (1 + this.wheelspin * 0.08), RPM_IDLE, RPM_MAX);
    this.rpm += (rpmTarget - this.rpm) * (1 - Math.exp(-dt * 26));

    // ---- Gaya longitudinal (m/s^2) ----
    let drive = 0;
    const cut = this.shiftTimer > 0 || wheelRpm > RPM_LIMIT * 1.01;
    if (!cut && this.throttle > 0) {
      const ratio = ((RPM_LIMIT * Math.PI) / 30) / (GEAR_TOP[this.gear] / REAR_RADIUS);
      const torque = PEAK_TORQUE * torqueCurve(Math.max(this.rpm, wheelRpm));
      drive = (this.throttle * torque * ratio * 0.95) / REAR_RADIUS / MASS;
    }
    // Batas traksi + anti-wheelie; saat rebah, traksi yang tersisa untuk gas berkurang.
    const traction = 10.4 * mu * gripLeft;
    const excess = Math.max(0, drive - traction);
    const spinTarget = clamp(excess / 9, 0, 1) * (0.35 + 0.65 * gripUse);
    this.wheelspin += (spinTarget - this.wheelspin) * (1 - Math.exp(-dt * 8));
    drive = Math.min(drive, traction);

    const closed = 1 - this.throttle;
    const engineBrake = closed * (0.5 + 2.4 * clamp(wheelRpm / RPM_LIMIT, 0, 1)) * (1.25 - 0.1 * this.gear);
    const upright = 1 + 0.55 * brakeLoad; // pembalap bangun saat mengerem = rem angin
    const aero = (DRAG * upright * v * v) / MASS;
    const rolling = 0.18 + v * 0.002;
    const scrub = 0.6 * gripUse * gripUse;
    // Rem depan (tombol rem utama ikut memberi sedikit rem belakang) + rem belakang.
    const front = this.brakeF * 10.2 * mu * (0.45 + 0.55 * gripLeft);
    const rear = this.brakeR * 4.3 * mu * (0.4 + 0.6 * gripLeft) * (1 - 0.6 * this.brakeF);
    const offDrag = surf.drag * clamp(v / 22, 0, 1.7);
    const resist = (v > 0.4 ? engineBrake : 0) + aero + rolling + scrub + offDrag + front + rear;

    let nv = v + (drive - resist) * dt;
    if (nv < 0) nv = 0;
    const accel = (nv - v) / dt;
    this.v = nv;
    this.accel += (accel - this.accel) * (1 - Math.exp(-dt * 14));

    // ---- Slip belakang: buritan sedikit melebar saat gas/rem belakang berlebih ----
    const side = Math.sign(this.lean) * clamp(Math.abs(this.lean) * 2, 0, 1);
    let slipT = side * (this.wheelspin * 0.17 + this.brakeR * 0.13 * clamp(v / 20, 0, 1));
    // Pengereman keras membuat motor sedikit gelisah.
    const nervous = this.brakeF * clamp((v - 25) / 60, 0, 1);
    slipT += Math.sin(this.time * 17) * 0.011 * nervous + Math.sin(this.time * 11.3 + 1) * 0.008 * nervous;
    this.slip += (slipT - this.slip) * (1 - Math.exp(-dt * 7));

    // ---- Integrasi posisi ----
    this.x += Math.sin(this.course) * nv * dt;
    this.z += Math.cos(this.course) * nv * dt;
    track.locate(this.x, this.z, loc.i, loc);
    this.surface = track.surfaceAt(loc.i, loc.d);
    this.collideWall(dt);

    this.updateSuspension(dt, surf, lat, input.riderLean ?? 0);
    this.wheelF += (nv / 0.3) * dt * (this.wheelie > 0.05 ? 0.98 : 1);
    this.wheelR += (nv / REAR_RADIUS) * dt * (1 + this.wheelspin * 0.25) * (1 - 0.3 * this.brakeR);
    const heat = this.brakeF * clamp(v / 55, 0, 1);
    this.discHeat += (heat - this.discHeat) * dt * (heat > this.discHeat ? 1.1 : 0.55);
  }

  /** Selisih arah laju terhadap arah lintasan (positif = perlu belok kanan). */
  headingError() {
    const t = Math.atan2(this.loc.tx, this.loc.tz);
    let e = this.course - t;
    while (e > Math.PI) e -= Math.PI * 2;
    while (e < -Math.PI) e += Math.PI * 2;
    return e;
  }

  collideWall(dt) {
    const { loc, track } = this;
    const limit = track.wallAt(loc.i, loc.d) - 0.75;
    const over = Math.abs(loc.d) - limit;
    this.wallTouch = Math.max(0, this.wallTouch - dt * 3);
    if (over <= 0) return;
    const sgn = Math.sign(loc.d);
    // Kembalikan ke dalam batas; vektor kanan = (-tz, tx).
    this.x += loc.tz * sgn * over;
    this.z -= loc.tx * sgn * over;
    loc.d = sgn * limit;

    const err = this.headingError();
    const forward = Math.cos(err) >= 0;
    const into = -Math.sin(err) * sgn; // > 0 = menuju pagar
    if (into > 0) {
      if (this.wallTouch <= 0 && into * this.v > 1.5) {
        this.events.push({ type: 'wall', power: clamp((into * this.v) / 18, 0.15, 1) });
      }
      // Komponen tegak lurus hilang, sisanya meluncur menyusuri pagar.
      const slide = Math.max(0, Math.cos(err) * (forward ? 1 : -1));
      this.v *= 1 - (1 - slide) * Math.min(1, dt * 22);
      this.v *= 1 - 0.5 * dt;
      const goal = (forward ? 0 : Math.PI) + (forward ? 1 : -1) * sgn * 0.05;
      let e = err - goal;
      while (e > Math.PI) e -= Math.PI * 2;
      while (e < -Math.PI) e += Math.PI * 2;
      this.course -= e * Math.min(1, dt * 7);
      this.lean *= 1 - Math.min(1, dt * 4);
    }
    this.wallTouch = 1;
  }

  updateSuspension(dt, surf, lat, riderLean = 0) {
    const v = this.v;
    const s = this.loc.s;
    // Permukaan aspal: gelombang panjang + tekstur pendek; kerb & rumput jauh lebih kasar.
    const a = clamp(v / 30, 0, 1) * surf.rough;
    const bumpF = a * (Math.sin(s * 0.9) * 0.45 + Math.sin(s * 2.3 + 1.7) * 0.35 + Math.sin(s * 0.31) * 0.6);
    const s2 = s - 1.44;
    const bumpR = a * (Math.sin(s2 * 0.9) * 0.45 + Math.sin(s2 * 2.3 + 1.7) * 0.35 + Math.sin(s2 * 0.31) * 0.6);
    const load = Math.hypot(G, lat) / G - 1; // beban tambahan saat menikung
    const acc = this.accel / G;
    // Kompresi positif (meter): rem menekan depan, gas menekan belakang.
    const tF = clamp(-acc * 0.052 + load * 0.016 + bumpF * 0.012, -0.045, 0.075);
    const tR = clamp(acc * 0.034 + load * 0.018 + bumpR * 0.012, -0.045, 0.06);
    const kS = 330;
    const cS = 23;
    this.suspFv += (kS * (tF - this.suspF) - cS * this.suspFv) * dt;
    this.suspF += this.suspFv * dt;
    this.suspRv += (kS * (tR - this.suspR) - cS * this.suspRv) * dt;
    this.suspR += this.suspRv * dt;

    // Input rider mengontrol pitch: +1 = lean depan/stoppie, -1 = lean belakang/wheelie.
    // Sign wheelie: positif = roda depan terangkat, negatif = buritan terangkat.
    let w = 0;
    const straight = 1 - clamp(Math.abs(this.lean) / 0.6, 0, 1);
    const rider = clamp(riderLean, -1, 1);
    if (rider !== 0) {
      const speedFactor = clamp(v / 8, 0, 1);
      w = -rider * 0.68 * straight * speedFactor;
    } else {
      // Tanpa input lean, gunakan animasi ringan dari akselerasi/pengereman.
      if (acc > 0.8) w = clamp((acc - 0.8) * 0.45, 0, 0.1) * straight;
      else if (acc < -1.0) w = -clamp((-acc - 1.0) * 0.12, 0, 0.035) * straight;
    }
    this.wheelie += (w - this.wheelie) * (1 - Math.exp(-dt * 5));
  }

  isOffTrack() {
    return Math.abs(this.loc.d) > HALF_WIDTH + 1.4;
  }
}
