// Fisika motor balap: akselerasi, pengereman, lean angle, suspensi, gigi, dan tabrakan pagar.
// Murni matematika (tanpa DOM / Three.js) supaya bisa diuji di Node.

import { Track, wrapAngle, HALF_WIDTH } from './track';

export const G = 9.81;
export const MASS = 260; // motor + pembalap (kg)
export const P_MAX = 190000; // daya puncak (W)
export const A_TRAC = 11.0; // akselerasi maksimum yang dibatasi traksi (m/s²)
export const MU = 1.6; // koefisien grip efektif
export const MAX_LEAN = (57 * Math.PI) / 180;
export const R_MIN = 3.3; // radius belok minimum pada kecepatan rendah (m)
export const DRAG_K = 0.000785; // a = k v²
export const CRR = 0.15;
export const BRAKE_FRONT = 13.5; // m/s²
export const BRAKE_REAR = 3.6;
export const REDLINE = 16500;
export const IDLE = 2600;
export const GEAR_VMAX = [0, 41, 53.5, 66, 77.5, 88, 98.5]; // kecepatan (m/s) pada redline per gigi
export const V_REVERSE_MAX = 3.0; // kecepatan mundur maksimum (m/s, ±11 km/h)
export const WHEELBASE = 1.45;
export const WHEEL_R_FRONT = 0.3;
export const WHEEL_R_REAR = 0.32;

// permukaan: 0 aspal, 1 kerb, 2 rumput, 3 kerikil
const SURF_MU = [1.0, 0.96, 0.5, 0.42];
const SURF_DRAG = [0, 0, 1.2, 3.5];
const SURF_DRAG_V = [0, 0, 0.035, 0.08];
const SURF_SLIDE = [0, 0, 3.0, 2.0];
const GEAR_EB = [0, 1.0, 1.0, 0.85, 0.7, 0.6, 0.5];

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Kurva daya ternormalisasi terhadap rpm (x = rpm / redline). */
export function powerCurve(x: number): number {
  const t = 0.45 + 1.9 * x - 1.5 * x * x;
  return (t * x) / 0.85;
}

export interface BikeInput {
  throttle: number; // 0..1
  brake: number; // rem depan (S / ↓)
  rearBrake: number; // rem belakang (Space)
  steer: number; // +1 kiri, -1 kanan
}

export class BikePhysics {
  x = 0;
  z = 0;
  yaw = 0; // arah hadap motor
  velYaw = 0; // arah vektor kecepatan (berbeda saat selip)
  v = 0; // kecepatan (m/s)
  lean = 0; // sudut miring fisik (+ = kanan)
  leanVis = 0; // sudut miring visual (dengan efek suspensi)
  leanVisVel = 0;
  steer = 0;
  throttle = 0;
  brake = 0;
  rearBrake = 0;
  gear = 1;
  rpm = IDLE;
  autoGear = true; // default: gigi otomatis aktif
  pitch = 0; // + = hidung turun (dive)
  pitchVel = 0;
  heave = 0;
  heaveVel = 0;
  ax = 0; // akselerasi longitudinal (m/s²)
  yawRate = 0;
  wheelAngleF = 0;
  wheelAngleR = 0;
  steerAngle = 0;
  trackIdx = -1;
  s = 0;
  lat = 0;
  surface = 0;
  dist = 0;
  shiftCut = 0;
  overRev = 0;
  limiter = false;
  brakeHeat = 0;
  tc = 0; // 0..1 jumlah torsi yang dipotong traction control
  slide = 0; // 0..1 indikasi ban selip / di luar grip
  wallHit = 0; // kecepatan tumbukan terakhir (m/s), dibaca lalu di-reset game
  gearChanged: 0 | 1 | -1 = 0; // 1 naik, -1 turun (dibaca lalu di-reset game)
  private weavePhase = 0;

  shiftUp(): boolean {
    if (this.gear >= 6) return false;
    this.gear++;
    this.shiftCut = 0.11;
    this.gearChanged = 1;
    return true;
  }

  shiftDown(): boolean {
    if (this.gear <= 1) return false;
    this.gear--;
    this.shiftCut = 0.07;
    this.gearChanged = -1;
    if (this.v / GEAR_VMAX[this.gear] > 1.05) this.overRev = 0.35;
    return true;
  }

  /** Tempatkan motor di lintasan (reset posisi). */
  placeOnTrack(track: Track, s: number, lat = 0) {
    const p = track.pointAt(s, lat);
    this.x = p.x;
    this.z = p.z;
    this.yaw = p.yaw;
    this.velYaw = p.yaw;
    this.v = 0;
    this.lean = 0;
    this.leanVis = 0;
    this.leanVisVel = 0;
    this.steer = 0;
    this.throttle = 0;
    this.brake = 0;
    this.rearBrake = 0;
    this.pitch = 0;
    this.pitchVel = 0;
    this.heave = 0;
    this.heaveVel = 0;
    this.ax = 0;
    this.yawRate = 0;
    this.gear = 1;
    this.rpm = IDLE;
    this.shiftCut = 0;
    this.overRev = 0;
    this.trackIdx = p.i;
    this.s = ((s % track.length) + track.length) % track.length;
    this.lat = lat;
    this.surface = 0;
  }

  update(dt: number, inp: BikeInput, track: Track) {
    // ---------- input ----------
    this.throttle += clamp(inp.throttle - this.throttle, -dt * 9, dt * 7);
    this.brake += clamp(inp.brake - this.brake, -dt * 10, dt * 12);
    this.rearBrake += clamp(inp.rearBrake - this.rearBrake, -dt * 10, dt * 12);
    const sp01 = clamp(this.v / 60, 0, 1);
    const sRate = inp.steer === 0 ? lerp(9, 6, sp01) : lerp(7.5, 3.6, sp01);
    this.steer += clamp(inp.steer - this.steer, -sRate * dt, sRate * dt);

    const surf = this.surface;
    const aLatMax = MU * SURF_MU[surf] * G;

    // ---------- mesin & gigi ----------
    const vmax = GEAR_VMAX[this.gear];
    const x = this.v / vmax;
    this.shiftCut = Math.max(0, this.shiftCut - dt);
    this.overRev = Math.max(0, this.overRev - dt);
    this.limiter = x >= 1 && this.throttle > 0.05;

    if (this.autoGear) {
      if (x > 0.95 && this.gear < 6 && this.shiftCut <= 0) this.shiftUp();
      else if (this.gear > 1 && this.v / GEAR_VMAX[this.gear - 1] < 0.74 && this.shiftCut <= 0) this.shiftDown();
    }

    let aDrive = 0;
    if (this.throttle > 0.01 && this.shiftCut <= 0 && x < 1) {
      const xe = this.gear === 1 ? Math.max(x, 0.55) : x; // kopling selip saat launch
      const aEngine = (P_MAX * powerCurve(xe)) / (MASS * Math.max(this.v, 4));
      aDrive = this.throttle * Math.min(A_TRAC, aEngine);
    }

    // ---------- pengereman ----------
    const aBrakeReq = this.brake * BRAKE_FRONT + (this.rearBrake + this.brake * 0.3) * BRAKE_REAR;
    const aBrake = Math.min(aBrakeReq, aLatMax);
    // pengereman keras mengurangi grip lateral → motor berdiri / melebar
    const aLatAvail = Math.sqrt(Math.max(0, aLatMax * aLatMax - aBrake * aBrake));
    const leanLimitBrake = Math.atan(aLatAvail / G);

    let aEngBrake = 0;
    if (this.throttle < 0.05 && this.v > 1.5) aEngBrake = (0.5 + 1.6 * Math.min(x, 1.1)) * GEAR_EB[this.gear];
    if (this.overRev > 0) aEngBrake += 4;
    const aDrag = DRAG_K * this.v * this.v + CRR + SURF_DRAG[surf] + SURF_DRAG_V[surf] * this.v;

    // traksi: akselerasi dibatasi oleh sisa grip lingkaran
    const aLatNow = G * Math.tan(Math.abs(this.lean));
    const aDriveAvail = Math.sqrt(Math.max(0, aLatMax * aLatMax - aLatNow * aLatNow));
    if (aDrive > aDriveAvail) {
      this.tc = clamp((aDrive - aDriveAvail) / A_TRAC, 0, 1);
      aDrive = aDriveAvail;
    } else {
      this.tc = Math.max(0, this.tc - dt * 6);
    }

    let aLong = aDrive - aBrake - aEngBrake - aDrag;
    if (this.v >= 0 && this.v <= 0.01 && aLong < 0) {
      aLong = 0;
      this.v = 0;
    }
    const vPrev = this.v;
    this.v = Math.max(-V_REVERSE_MAX, this.v + aLong * dt);
    if (vPrev >= 0 && this.v < 0) this.v = 0; // pengereman berhenti tepat di 0
    this.ax = aLong;
    // mundur: rem depan (S/↓) ditahan setelah motor berhenti → motor mundur pelan;
    // lepas rem → meluncur berhenti halus. Gas membatalkan mode mundur.
    if (this.throttle < 0.05 && (this.v < 0 || (this.brake > 0.05 && this.v <= 0.05))) {
      const prev = this.v;
      const target = -V_REVERSE_MAX * this.brake;
      this.v += clamp(target - this.v, -2.2 * dt, 2.2 * dt);
      if (dt > 0) this.ax = (this.v - prev) / dt;
    }

    // ---------- lean angle ----------
    const leanMaxSpeed = Math.min(MAX_LEAN, Math.atan((this.v * this.v) / (G * R_MIN)));
    let leanTarget = -Math.sign(this.steer) * Math.pow(Math.abs(this.steer), 1.2) * MAX_LEAN;
    leanTarget = clamp(leanTarget, -leanMaxSpeed, leanMaxSpeed);
    leanTarget = clamp(leanTarget, -leanLimitBrake, leanLimitBrake);
    const kLean = 1 - Math.exp(-dt * 10);
    const maxRate = lerp(4.5, 2.7, sp01); // rad/s
    this.lean += clamp((leanTarget - this.lean) * kLean, -maxRate * dt, maxRate * dt);
    const hardLimit = Math.min(leanMaxSpeed, leanLimitBrake);
    if (Math.abs(this.lean) > hardLimit) {
      this.lean = Math.sign(this.lean) * Math.max(hardLimit, Math.abs(this.lean) - 2.4 * dt);
    }

    // ---------- yaw ----------
    const leanEff = clamp(this.lean, -hardLimit, hardLimit);
    // saat mundur arah belok terbalik secara alami (penyebut bertanda negatif)
    const vYaw = this.v >= 0 ? Math.max(this.v, 0.3) : -Math.max(-this.v, 0.8);
    let yawRate = (-G * Math.tan(leanEff)) / vYaw;
    if (this.brake > 0.5 && this.v > 25) {
      // pengereman keras pada kecepatan tinggi → sedikit weave (stabilitas berkurang)
      this.weavePhase += dt * 21;
      yawRate += Math.sin(this.weavePhase) * 0.018 * this.brake * sp01 * (0.35 + Math.abs(leanEff) / MAX_LEAN);
    }
    this.yawRate = yawRate;
    this.yaw += yawRate * dt;

    // arah kecepatan: di rumput / kerikil motor selip
    if (surf >= 2) {
      const k2 = 1 - Math.exp(-dt * SURF_SLIDE[surf]);
      this.velYaw += wrapAngle(this.yaw - this.velYaw) * k2;
      this.slide = clamp(Math.abs(wrapAngle(this.yaw - this.velYaw)) * 3, 0, 1);
    } else {
      this.velYaw = this.yaw;
      const over = Math.abs(this.lean) - hardLimit;
      this.slide = clamp(0.25 + (over > 0 ? over * 6 : 0) + this.tc * 0.5, 0, 1) * (Math.abs(leanEff) / MAX_LEAN);
    }

    this.x += Math.sin(this.velYaw) * this.v * dt;
    this.z += Math.cos(this.velYaw) * this.v * dt;
    this.dist += this.v * dt;

    // ---------- pagar pembatas ----------
    let loc = track.locate(this.x, this.z, this.trackIdx);
    const lim = (loc.lat > 0 ? track.wallL[loc.i] : track.wallR[loc.i]) - 0.45;
    if (Math.abs(loc.lat) > lim) {
      const i = loc.i;
      const sgn = Math.sign(loc.lat);
      const over = Math.abs(loc.lat) - lim;
      this.x -= track.nx[i] * sgn * over;
      this.z -= track.nz[i] * sgn * over;
      const vn = (Math.sin(this.velYaw) * track.nx[i] + Math.cos(this.velYaw) * track.nz[i]) * sgn;
      if (vn > 0) {
        const impact = vn * this.v;
        if (impact > this.wallHit) this.wallHit = impact;
        this.v *= Math.max(0.15, 1 - vn * 1.05);
        const wallYaw = Math.atan2(track.tx[i], track.tz[i]);
        const back = Math.abs(wrapAngle(this.velYaw - wallYaw)) > Math.PI / 2;
        const target = back ? wallYaw + Math.PI : wallYaw;
        this.velYaw = target; // meluncur sejajar pagar
        this.yaw += wrapAngle(target - this.yaw) * 0.5;
      }
      this.v = this.v >= 0 ? Math.max(0, this.v - 6 * dt) : Math.min(0, this.v + 6 * dt);
      this.lean *= Math.exp(-dt * 6);
      loc = track.locate(this.x, this.z, i);
    }

    this.trackIdx = loc.i;
    this.s = loc.s;
    this.lat = loc.lat;
    this.surface = track.surfaceAt(loc.lat, loc.i);

    // ---------- suspensi ----------
    const pitchTarget = clamp(-this.ax * 0.0048, -0.032, 0.07);
    this.pitchVel += (169 * (pitchTarget - this.pitch) - 2 * 0.42 * 13 * this.pitchVel) * dt;
    this.pitch += this.pitchVel * dt;
    let bump = 0;
    if (this.surface === 1) bump = Math.sin(this.dist * 5.2) * 0.011 * clamp(this.v / 20, 0, 1);
    else if (this.surface >= 2) {
      bump = (Math.sin(this.dist * 3.1) * 0.5 + Math.sin(this.dist * 7.7 + 1.3) * 0.5) * 0.028 * clamp(this.v / 15, 0, 1);
    }
    this.heaveVel += (900 * (bump - this.heave) - 2 * 0.4 * 30 * this.heaveVel) * dt;
    this.heave += this.heaveVel * dt;

    // visual lean: pegas teredam → sedikit overshoot seperti suspensi
    this.leanVisVel += (256 * (this.lean - this.leanVis) - 2 * 0.6 * 16 * this.leanVisVel) * dt;
    this.leanVis += this.leanVisVel * dt;

    // ---------- rpm, roda, visual ----------
    const xx = this.v / GEAR_VMAX[this.gear];
    let rpmTarget = IDLE + (REDLINE - IDLE) * xx;
    if (this.gear === 1 && this.v < 12) rpmTarget = Math.max(rpmTarget, IDLE + this.throttle * 4800 * (1 - this.v / 12));
    if (this.limiter) rpmTarget = REDLINE - 250 + Math.sin(this.dist * 3) * 200;
    this.rpm += (clamp(rpmTarget, IDLE, REDLINE + 300) - this.rpm) * (1 - Math.exp(-dt * 18));

    this.wheelAngleF += (this.v / WHEEL_R_FRONT) * dt;
    this.wheelAngleR += (this.v / WHEEL_R_REAR) * dt;
    const vSteer = this.v >= 0 ? Math.max(this.v, 1.5) : -Math.max(-this.v, 1.5);
    this.steerAngle = clamp(Math.atan((WHEELBASE * this.yawRate) / vSteer), -0.5, 0.5);
    this.brakeHeat = clamp(this.brakeHeat + this.brake * this.v * dt * 0.012 - dt * 0.35, 0, 1);
  }

  /** Batas lintasan untuk debugging / kamera. */
  onTrack(): boolean {
    return Math.abs(this.lat) <= HALF_WIDTH;
  }
}
