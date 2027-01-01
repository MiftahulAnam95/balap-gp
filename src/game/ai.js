import { HALF_WIDTH, SURFACE } from './track.js';
import { LAT_MAX, brakeDecel, engineBrakeDecel, leanLimit, steerForLean } from './physics.js';

/**
 * Pembalap AI. Tanpa ketergantungan ke Three.js, jadi bisa diuji tanpa browser.
 *
 * AI TIDAK digerakkan di atas rel: ia memakai BikePhysics yang sama dengan pemain dan hanya
 * menghasilkan input { throttle, brake, rearBrake, steer } seperti keyboard. Karena itu
 * akselerasi, top speed, pengereman, sudut rebah, slipstream, dan batas grip-nya identik
 * dengan motor pemain; tingkat kesulitan hanya menentukan seberapa dekat ia berani ke batas.
 *
 * Tiga lapis keputusan:
 *  1. Garis  : garis balap minimum-curvature dari track.js (sama dengan jejak karet di aspal)
 *              + gaya pribadi (lebar pemakaian lintasan, sedikit variasi tiap lap)
 *              + offset lalu lintas `T` untuk menyalip / memberi ruang.
 *  2. Laju   : kelengkungan jalur yang DIRENCANAKAN -> kecepatan tikungan -> backward pass
 *              dengan model rem motor = titik rem. Jalur dalam yang sempit otomatis lebih
 *              pelan di apex, sehingga yang disalip punya peluang membalas di exit.
 *  3. Kemudi : pure pursuit ke titik di depan, diterjemahkan menjadi sudut rebah.
 */

const G = 9.81;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

/** Batas lateral yang dipakai AI: sedikit di dalam tepi aspal. */
const EDGE = HALF_WIDTH - 0.9;
const SEP_PASS = 1.9; // m, jarak samping yang dituju saat menyalip
const SEP_SIDE = 1.5; // m, jarak samping dasar; laju tinggi perlu ruang untuk inersia yaw/roll
const SIDE_ZONE = 3.6; // m, |selisih jarak| yang dianggap berdampingan
const PLAN_STEP = 2; // sampel lintasan per titik rencana (±4 m)
const PLAN_MAX = 150; // ±600 m: cukup untuk mengerem dari top speed
const THINK_DT = 1 / 40;
// Backward pass jauh di depan tetap konservatif: gigi di apex belum diketahui.
// Tepat sebelum rem, gunakan torsi balik dari gigi/kecepatan NYATA agar AI tak
// berkedip-kedip menekan rem yang tidak lagi diperlukan setelah downshift.
const PASSIVE_PLAN = 1.2;
const passiveDecel = (v, gripUse, gear, classId) => 0.18 + 0.9
  * engineBrakeDecel(v, gear, classId) * (1 - 0.3 * gripUse * gripUse);
const BRAKE_BAND = 1.6; // m/s di bawah kurva pengereman tempat rem mulai ditekan
// Gaya lateral yang tersedia turun saat rem ditekan (rebah maksimum berkurang).
const LAT_FREE = Math.tan(leanLimit(0, 0)) * G;
const LAT_BRAKED = Math.tan(leanLimit(1, 0)) * G;

/** Gaya lateral AI 100% (m/s²); fisika motor memungkinkan ±20, sisanya cadangan koreksi. */
export const AI_LAT_FULL = 19.15;
const AI_LAT_BASE = 17.2; // pertahankan karakter 0–80%; peningkatan fokus pada ahli 100%
const AI_LAT_CAP = 19.45; // termasuk variasi karakter rider, tetap di bawah batas ban

/** Persentase kesulitan (0..100) -> kemampuan. Semakin besar semakin cepat & semakin rapi. */
export function difficultyProfile(percent) {
  const s = clamp(percent / 100, 0, 1);
  const pace = lerp(0.64, 1, s);
  // Keahlian puncak baru terasa pada 82–100%, bukan dengan menaikkan top speed
  // atau mengejar posisi pemain. Garis/rem/exit lebih presisi, tetap di batas ban.
  const elite = clamp((s - 0.82) / 0.18, 0, 1) ** 2;
  return {
    skill: s,
    aLat: AI_LAT_BASE * pace * pace + (AI_LAT_FULL - AI_LAT_BASE) * elite,
    brake: lerp(0.44, 0.92, s) + 0.035 * elite, // titik rem lebih dalam tanpa rem fiktif
    power: lerp(0.74, 1, clamp(s / 0.7, 0, 1)), // bukaan gas maksimum di trek lurus
    exit: lerp(0.34, 0.66, s) + 0.03 * elite, // buka gas sambil mulai menegakkan motor
    wander: lerp(0.5, 0.07, s) - 0.025 * elite, // ketepatan racing line
    noise: lerp(0.032, 0.005, s) - 0.002 * elite,
    reaction: lerp(0.5, 0.14, s) - 0.03 * elite,
    fight: lerp(0.06, 0.016, s), // tambahan laju saat membalas salipan
  };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class AIDriver {
  /**
   * @param track hasil createTrack()
   * @param physics BikePhysics yang dikendarai
   * @param {{percent?:number, seed?:number, paceBias?:number, aggression?:number}} [opts]
   */
  constructor(track, physics, { percent = 50, seed = 1, paceBias = 0, aggression = 0.7 } = {}) {
    this.track = track;
    this.p = physics;
    this.me = null; // entri rider milik Race (untuk mengenali diri sendiri di daftar lawan)
    physics.assist = false;
    physics.auto = true;
    const rand = (this.rand = mulberry32(seed));
    this.paceBias = paceBias;
    this.aggression = aggression;
    this.cruise = false; // lap pendinginan setelah finish
    // Gaya pribadi: seberapa lebar lintasan dipakai + gelombang kecil yang beda tiap rider.
    this.lineScale = 0.94 + 0.06 * rand();
    // Panjang gelombang ratusan meter: posisi masuk/apex tiap tikungan sedikit berbeda, tetapi
    // di trek lurus 300 km/h motor tidak terlihat zig-zag.
    this.w1 = (Math.PI * 2) / (260 + 220 * rand());
    this.w2 = (Math.PI * 2) / (130 + 100 * rand());
    this.ph1 = rand() * 6.283;
    this.ph2 = rand() * 6.283;
    this.ph3 = rand() * 6.283;
    this.tLook = 0.6 + 0.06 * rand(); // dtk, jarak pandang kemudi
    this.input = { throttle: 0, brake: 0, rearBrake: 0, steer: 0 };
    this.aim = {};
    this.kk = new Float32Array(PLAN_MAX + 1);
    this.vc = new Float32Array(PLAN_MAX + 1);
    this.vp = new Float32Array(PLAN_MAX + 1);
    this.setDifficulty(percent);
    this.reset();
  }

  setDifficulty(percent) {
    this.percent = percent;
    this.prof = difficultyProfile(percent);
  }

  reset() {
    this.time = 0;
    this.clock = this.rand() * THINK_DT; // jadwal berpikir tiap rider tidak berbarengan
    this.T = 0; // offset lalu lintas yang sedang dijalani (m, relatif garis sendiri)
    this.dev = 0; // posisi lateral saat ini relatif garis balap dasar
    this.passSide = 0; // -1 kiri, +1 kanan, 0 tidak sedang menyalip
    this.passTimer = 0;
    this.cooldown = 0;
    this.fire = 0; // 0..1 semangat membalas setelah disalip
    this.fightTime = 0; // dtk sejak disalip; membatasi lamanya serangan balik
    this.rival = null;
    this.vFree = 0;
    this.cornerDir = 0;
    this.braking = false;
    this.sideLo = -Infinity; // batas lateral karena motor yang sedang berdampingan
    this.sideHi = Infinity;
    this.input.throttle = this.input.brake = this.input.steer = 0;
  }

  /** Dipanggil Race saat rider ini baru saja disalip `other`. */
  onPassedBy(other) {
    if (this.cruise) return;
    this.rival = other;
    this.fire = 1;
    this.fightTime = 0;
    this.cooldown = 0;
  }

  // ---------------------------------------------------------------- Garis
  /** Garis balap dasar (track.line) di jarak s, diinterpolasi agar titik bidik tidak meloncat. */
  baseLine(s) {
    const { line, N, ds } = this.track;
    const f = s / ds;
    const fl = Math.floor(f);
    const i = ((fl % N) + N) % N;
    const j = (i + 1) % N;
    return line[i] + (line[j] - line[i]) * (f - fl);
  }

  /** Penyimpangan pribadi dari garis dasar di jarak s. */
  own(s) {
    const base = this.baseLine(s);
    const t = this.time * 0.021; // bergeser pelan: tidak ada dua lap yang persis sama
    const wave = Math.sin(s * this.w1 + this.ph1 + t) + 0.35 * Math.sin(s * this.w2 + this.ph2 - t * 1.7);
    return base * (this.lineScale - 1) + this.prof.wander * 0.74 * wave;
  }

  /** Faktor <= 1 pada kecepatan tikungan: kesalahan kecil yang bergeser sepanjang lintasan. */
  noise(s) {
    return 1 - this.prof.noise * (0.5 + 0.5 * Math.sin(s * 0.0131 + this.ph3 + this.time * 0.017));
  }

  // ---------------------------------------------------------------- Lalu lintas
  /** Sisi (-1 kiri / +1 kanan) yang cukup lega untuk melewati lawan; 0 bila tidak ada. */
  pickSide(oDev, oIndex) {
    const { line, N, ds } = this.track;
    let roomR = Infinity;
    let roomL = Infinity;
    for (let x = 0; x <= 48; x += 12) {
      const i = (oIndex + Math.round(x / ds)) % N;
      const d = clamp(line[i] + oDev, -EDGE, EDGE);
      roomR = Math.min(roomR, EDGE - d);
      roomL = Math.min(roomL, EDGE + d);
    }
    const need = SEP_PASS - 0.3;
    // Sisi yang sudah dipilih dipertahankan; bila tertutup, salipan dibatalkan (bukan pindah sisi mendadak).
    if (this.passSide) return (this.passSide > 0 ? roomR : roomL) >= need ? this.passSide : 0;
    const here = Math.sign(this.dev - oDev);
    const score = (side, room) =>
      (room >= need ? 0 : -100) + 0.2 * Math.min(room, 6) +
      (side === this.cornerDir ? 1.3 * this.aggression : 0) + (side === here ? 0.6 : 0);
    const r = score(1, roomR);
    const l = score(-1, roomL);
    if (Math.max(r, l) < -50) return 0;
    return r >= l ? 1 : -1;
  }

  /** Tentukan offset lalu lintas yang diinginkan + batas kecepatan karena motor di depan. */
  traffic(riders, own0) {
    const { p, track } = this;
    const { length } = track;
    const v = p.v;
    const s0 = p.loc.s;
    const fight = this.fire > 0.05 && !this.cruise;
    const look = clamp(14 + v * 0.55, 18, 70);
    let want = own0; // posisi yang diinginkan relatif garis dasar; default = garis sendiri
    let vCap = Infinity;
    let lo = -Infinity;
    let hi = Infinity;
    let blocker = null;
    let bGap = Infinity;
    let bDev = 0;
    let rivalAhead = null;
    this.sideLo = -Infinity;
    this.sideHi = Infinity;
    let rivalGap = 0;
    let rivalDev = 0;

    for (const o of riders) {
      if (o === this.me) continue;
      const q = o.physics;
      let g = q.loc.s - s0;
      if (g > length / 2) g -= length;
      else if (g < -length / 2) g += length;
      if (o === this.rival) {
        // Sudah membalas (rival tertinggal) atau rival terlalu jauh: semangatnya mereda lebih cepat.
        if (g < -8 || g > 90) this.fire = Math.min(this.fire, 0.35);
        // Selama rival masih dalam jangkauan, serangan tidak kendur; dibatasi ±30 dtk agar
        // tidak menjadi rubber band: setelah itu AI kembali ke kemampuan aslinya.
        else if (g > 0 && g < 35 && this.fire > 0 && this.fightTime < 30) this.fire = Math.max(this.fire, 0.7);
        if (g > SIDE_ZONE && g < 55) {
          rivalAhead = o;
          rivalGap = g;
          rivalDev = q.loc.d - this.baseLine(q.loc.s);
        }
      }
      // Motor yang jauh lebih lambat (atau berhenti) harus terlihat dari jauh: ±2,6 dtk sebelum kontak.
      if (g < -SIDE_ZONE || g > Math.max(look, Math.min(220, (v - q.v) * 2.6 + 8))) continue;
      if (Math.abs(q.loc.d) > HALF_WIDTH + 2.5) continue; // di luar lintasan: bukan halangan
      const oDev = q.loc.d - this.baseLine(q.loc.s);
      if (g < SIDE_ZONE) {
        // Berdampingan: kecepatan tinggi menuntut sedikit ruang ekstra karena
        // lean/yaw bermomentum; bukan menarik posisi motor keluar dari fisika.
        const room = SEP_SIDE + Math.min(0.32, v * 0.005);
        const side = this.dev !== oDev ? Math.sign(this.dev - oDev) : this.passSide || 1;
        if (side > 0) lo = Math.max(lo, oDev + room);
        else hi = Math.min(hi, oDev - room);
        // Batas yang sama dalam posisi lintasan sebenarnya, dipakai langsung oleh kemudi:
        // racing line yang menyeberang tidak boleh menarik AI ke badan motor di sebelahnya.
        // Gerak samping motor itu 0,3 dtk ke depan ikut diperhitungkan.
        const drift = -q.v * Math.sin(q.headingError()) * 0.3;
        if (side > 0) this.sideLo = Math.max(this.sideLo, q.loc.d + room + Math.max(0, drift));
        else this.sideHi = Math.min(this.sideHi, q.loc.d - room + Math.min(0, drift));
        // Masih segaris dengan motor yang sedikit di depan (belum benar-benar berdampingan):
        // jangan menabrak buritannya selagi bergeser ke samping.
        if (g > 1.6 && Math.abs(this.dev - oDev) < 0.8) vCap = Math.min(vCap, q.v + (g - 2.7) * 2);
      } else if (g < bGap && (Math.abs(oDev - this.dev) < 1.7 || Math.abs(oDev - (own0 + this.T)) < 1.5)) {
        blocker = o;
        bGap = g;
        bDev = oDev;
      }
    }

    if (blocker && !this.cruise) {
      const q = blocker.physics;
      const closing = v - q.v;
      const ttc = (bGap - 2.3) / Math.max(closing, 0.05); // dtk hingga menyentuh
      const faster = this.vFree > q.v + (fight ? -0.5 : 0.8);
      // Sisi yang lega untuk lewat (belum tentu langsung dipakai).
      let side = 0;
      if (faster && (this.passSide !== 0 || this.cooldown <= 0)) {
        side = this.pickSide(bDev, q.loc.i);
        if (!side && this.passSide) {
          // Celah tertutup sebelum sempat sejajar: batalkan, coba lagi sebentar kemudian.
          this.passSide = 0;
          this.cooldown = fight ? 0.4 : 1;
        }
      }
      const trigger = ttc < (fight ? 2.4 : 1.7) || bGap < (fight ? 9 : 6.5);
      if (side && (this.passSide !== 0 || trigger)) {
        if (side !== this.passSide) this.passTimer = 1.2;
        this.passSide = side;
        want = bDev + side * (fight ? SEP_PASS - 0.15 : SEP_PASS);
      } else if (faster && bGap < 42 && this.cornerDir === 0) {
        // Trek lurus dan belum cukup dekat: tempel di belakangnya untuk slipstream.
        want = lerp(own0, bDev, 0.85);
      }
      // Selama belum ada ruang di samping, kecepatan dibatasi oleh motor di depan. Bila ada
      // sisi yang lega, AI dibiarkan mendekat membawa momentum (itulah cara menyalip); bila
      // tidak, ia menjaga jarak ikut yang wajar.
      if (Math.abs(this.dev - bDev) < 1.25) {
        const gMin = side ? 2.9 + 0.03 * v : fight ? 3.6 + 0.05 * v : 4.2 + 0.08 * v;
        vCap = q.v + clamp((bGap - gMin) * 1.5, -5, side ? 14 : 10);
        // Tanpa celah untuk lewat, selisih kecepatan besar harus sudah direm dari jauh. Begitu
        // juga saat pelan (mis. motor mogok di grid): motor sulit bergeser ke samping di
        // kecepatan rendah, jadi AI mendekat dengan kecepatan yang masih bisa dihentikan.
        if (!side || v < 14) vCap = Math.min(vCap, Math.sqrt(q.v * q.v + 15 * Math.max(0, bGap - gMin)));
      }
    } else if (blocker) {
      // Lap pendinginan: cukup jaga jarak.
      vCap = blocker.physics.v + clamp((bGap - 8) * 1.2, -5, 4);
    } else {
      if (this.passTimer <= 0) this.passSide = 0;
      // Baru disalip dan rival ada di depan pada lajur lain: masuk ke slipstream-nya di trek lurus.
      if (fight && rivalAhead && this.cornerDir === 0 && rivalGap < 45) want = lerp(own0, rivalDev, 0.85);
    }

    // Motor yang berdampingan membatasi ke mana boleh bergeser.
    if (lo > hi) want = (lo + hi) / 2;
    else want = clamp(want, lo, hi);
    return { want, vCap };
  }

  // ---------------------------------------------------------------- Berpikir (40 Hz)
  think(riders) {
    const { p, track, prof } = this;
    const { N, ds, k, line, lineK } = track;
    const v = p.v;
    const s0 = p.loc.s;
    const i0 = p.loc.i;
    const dt = THINK_DT;
    this.passTimer = Math.max(0, this.passTimer - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.fire > 0) {
      this.fightTime += dt;
      this.fire = Math.max(0, this.fire - dt / (11 + 7 * this.aggression));
    }

    this.dev = p.loc.d - this.baseLine(s0);
    const own0 = this.own(s0);
    const { want, vCap } = riders ? this.traffic(riders, own0) : { want: own0, vCap: Infinity };

    // Offset bergeser dengan laju terbatas; makin pelan saat ban sedang dipakai penuh untuk menikung.
    const gripUse = Math.min(1, Math.abs(p.latAccel) / LAT_MAX);
    const rate = 2.9 * (1 - 0.6 * gripUse) * dt;
    this.T += clamp(want - own0 - this.T, -rate, rate);

    // ---- Kemampuan saat ini (kesulitan + karakter + semangat membalas)
    const fire = this.cruise ? 0 : this.fire;
    const pace = (1 + this.paceBias) * (1 + prof.fight * fire * (0.6 + 0.4 * this.aggression));
    // Kalex 61° dan Honda 58°: jangan merencanakan apex dengan grip Ducati 64°.
    const classCap = p.classId === 'moto3' ? 18.2 : p.classId === 'moto2' ? 17.5 : AI_LAT_CAP;
    const aLat = this.cruise ? 6.5 : Math.min(classCap, prof.aLat * pace * pace);
    const brakeSkill = this.cruise ? 0.4 : Math.min(0.98, prof.brake + 0.05 * fire);
    const power = this.cruise ? 0.45 : lerp(prof.power, 1, fire);

    // ---- Rencana: kelengkungan jalur yang akan dilalui -> kecepatan tikungan
    const dx = ds * PLAN_STEP;
    const n = clamp(Math.ceil((80 + (v * v) / 12) / dx), 26, PLAN_MAX);
    const lam = Math.max(14, v * 0.9); // m, jarak untuk kembali ke jalur yang diinginkan
    const e0 = this.dev - own0 - this.T;
    const kMove = (0.6 * Math.abs(e0)) / (lam * lam); // kelengkungan tambahan karena pindah lajur
    const { kk, vc, vp } = this;
    let cornerDir = 0;
    for (let j = 0; j <= n; j++) {
      const i = (i0 + j * PLAN_STEP) % N;
      const x = j * dx;
      const e = Math.exp(-x / lam);
      const s = s0 + x;
      const d = clamp(line[i] + this.own(s) + this.T + e0 * e, -EDGE, EDGE);
      // Di garis balap berlaku kelengkungan garis balap; makin jauh menyimpang, jalur makin
      // mirip "mengikuti lajur" sejajar lintasan, yang lebih tajam di sisi dalam.
      // Penyimpangan kecil (< 0,45 m) masih dianggap di garis balap: laju tidak naik-turun
      // hanya karena posisi apex sedikit berbeda.
      const w = clamp((Math.abs(d - line[i]) - 0.45) / 2.5, 0, 1);
      const kc = k[i];
      const lane = kc / Math.max(0.35, 1 - d * kc);
      const curv = Math.abs(lineK[i] * (1 - w) + lane * w) + kMove * e;
      kk[j] = curv;
      vc[j] = Math.sqrt(aLat / Math.max(curv, 1e-4)) * this.noise(s);
      if (!cornerDir && x < 170 && Math.abs(kc) > 0.006) cornerDir = Math.sign(kc);
    }
    this.cornerDir = cornerDir;

    // ---- Backward pass: kecepatan tertinggi yang masih bisa direm untuk tiap titik di depan
    vp[n] = vc[n];
    for (let j = n - 1; j >= 0; j--) {
      const vn = vp[j + 1];
      const lat = vn * vn * kk[j + 1];
      // Rem yang boleh ditekan saat ban juga dipakai menikung (trail braking).
      const b = Math.min(brakeSkill, clamp((LAT_FREE * 0.95 - lat) / (LAT_FREE - LAT_BRAKED), 0.04, 1));
      const dec = brakeDecel(vn, b, Math.min(1, lat / LAT_MAX)) + PASSIVE_PLAN;
      const lim = Math.sqrt(vn * vn + 2 * dec * dx);
      vp[j] = vc[j] < lim ? vc[j] : lim;
    }

    // ---- Gas & rem
    const jt = Math.min(n - 1, Math.round((v * 0.2) / dx)); // antisipasi jeda tuas gas/rem
    let vT = vp[jt];
    this.vFree = vT;
    if (vCap < vT) vT = vCap;
    if (p.surface >= SURFACE.GRASS) vT = Math.min(vT, 21); // keluar lintasan: kembali pelan-pelan
    const over = v - vT;
    const planDec = vp[jt] > vp[jt + 1] ? (vp[jt] * vp[jt] - vp[jt + 1] * vp[jt + 1]) / (2 * dx) : 0;
    let ff = 0; // tekanan rem yang diminta rencana di titik ini
    if (planDec > 0) {
      const aero = brakeDecel(v, 0, gripUse);
      const coast = aero + passiveDecel(v, gripUse, p.gear, p.classId);
      ff = clamp((planDec - coast) / (brakeDecel(v, 1, gripUse) - aero), 0, 1);
    }
    let throttle = 0;
    let brake = 0;
    // Rem naik mulus dari nol saat motor mendekati kurva pengereman dari bawah (pita selebar
    // BRAKE_BAND m/s), dan baru dilepas setelah rencana tidak lagi meminta melambat. Pita
    // yang sempit membuat rem berkedip: tiap turun gigi (engine brake melonjak) motor jatuh
    // di bawah kurva lalu rem dilepas-tekan lagi, dan pembalap terlihat mengangguk-angguk.
    this.braking = this.braking
      ? over > -BRAKE_BAND && (ff > 0.03 || over > 0.2)
      : over > 0.9 || (ff > 0.12 && over > -BRAKE_BAND * 0.75);
    // Zona rem: rencana sedang meminta melambat dan motor sudah dekat kurva pengereman.
    // Di sini gas tidak dibuka lagi (roll-off dulu, baru rem), jadi tidak ada gas-rem-gas.
    const zone = ff > 0.08 && v - this.vFree > -BRAKE_BAND - 0.6;
    if (this.braking) {
      const blend = ff > 0.03 ? clamp((over + BRAKE_BAND) / BRAKE_BAND, 0, 1) : 1;
      brake = clamp(ff * blend + Math.max(0, over - 0.2) * 0.4, 0, 1);
    } else if (over <= 0.15 && !zone) {
      // Gas dibuka bertahap saat motor mulai tegak, seperti pembalap sungguhan di exit tikungan.
      const leanCap = lerp(1, prof.exit, clamp((gripUse - 0.55) / 0.4, 0, 1));
      throttle = Math.min(clamp(0.2 - over * 0.7, 0, 1), leanCap, power);
    }
    // Di antara keduanya (sedikit terlalu cepat): gas ditutup saja, engine brake yang bekerja.
    this.input.throttle = throttle;
    // Tuas rem dihaluskan (±0,08 dtk); saat gas dibuka, rem langsung dilepas.
    this.input.brake = throttle > 0 ? 0 : this.input.brake + (brake - this.input.brake) * 0.3;
  }

  /** Jaga posisi lateral `d` di luar ruang motor yang berdampingan; di tengah bila diapit. */
  beside(d) {
    if (this.sideLo > this.sideHi) return (this.sideLo + this.sideHi) / 2;
    return clamp(d, this.sideLo, this.sideHi);
  }

  // ---------------------------------------------------------------- Kemudi (tiap langkah fisika)
  steer() {
    const { p } = this;
    const v = p.v;
    const s0 = p.loc.s;
    const look = clamp(v * this.tLook, 7, 48);
    const lam = Math.max(14, v * 0.9);
    const e0 = p.loc.d - this.baseLine(s0) - this.own(s0) - this.T;
    const sAim = s0 + look;
    const free = this.baseLine(sAim) + this.own(sAim) + this.T + e0 * Math.exp(-look / lam);
    const dAim = clamp(this.beside(free), -EDGE, EDGE);
    const a = this.track.pose(sAim, dAim, this.aim);
    const dx = a.x - p.x;
    const dz = a.z - p.z;
    // Posisi titik bidik di sumbu kanan motor -> kelengkungan busur yang melewatinya.
    const y = -dx * Math.cos(p.course) + dz * Math.sin(p.course);
    const curv = (2 * y) / Math.max(1, dx * dx + dz * dz);
    const lat = clamp(v * v * curv, -LAT_MAX, LAT_MAX);
    return steerForLean(Math.atan(lat / G) / Math.max(0.02, p.maxLean));
  }

  /** Input untuk satu langkah fisika. `riders` = daftar rider Race (boleh null saat sendirian). */
  read(dt, riders = null) {
    this.time += dt;
    this.clock -= dt;
    if (this.clock <= 0) {
      this.clock += THINK_DT;
      this.think(riders);
    }
    this.input.steer = this.steer();
    return this.input;
  }
}
