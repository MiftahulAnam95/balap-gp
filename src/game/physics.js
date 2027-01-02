import { HALF_WIDTH, SURFACE } from './track.js';
import { normalizeClass } from './classes.js';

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
const WHEELBASE = 1.44;
const CG_HEIGHT = 0.52; // tinggi pusat massa; transfer = a * tinggi / (g * wheelbase)
const STATIC_FRONT_LOAD = 0.52; // bagian berat yang ditopang ban depan saat tegak
// Kapasitas longitudinal per poros untuk beban normal penuh (m/s²). Saat
// menikung, sisa kapasitas masing-masing ban berkurang bersama grip lateral.
const FRONT_TIRE_GRIP = 16.8;
const REAR_TIRE_GRIP = 18.8;
// Rem sentuh gabungan perlu bantuan daya depan: menyalakan rem belakang saja
// hanya memangkas jarak berhenti ~1% karena transfer beban. Daya ekstra tetap
// dibatasi grip ban; AI dan keyboard memakai daya depan 10.2 yang lama.
const TOUCH_FRONT_BRAKE_FORCE = 12.5;
export const RPM_IDLE = 4200;
export const RPM_LIMIT = 18000;
export const RPM_MAX = 19000;
const RPM_UPSHIFT = 17500;
const PEAK_POWER = 212000; // W
const DRAG = 0.196; // 0.5 * rho * CdA (posisi menunduk)
// Sudut rebah maksimum MotoGP (~64° = lebih dari 2g gaya lateral).
const MAX_LEAN = (64 * Math.PI) / 180;
const MIN_RADIUS = 6.2;
const ASSIST = 0.86;
// Uji rasa belok: 1 = respons lama. Satu angka ini sedikit memperlambat
// input kemudi dan pegas rebah secara seragam, tanpa mengubah target lean,
// grip, tenaga mesin, atau batas kemiringan. Mudah dikembalikan bila tidak cocok.
export const TURN_RESPONSE_WEIGHT = 1.03;
// Wheelie berdiri harus dipancing dengan gas, laju cukup, dan motor nyaris tegak;
// sudut puncak ~57° mendekati foto referensi, sementara pegas dan pembatas
// laju pitch di bawah menjaga kenaikan serta landing tetap bertahap.
export const STANDING_WHEELIE = Object.freeze({ minSpeed: 13, maxSpeed: 54, motogpMaxSpeed: 62, maxPitch: 1.0 });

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

/**
 * Batas sudut rebah saat motor berada di luar lintasan (runoff/rumput/gravel).
 * Ban di permukaan lepas tidak bisa menahan gaya lateral besar, dan pembalap juga
 * membatasi kemiringan supaya tidak lowside: rebah dipatok kecil (±16-23°),
 * tidak seperti di aspal yang bisa sampai ~64°.
 */
export const OFF_TRACK_LEAN_CAP = {
  [SURFACE.GRASS]: (17 * Math.PI) / 180,
  [SURFACE.GRAVEL]: (16 * Math.PI) / 180,
};
/** Runoff sengaja TIDAK dibatasi: hanya rumput & gravel yang membatasi rebah. */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (v, a, b) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/** Kurva torsi ternormalisasi (1 = torsi puncak). */
function torqueCurve(rpm) {
  const x = rpm / RPM_LIMIT;
  const base = 0.62 + 0.62 * x - 0.02 * Math.sin(x * 9);
  const fall = x > 0.82 ? 1 - (x - 0.82) * 1.15 : 1;
  return Math.min(1, base) * fall;
}
const PEAK_TORQUE = PEAK_POWER / ((RPM_LIMIT * 0.92 * Math.PI) / 30) / torqueCurve(RPM_LIMIT * 0.92);

// Moto3: rentang RPM setiap gigi lebih panjang, khususnya gigi bawah agar tidak
// langsung beruntun naik. Gigi enam sengaja hanya sedikit lebih panjang; hambatan
// angin menjaga kecepatan terminal di sekitar 175 km/jam tanpa mentok limiter
// terlalu cepat. Profil transmisi MotoGP tidak berubah.
const MOTO3_GEAR_TOP = [0, 80, 108, 135, 155, 170, 181].map((k) => k / 3.6);
// Triumph triple Kalex: massa, kurva tenaga, hambatan, gigi dan batas lean di
// antara Ducati MotoGP dan Honda Moto3. Gigi enam masih punya ruang RPM di 308.
const MOTO2_GEAR_TOP = [0, 105, 146, 190, 235, 278, 326].map((k) => k / 3.6);
export const TOP_SPEED_KMH = Object.freeze({ motogp: 350, moto2: 308, moto3: 175 });
const PROFILES = {
  motogp: { mass: MASS, rearRadius: REAR_RADIUS, gearTop: GEAR_TOP, torque: PEAK_TORQUE, drag: DRAG, maxLean: MAX_LEAN, engineLoss: 1 },
  moto2: {
    mass: 215, rearRadius: 0.32, gearTop: MOTO2_GEAR_TOP,
    torque: PEAK_TORQUE * (120000 / PEAK_POWER), drag: 0.17, maxLean: (61 * Math.PI) / 180, engineLoss: 0.75,
  },
  moto3: {
    mass: 160, rearRadius: 0.297, gearTop: MOTO3_GEAR_TOP,
    torque: PEAK_TORQUE * (32000 / PEAK_POWER), drag: DRAG * 1.22, maxLean: (58 * Math.PI) / 180, engineLoss: 0.38,
  },
};

/** Hambatan torsi mesin melalui gigi yang sedang terhubung (m/s², gas tertutup).
 * RPM roda yang terhubung ke mesin, bukan RPM idle ketika kopling slip di grid,
 * menentukan pumping loss. Rasio gigi = omega mesin / omega roda, jadi gigi
 * rendah memperbesar gaya pengereman di ban. Kopling melepasnya saat nyaris diam.
 */
function engineBrakeFor(profile, gear, v) {
  if (v <= 0) return 0;
  const wheelRpm = (v / profile.gearTop[gear]) * RPM_LIMIT;
  const rpmN = clamp(wheelRpm / RPM_LIMIT, 0, 1);
  const lossTorque = (9 + 30 * rpmN * rpmN) * profile.engineLoss; // Nm di crankshaft
  const ratio = (RPM_LIMIT * Math.PI / 30) * profile.rearRadius / profile.gearTop[gear];
  // Di kecepatan sangat rendah anti-stall/slipper clutch melepas torsi balik
  // bertahap agar gigi satu tidak mengerem seperti rem depan ketika motor
  // melintasi area pelan (penting untuk Moto3 dan pit/runoff).
  const coupling = smooth(wheelRpm, RPM_IDLE * 0.55, RPM_IDLE * 1.1) * smooth(v, 2, 13);
  return Math.min(3.6, lossTorque * ratio / (profile.rearRadius * profile.mass)) * coupling;
}

/** Estimasi engine brake untuk perencanaan titik rem AI; traksi, kopling saat
 * pindah gigi, dan throttle ditangani tersendiri oleh BikePhysics.step(). */
export function engineBrakeDecel(v, gear = 1, classId = 'motogp') {
  return engineBrakeFor(PROFILES[classId] ?? PROFILES.motogp, clamp(gear, 1, GEAR_COUNT), v);
}

// ---- Model ringkas untuk AI (lihat ai.js) -------------------------------------------------
// AI memakai fisika yang sama dengan pemain, jadi ia perlu tahu kemampuan motornya untuk
// menentukan titik rem dan kecepatan tikungan. Rumus di bawah HARUS tetap sinkron dengan
// step(); test/ai-race.test.mjs membandingkannya dengan simulasi sungguhan.

/** Gaya lateral maksimum di aspal kering (m/s^2). */
export const LAT_MAX = Math.tan(MAX_LEAN) * G * 1.02;
/** Pengurangan hambatan angin maksimum saat menempel di belakang motor lain (slipstream). */
export const DRAFT_GAIN = 0.2;

/** Sudut rebah maksimum di aspal untuk tekanan rem & bukaan gas tertentu. */
export function leanLimit(brake = 0, throttle = 0) {
  return MAX_LEAN * (1 - 0.13 * brake - 0.03 * throttle);
}

/** Perlambatan (m/s^2) dari rem depan + hambatan angin di aspal; gripUse = porsi grip lateral 0..1. */
export function brakeDecel(v, brake, gripUse = 0) {
  const gripLeft = Math.sqrt(1 - 0.86 * gripUse * gripUse);
  return brake * 10.2 * (0.45 + 0.55 * gripLeft) + (DRAG * (1 + 0.55 * brake) * v * v) / MASS;
}

/** Kebalikan kurva respons setir di step(): nilai setir agar target rebah = frac * rebah maksimum. */
export function steerForLean(frac) {
  const q = Math.min(1, Math.abs(frac));
  return Math.sign(frac) * ((-0.72 + Math.sqrt(0.5184 + 1.12 * q)) / 0.56);
}

export class BikePhysics {
  constructor(track, classId = 'motogp') {
    this.track = track;
    this.setClass(classId);
    this.auto = true;
    // Bantuan kemudi untuk input on/off (keyboard & sentuh). AI menyetir analog dan mematikannya.
    this.assist = true;
    this.loc = { i: 0, s: 0, d: 0, tx: 1, tz: 0, k: 0 };
    this._pose = {};
    this.wallProbe = {};
    this.time = 0;
    this.events = [];
    // Zona leg wave: hanya tikungan dengan pengereman keras (turun kecepatan >= 36 m/s
    // dari garis balap) atau tikungan tajam/hairpin (radius <= 32 m). Tikungan biasa
    // dan tikungan pelan tidak pernah memicu leg wave.
    this.cornerZones = track.corners
      .map((c) => {
        let approach = 0;
        const look = Math.round(160 / track.ds);
        for (let q = 2; q <= look; q++) {
          approach = Math.max(approach, track.lineSpeed[(((c.start - q) % track.N) + track.N) % track.N]);
        }
        const apexV = track.lineSpeed[c.apex];
        const radius = 1 / Math.max(1e-5, c.maxK);
        const drop = approach - apexV;
        return { start: c.start, dir: c.dir, radius, drop, sharp: radius <= 32, hard: drop >= 36 };
      })
      .filter((z) => z.sharp || z.hard);
    this.placeAt(0, 0);
  }

  /** Saat memilih kelas di menu, transmisi dan performa ikut berganti sebelum sesi dimulai. */
  setClass(classId) {
    this.classId = normalizeClass(classId);
    this.profile = PROFILES[this.classId];
    this.topSpeedKmh = TOP_SPEED_KMH[this.classId];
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
    this.engineDrag = 0; // deselerasi mesin terfilter (m/s²), bukan animasi
    this.frontLoad = STATIC_FRONT_LOAD; // distribusi beban ban; belakang = 1 - frontLoad
    this.suspF = 0;
    this.suspFv = 0;
    this.suspR = 0;
    this.suspRv = 0;
    this.wheelie = 0;
    this.wheelieVelocity = 0;
    this.wheelieCharge = 0;
    this.wheelspin = 0;
    this.wheelF = this.wheelF || 0;
    this.wheelR = this.wheelR || 0;
    this.surface = SURFACE.TRACK;
    this.rearSlide = 0; // 0..1, selip ban belakang saat hard braking (buritan oleng)
    // Blend pembatasan lean off-track: 0 = rebah bebas (aspal/runoff), 1 = dibatasi grass/gravel.
    // Dihaluskan per frame supaya motor tidak terangkat tegak seketika saat masuk permukaan lepas.
    this.offLean = 0;
    this.offLeanCap = OFF_TRACK_LEAN_CAP[SURFACE.GRASS];
    this.wallTouch = 0;
    this.draft = 0; // 0..1 slipstream dari motor di depan; diisi Race, selalu 0 di Time Attack
    this.maxLean = 0; // batas rebah pada langkah terakhir (dibaca AI)
    this.legWave = 0; // 0 = kaki di pijakan, 1 = kaki menjulur (leg wave)
    this.legSide = 0; // +1 = kaki kanan keluar, -1 = kaki kiri keluar
    this.legHold = 0;
    this.track.locate(this.x, this.z, p.i, this.loc);
    this.prevD = this.loc.d;
  }

  get heading() {
    return this.course - this.slip;
  }

  gearRpm(gear, v = this.v) {
    return (v / this.profile.gearTop[gear]) * RPM_LIMIT;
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

  updateThrottle(dt, throttle = 0) {
    const target = clamp(throttle, 0, 1);
    // Katup menutup lebih cepat dari bukaan: roll-off mengawali engine brake
    // sebelum titik pengereman, namun torsi mesin masih dibangun bertahap.
    this.throttle = approach(this.throttle, target, dt * (target > this.throttle ? 4.5 : 12.5));
  }

  updateRpm(dt) {
    const wheelRpm = this.gearRpm(this.gear);
    // Kopling slip saat start: rpm naik mengikuti gas walau roda masih pelan.
    const launch = RPM_IDLE + this.throttle * 6800;
    let rpmTarget = this.gear === 1 ? Math.max(wheelRpm, launch * (1 - clamp(this.v / 24, 0, 1)) + wheelRpm * 0.6) : wheelRpm;
    rpmTarget = clamp(rpmTarget * (1 + this.wheelspin * 0.08), RPM_IDLE, RPM_MAX);
    this.rpm += (rpmTarget - this.rpm) * (1 - Math.exp(-dt * 26));
  }

  /** Selama lampu merah hanya mesin yang hidup; roda, posisi, dan waktu fisika tetap terkunci. */
  rev(dt, throttle = 0) {
    this.updateThrottle(dt, throttle);
    this.updateRpm(dt);
  }

  /**
   * @param input { throttle:0..1, brake:0..1, rearBrake:0..1, touchBrake?:boolean, wheelie?:0..1, steer:-1..1 (kanan positif) }
   */
  step(dt, input) {
    this.time += dt;
    const { track, loc, profile } = this;
    const surf = GRIP[this.surface];
    const mu = surf.mu;
    const leanCap = OFF_TRACK_LEAN_CAP[this.surface] ?? null;
    const v = this.v;

    // ---- Transisi halus pembatasan lean grass/gravel ----
    // Saat masuk grass/gravel, blend naik perlahan (tau ~0,5 dtk) sehingga batas lean
    // bergerak dari sudut tikungan ke batas kecil secara bertahap; saat kembali ke
    // aspal/runoff, pembatasan dilonggarkan lebih cepat (tau ~0,22 dtk) tapi tetap mulus.
    if (leanCap !== null) this.offLeanCap = leanCap;
    const offLeanTarget = leanCap !== null ? 1 : 0;
    const offLeanRate = offLeanTarget > this.offLean ? 2.1 : 4.5;
    this.offLean += (offLeanTarget - this.offLean) * (1 - Math.exp(-dt * offLeanRate));

    // ---- Input keyboard (0/1) dihaluskan jadi input analog ----
    this.updateThrottle(dt, input.throttle);
    this.brakeF = approach(this.brakeF, input.brake, dt * (input.brake > this.brakeF ? (input.touchBrake ? 8 : 6) : 10));
    this.brakeR = approach(this.brakeR, input.rearBrake, dt * (input.rearBrake > this.brakeR ? 7 : 9));
    let sr = 3.6;
    if (input.steer === 0) sr = 4.6;
    else if (input.steer * this.steer < 0) sr = 6.5;
    this.steer = approach(this.steer, input.steer, (dt * sr) / TURN_RESPONSE_WEIGHT);

    // ---- Kemiringan ----
    const brakeLoad = clamp(this.brakeF, 0, 1);
    // Sudut rebah yang membuat radius belok = MIN_RADIUS: membatasi rebah saat pelan.
    let maxLean = Math.min(profile.maxLean * (0.45 + 0.55 * mu), Math.atan((v * v) / (MIN_RADIUS * G)));
    // Rem dan gas mengurangi rebah puncak, tapi tidak sampai menghalangi apex yang dalam.
    maxLean *= 1 - 0.13 * brakeLoad - 0.03 * this.throttle;
    // Di rumput/gravel rebah dibatasi kecil, tetapi batasnya dicampur secara halus
    // dari batas aspal ke batas kecil mengikuti `offLean` (transisi tidak mendadak).
    if (this.offLean > 0.001) {
      const cappedLean = Math.min(maxLean, this.offLeanCap);
      maxLean = maxLean + (cappedLean - maxLean) * this.offLean;
    }
    this.maxLean = maxLean;
    // Respons sedikit progresif: ketukan pendek = koreksi halus.
    const shaped = this.steer * (0.72 + 0.28 * Math.abs(this.steer));
    let target = shaped * maxLean;

    // Keyboard hanya on/off, jadi saat tombol ditahan motor direbahkan secukupnya untuk
    // mengikuti lengkung lintasan + sedikit ke arah dalam, bukan selalu rebah maksimum.
    // Bantuan ini hanya MENGURANGI rebah: masuk terlalu cepat tetap membuat motor melebar.
    if (this.assist && input.steer !== 0 && v > 3) {
      const dir = Math.sign(input.steer);
      const err = this.headingError();
      if (dir * this.steer > 0 && Math.abs(err) < 1) {
        const ahead = track.k[(loc.i + Math.round((v * 0.22) / track.ds)) % track.N];
        const kk = Math.max(0, dir * (loc.k * 0.5 + ahead * 0.5));
        // Pada kecepatan rendah aim diperbesar agar hairpin tetap bisa ditekuk
        // tanpa harus rebah berlebihan; pada kecepatan tinggi aim mengecil.
        const aim = (0.32 - 0.23 * clamp(v / 75, 0, 1)) * (1 + 0.6 * clamp(1 - v / 18, 0, 1));
        const want = v * kk + (aim + err * dir) / 0.7;
        const lim = Math.atan((Math.max(0, want) * v) / G);
        const mag = Math.abs(target);
        if (lim < mag) target = dir * (lim * ASSIST + mag * (1 - ASSIST));
      }
    }

    // Bantuan halus saat setir dilepas: motor merapikan arah agar sejajar lintasan lurus.
    if (this.assist && input.steer === 0 && v > 12 && this.surface <= SURFACE.KERB) {
      const err = this.headingError();
      if (Math.abs(err) < 0.4) {
        const fade = 1 - Math.abs(err) / 0.4;
        const want = err * v * 0.9 + v * v * loc.k * 0.55;
        target += clamp(Math.atan(want / G), -0.38, 0.38) * (0.3 + 0.7 * fade);
      }
    }

    const speedN = clamp(v / 92, 0, 1);
    // Di exit/chicane, blend peredaman berdasarkan selisih sudut, bukan sakelar
    // boolean saat target melewati sudut motor. Sakelar itu membuat percepatan
    // roll tiba-tiba berubah tepat ketika motor ditegakkan atau berganti sisi.
    const pickup = Math.max(
      smooth(Math.abs(this.lean) - Math.abs(target), 0, 0.14),
      smooth(-this.lean * target, 0, 0.1),
    );
    let wn = (9.4 - 2.5 * speedN) / TURN_RESPONSE_WEIGHT;
    // Gyroscopic roll inertia: saat cepat, turn-in dari tegak sedikit lebih
    // bertahap; kecepatan roll dan target apex tetap ditentukan fisika, bukan
    // lag tambahan pada model 3D. Pick-up/chicane tidak dibuat terlalu lambat.
    wn *= 1 - 0.075 * (1 - pickup) * smooth(v, 14, 50);
    wn *= 1 - 0.18 * brakeLoad;
    // Gas di exit sedikit menahan pick-up agar bobot motor tidak terasa tersentak;
    // saat masuk tikungan berikutnya pegas kembali ke respons turn-in biasa.
    wn *= 1 - 0.08 * pickup * smooth(this.throttle, 0.25, 0.85);
    // Di permukaan lepas pegas lebih lembut & lebih teredam: perubahan sudut berjalan
    // pelan dan tidak memantul saat motor "diangkat" menuju batas lean kecil.
    wn *= 1 - 0.28 * this.offLean;
    const zeta = 0.92 + 0.1 * pickup + 0.12 * this.offLean;
    const rollAccel = wn * wn * (target - this.lean) - 2 * zeta * wn * this.leanRate;
    // Batas momentum roll, BUKAN clamp mendadak pada sudut/laju: torsi yang
    // mempercepat roll berkurang mulus saat mendekati laju maksimum. Ketika
    // rider melepas/membalik kemudi, torsi pengereman roll tetap tersedia penuh
    // sehingga motor melewati tegak tanpa tertahan atau menyentak di plateau.
    const maxRollRate = 3.1;
    const torque = rollAccel * this.leanRate > 0
      ? 1 - smooth(Math.abs(this.leanRate), 2.4, maxRollRate) : 1;
    this.leanRate = clamp(this.leanRate + rollAccel * torque * dt, -maxRollRate, maxRollRate);
    this.lean += this.leanRate * dt;
    this.lean = clamp(this.lean, -1.12, 1.12);
    // Tidak ada koreksi paksa di sini: transisi ke batas grass/gravel sepenuhnya
    // lewat target yang di-blend dan pegas teredam di atas, sehingga sudut rebah
    // berubah perlahan dan smooth (laju dibatasi clamp leanRate ±3,1 rad/dtk).

    // ---- Belok: lean -> gaya sentripetal -> yaw rate ----
    const latMax = Math.tan(profile.maxLean) * G * mu * 1.02;
    let lat = clamp(Math.tan(this.lean) * G, -latMax, latMax);
    const tighten = 1 + 0.1 * this.brakeR * (v > 8 ? 1 : v / 8);
    let yaw = v > 0.3 ? (lat * tighten) / v : 0;
    // Ban belakang selip: buritan bergeser sehingga arah laju oleng kecil-kecil.
    if (this.rearSlide > 0.01) yaw += Math.sin(this.time * 10.5) * 0.06 * this.rearSlide;
    const yawCap = v / MIN_RADIUS;
    yaw = clamp(yaw, -yawCap, yawCap);
    // Yaw punya inersia tersendiri dari roll: ban membangun gaya lateral dan
    // massa motor berubah arah dalam puluhan milidetik, bukan berputar seketika
    // begitu lean bergeser. Nilai inilah yang mengintegrasikan jalur pemain/AI.
    this.yawRate = v > 0.3
      ? clamp(this.yawRate + (yaw - this.yawRate) * (1 - Math.exp(-dt * (23 - 4 * speedN))), -yawCap, yawCap)
      : 0;
    lat = this.yawRate * v;
    this.latAccel = lat;
    this.course -= this.yawRate * dt;
    const gripUse = clamp(Math.abs(lat) / latMax, 0, 1);
    const gripLeft = Math.sqrt(1 - 0.86 * gripUse * gripUse);

    // ---- Transmisi ----
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.shiftHold = Math.max(0, this.shiftHold - dt);
    this.autoShift(input);
    const wheelRpm = this.gearRpm(this.gear);
    this.updateRpm(dt);

    // ---- Gaya longitudinal (m/s^2) ----
    let drive = 0;
    const cut = this.shiftTimer > 0 || wheelRpm > RPM_LIMIT * 1.01;
    if (!cut && this.throttle > 0) {
      const ratio = ((RPM_LIMIT * Math.PI) / 30) / (profile.gearTop[this.gear] / profile.rearRadius);
      const torque = profile.torque * torqueCurve(Math.max(this.rpm, wheelRpm));
      drive = (this.throttle * torque * ratio * 0.95) / profile.rearRadius / profile.mass;
    }
    // Perpindahan beban dari percepatan tick sebelumnya membagi grip F/R.
    // Gas memakai ban belakang, rem depan memakai ban depan; engine braking
    // dan rem belakang BERSAMA-SAMA memakai sisa grip ban belakang. Semakin
    // miring, semakin kecil anggaran longitudinal pada kedua ban.
    const frontGrip = FRONT_TIRE_GRIP * mu * this.frontLoad * gripLeft;
    const rearGrip = REAR_TIRE_GRIP * mu * (1 - this.frontLoad) * gripLeft;
    const traction = Math.min(10.4 * mu * gripLeft, rearGrip);
    const excess = Math.max(0, drive - traction);
    const spinTarget = clamp(excess / 9, 0, 1) * (0.35 + 0.65 * gripUse);
    this.wheelspin += (spinTarget - this.wheelspin) * (1 - Math.exp(-dt * 8));
    drive = Math.min(drive, traction);

    // Saat pindah gigi slipper clutch melepas sebagian torsi balik, bukan
    // memutus engine brake seluruhnya lalu menyentaknya kembali.
    const clutch = this.shiftTimer > 0 ? 0.8 : 1;
    // Slipper clutch sedikit melepas torsi balik ketika ban belakang sudah
    // banyak menahan gaya lateral, supaya lepas gas di apex tidak mengunci ban.
    const engineTarget = (1 - this.throttle) * clutch * (1 - 0.3 * gripUse * gripUse)
      * engineBrakeFor(profile, this.gear, v);
    this.engineDrag += (engineTarget - this.engineDrag)
      * (1 - Math.exp(-dt * (engineTarget < this.engineDrag ? 12 : 8)));
    const upright = 1 + 0.55 * brakeLoad; // pembalap bangun saat mengerem = rem angin
    const aero = (profile.drag * upright * v * v * (1 - DRAFT_GAIN * this.draft)) / profile.mass;
    const rolling = 0.18 + v * 0.002;
    const scrub = 0.6 * gripUse * gripUse;
    const front = Math.min(this.brakeF * (input.touchBrake ? TOUCH_FRONT_BRAKE_FORCE : 10.2)
      * mu * (0.45 + 0.55 * gripLeft), frontGrip);
    const rearBrake = this.brakeR * 4.3 * mu * (0.4 + 0.6 * gripLeft) * (1 - 0.6 * this.brakeF);
    const rearDemand = this.engineDrag + rearBrake;
    const rear = Math.min(rearDemand, rearGrip);
    const offDrag = surf.drag * clamp(v / 22, 0, 1.7);
    const resist = aero + rolling + scrub + offDrag + front + rear;

    let nv = v + (drive - resist) * dt;
    if (nv < 0) nv = 0;
    // Batas kecepatan Moto2 tetap 308 km/jam, termasuk saat slipstream di
    // Quick Race. Profil lain tidak diubah (rekor/fisika lama tetap sama).
    if (this.classId === 'moto2') nv = Math.min(nv, this.topSpeedKmh / 3.6);
    const accel = (nv - v) / dt;
    this.v = nv;
    this.accel += (accel - this.accel) * (1 - Math.exp(-dt * 14));
    // Percepatan memindahkan gaya normal lewat tinggi pusat massa dan wheelbase;
    // filter percepatan di atas meredam sentakan input dan ganti gigi. Beban yang
    // sama menggerakkan suspensi SEKARANG dan membatasi grip pada tick berikutnya.
    this.frontLoad = clamp(STATIC_FRONT_LOAD - this.accel * CG_HEIGHT / (G * WHEELBASE), 0.12, 0.9);
    // Rear-slide berasal dari ban belakang yang kekurangan grip dan terangkat
    // saat pengereman keras, bukan sekadar dari tombol rem depan.
    const rearOver = Math.max(0, rearDemand - rearGrip) / Math.max(0.7, rearGrip);
    const lift = this.brakeF * clamp((this.frontLoad - 0.65) / 0.25, 0, 1);
    const slideTarget = clamp(0.35 * lift + 0.7 * rearOver, 0, 1) * clamp((v - 14) / 20, 0, 1);
    this.rearSlide += (slideTarget - this.rearSlide)
      * (1 - Math.exp(-dt * (slideTarget > this.rearSlide ? 6 : 2.4)));

    // ---- Slip belakang: buritan sedikit melebar saat gas/rem belakang berlebih ----
    const side = Math.sign(this.lean) * clamp(Math.abs(this.lean) * 2, 0, 1);
    let slipT = side * (this.wheelspin * 0.17 + this.brakeR * 0.13 * clamp(v / 20, 0, 1));
    // Pengereman keras membuat motor sedikit gelisah.
    const nervous = this.brakeF * clamp((v - 25) / 60, 0, 1);
    slipT += Math.sin(this.time * 17) * 0.011 * nervous + Math.sin(this.time * 11.3 + 1) * 0.008 * nervous;
    // Selip ban belakang saat hard braking: buritan bergeser keluar dan oleng,
    // dua frekuensi agar gerakannya tidak terasa seperti getaran seragam.
    if (this.rearSlide > 0.01) {
      slipT += this.rearSlide * (0.08 * Math.sin(this.time * 9.3) + 0.05 * Math.sin(this.time * 15.1 + 1.2));
    }
    this.slip += (slipT - this.slip) * (1 - Math.exp(-dt * 7));

    // ---- Integrasi posisi ----
    this.prevD = loc.d;
    this.x += Math.sin(this.course) * nv * dt;
    this.z += Math.cos(this.course) * nv * dt;
    track.locate(this.x, this.z, loc.i, loc);
    this.surface = track.surfaceAt(loc.i, loc.d);
    this.collideWall(dt);

    this.updateLegWave(dt, mu);
    this.updateSuspension(dt, surf, lat, input);
    this.wheelF += (nv / 0.3) * dt * (this.wheelie > 0.05 ? 0.98 : 1);
    this.wheelR += (nv / profile.rearRadius) * dt * (1 + this.wheelspin * 0.25) * (1 - 0.3 * this.brakeR);
  }

  /**
   * Leg wave khas MotoGP: kaki dalam menjulur hanya saat pengereman keras sebelum
   * masuk tikungan cepat/berat atau tikungan tajam (hairpin). Begitu motor mulai rebah
   * (masuk tikungan), kaki ditarik kembali ke pijakan.
   */
  updateLegWave(dt, mu) {
    const { track, loc } = this;
    const N = track.N;
    const ds = track.ds;
    let target = 0;
    let side = this.legSide;
    const onTrack = this.surface === SURFACE.TRACK || this.surface === SURFACE.KERB;
    // Histeresis: kaki boleh mulai menjulur saat tegak, tetapi ditarik kembali hanya
    // setelah motor cukup rebah (atau melewati titik masuk tikungan).
    const leanLimit = this.legWave > 0.05 ? 0.56 : 0.42;
    if (this.v > 8 && onTrack && this.wheelie < 0.12 && Math.abs(this.lean) < leanLimit) {
      for (const z of this.cornerZones) {
        const ahead = (z.start - loc.i + N) % N;
        if (ahead > N / 2) continue; // sudah melewati tikungan
        const dist = ahead * ds;
        // Jendela leg wave tumbuh mengikuti kecepatan: sekitar 1.5-2 dtk sebelum masuk tikungan.
        const win = z.sharp ? clamp(this.v * 1.7, 34, 115) : clamp(this.v * 2.0, 48, 150);
        if (dist > win) continue;
        // Tikungan tajam (hairpin) selalu memicu leg wave; tikungan hard braking
        // hanya jika pembalap benar-benar mengerem keras saat mendekat.
        if (!z.sharp) {
          // Harus benar-benar pengereman keras (ada tekanan rem + perlambatan nyata).
          const hardBrake = this.brakeF > 0.22 && (this.accel < -4.0 || this.brakeF > 0.45);
          if (!hardBrake) continue;
        }
        if (side !== 0 && z.dir !== side && this.legWave > 0.05) continue;
        target = 1;
        side = z.dir;
        break;
      }
    }
    // Tahan sesaat agar sinyal tidak berkedip saat tekanan rem sedikit berubah.
    if (target > 0) {
      if (side !== this.legSide && this.legWave > 0.05) {
        target = 0;
      } else {
        this.legSide = side;
        this.legHold = 0.16;
      }
    } else if (this.legHold > 0) {
      this.legHold -= dt;
      target = 1;
    }
    // Naik pelan supaya animasi "buka lutut dulu, baru gantung kaki" terlihat:
    // ~0,3 dtk untuk membuka memberi waktu bagi kedua fase pose di BikeModel.
    // Tarikan kembali tetap cepat agar kaki segera menapak sebelum motor rebah.
    const rate = target > this.legWave ? 3.4 : 7;
    this.legWave += clamp(target - this.legWave, -rate * dt, rate * dt);
    if (this.legWave < 0.001 && target === 0) {
      this.legWave = 0;
      this.legSide = 0;
    }
    void mu;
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
    this.wallTouch = Math.max(0, this.wallTouch - dt * 3);

    const limit = track.wallAt(loc.i, loc.d, loc.s) - 0.75;
    // Pada run-off lebar locate dapat memilih vertex garis tengah yang berbeda
    // saat motor menyilang tembok. Jangan koreksi berdasarkan offset d itu saja:
    // ukur jarak ke ruas dinding yang benar-benar digambar di koordinat dunia.
    if (track.nearestWall && Math.abs(loc.d) > limit - 3) {
      const sgn = Math.sign(loc.d) || 1;
      const wall = track.nearestWall(this.x, this.z, sgn, loc.i, this.wallProbe);
      const over = 0.75 - wall.gap;
      if (over > 0) this.pushWall(dt, sgn, over, null, wall);
    } else if (!track.nearestWall) {
      const over = Math.abs(loc.d) - limit;
      if (over > 0) {
        const sgn = Math.sign(loc.d);
        this.pushWall(dt, sgn, over, sgn * limit);
      }
    }

    // Bantalan ujung pitwall menonjol 0,6 m di luar ruas yang ditandai pit.wall.
    // Tanpa collider kotak ini motor dapat masuk ke dalam bantalan saat serong,
    // lalu semua ray kamera mengenai tembok tepat di posisi rider.
    const pit = track.pit;
    if (pit?.endCaps) {
      for (const cap of pit.endCaps) {
        const dx = this.x - cap.x, dz = this.z - cap.z;
        const along = dx * cap.tx + dz * cap.tz;
        const across = -dx * cap.tz + dz * cap.tx;
        if (Math.abs(along) > 2 || Math.abs(across) > 2) continue;
        let eAlong = along - clamp(along, -0.6, 0.6);
        let eAcross = across - clamp(across, -0.425, 0.425);
        let distance = Math.hypot(eAlong, eAcross);
        if (distance >= 0.75) continue;
        let over;
        if (distance < 1e-6) {
          // Sudah di dalam kotak: keluarkan melalui muka yang paling dekat.
          const longGap = 0.6 - Math.abs(along);
          const sideGap = 0.425 - Math.abs(across);
          if (longGap < sideGap) {
            eAlong = along < 0 ? -1 : 1;
            eAcross = 0;
            over = 0.75 + longGap;
          } else {
            eAlong = 0;
            eAcross = across < 0 ? -1 : 1;
            over = 0.75 + sideGap;
          }
        } else {
          eAlong /= distance;
          eAcross /= distance;
          over = 0.75 - distance;
        }
        const nx = cap.tx * eAlong - cap.tz * eAcross;
        const nz = cap.tz * eAlong + cap.tx * eAcross;
        this.pushWall(dt, pit.side, over, null, { nx, nz, heading: Math.atan2(nz, -nx) });
      }
    }

    // Dinding pemisah (pitwall) antara lintasan utama dan jalan pitlane.
    if (pit && pit.wall[loc.i]) {
      const wIn = pit.side * pit.wallIn[loc.i];
      const wOut = pit.side * pit.wallOut[loc.i];
      // Ukur menjauhi garis tengah, bukan mengasumsikan sisi kiri (d negatif).
      const lateral = pit.side * loc.d;
      if (pit.side * this.prevD <= (wIn + wOut) * 0.5) {
        const limit = wIn - 0.72;
        if (lateral > limit) this.pushWall(dt, pit.side, lateral - limit, pit.side * limit);
      } else {
        const limit = wOut + 0.72;
        if (lateral < limit) this.pushWall(dt, -pit.side, limit - lateral, pit.side * limit);
      }
    }
  }

  pushWall(dt, sgn, over, targetD, wall = null) {
    const { loc } = this;
    // Kembalikan ke dalam batas menurut normal ruas tembok; pitwall lurus
    // tetap menggunakan offset garis tengah seperti sebelumnya.
    this.x += (wall ? wall.nx : loc.tz * sgn) * over;
    this.z += (wall ? wall.nz : -loc.tx * sgn) * over;
    if (wall) this.track.locate(this.x, this.z, loc.i, loc);
    else loc.d = targetD;

    let err = wall ? this.course - wall.heading : this.headingError();
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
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

  updateSuspension(dt, surf, lat, input = {}) {
    const v = this.v;
    const s = this.loc.s;
    // Permukaan aspal: gelombang panjang + tekstur pendek; kerb & rumput jauh lebih kasar.
    const a = clamp(v / 30, 0, 1) * surf.rough;
    const bumpF = a * (Math.sin(s * 0.9) * 0.45 + Math.sin(s * 2.3 + 1.7) * 0.35 + Math.sin(s * 0.31) * 0.6);
    const s2 = s - 1.44;
    const bumpR = a * (Math.sin(s2 * 0.9) * 0.45 + Math.sin(s2 * 2.3 + 1.7) * 0.35 + Math.sin(s2 * 0.31) * 0.6);
    const load = Math.hypot(G, lat) / G - 1; // beban tambahan saat menikung
    const acc = this.accel / G;
    const transfer = this.frontLoad - STATIC_FRONT_LOAD;
    // Spring F/R merasakan pembagian gaya normal YANG SAMA dengan batas traksi.
    // Rem menekan fork dan melepas belakang; gas melakukan kebalikannya. Gaya
    // menikung menekan keduanya menurut beban masing-masing, bukan sama rata.
    const tF = clamp(transfer * 0.16 + load * 0.016 * this.frontLoad / STATIC_FRONT_LOAD
      + bumpF * 0.012, -0.045, 0.075);
    const tR = clamp(-transfer * 0.105 + load * 0.018 * (1 - this.frontLoad) / (1 - STATIC_FRONT_LOAD)
      + bumpR * 0.012, -0.045, 0.06);
    const kS = 330;
    const cS = 23;
    this.suspFv += (kS * (tF - this.suspF) - cS * this.suspFv) * dt;
    this.suspF += this.suspFv * dt;
    this.suspRv += (kS * (tR - this.suspR) - cS * this.suspRv) * dt;
    this.suspR += this.suspRv * dt;

    // Akselerasi biasa hanya meringankan depan beberapa sentimeter. Wheelie tinggi
    // perlu tahan ↓/tombol + gas pada laju tertentu; rem, belok tajam, kerikil,
    // atau lepas gas langsung memutus charge (sudutnya tetap turun secara halus).
    let target = 0;
    const straight = 1 - clamp(Math.abs(this.lean) / 0.6, 0, 1);
    if (acc > 0.8) target = clamp((acc - 0.8) * 0.45, 0, 0.1) * straight;
    else if (acc < -1.0) target = -clamp((-acc - 1.0) * 0.12, 0, 0.035) * straight;
    // MotoGP lebih cepat melewati jendela angkat: beri sedikit ruang ekstra pada
    // laju 150–200 km/jam, tanpa mengubah batas Moto3 atau mengangkatnya instan.
    const motogp = this.classId === 'motogp';
    const maxSpeed = motogp ? STANDING_WHEELIE.motogpMaxSpeed : STANDING_WHEELIE.maxSpeed;
    const ready = input.wheelie > 0.5 && this.throttle > 0.8
      && v > STANDING_WHEELIE.minSpeed && v < maxSpeed
      && Math.abs(this.lean) < 0.2 && this.brakeF < 0.08 && this.brakeR < 0.08
      && this.surface <= SURFACE.RUNOFF;
    this.wheelieCharge = clamp(this.wheelieCharge + dt * (ready ? 1 / (motogp ? 0.65 : 0.7) : -1 / 0.22), 0, 1);
    const wind = clamp((this.wheelieCharge - 0.28) / 0.72, 0, 1);
    const eased = wind * wind * (3 - 2 * wind);
    const speedWindow = clamp((v - STANDING_WHEELIE.minSpeed) / 8, 0, 1)
      * clamp((maxSpeed - v) / (motogp ? 12 : 9), 0, 1);
    target = Math.max(target, ready ? STANDING_WHEELIE.maxPitch * eased * speedWindow : 0);
    // Pegas kritis dengan batas laju pitch: motor terasa berat ketika naik.
    // Dari sudut lebih tinggi landing perlu sedikit lebih sigap, tetapi tetap
    // dibatasi per frame supaya roda/pose tidak jatuh mendadak.
    const omega = target > this.wheelie ? 4.2 : 7;
    this.wheelieVelocity = clamp(
      this.wheelieVelocity + (omega * omega * (target - this.wheelie) - 2 * omega * this.wheelieVelocity) * dt,
      -1.05, 0.6,
    );
    this.wheelie = clamp(this.wheelie + this.wheelieVelocity * dt, -0.04, STANDING_WHEELIE.maxPitch);
    if ((this.wheelie === STANDING_WHEELIE.maxPitch && this.wheelieVelocity > 0)
      || (this.wheelie === -0.04 && this.wheelieVelocity < 0)) this.wheelieVelocity = 0;
  }

  isOffTrack() {
    return Math.abs(this.loc.d) > HALF_WIDTH + 1.4;
  }
}
