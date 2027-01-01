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
 * Pilihan lajur/target ditahan pada 8 Hz; keselamatan & rencana rem 40 Hz;
 * steer tetap dibaca pada setiap langkah fisika 120 Hz.
 */

const G = 9.81;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (v, a, b) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Batas lateral yang dipakai AI: sedikit di dalam tepi aspal. */
const EDGE = HALF_WIDTH - 0.9;
const SEP_SIDE = 1.5; // m, ruang badan rider yang sedang rebah berdampingan
const SIDE_ZONE = 3.8; // m, |selisih jarak| yang dianggap berdampingan
const PASS_CLEAR = 5; // m, roda belakang harus benar-benar melewati motor yang disalip
const PLAN_STEP = 2; // sampel lintasan per titik rencana (±4 m)
const PLAN_MAX = 150; // ±600 m: cukup untuk mengerem dari top speed
const THINK_DT = 1 / 40; // kontrol laju/garis & pengamatan keselamatan
const TACTIC_DT = 1 / 8; // keputusan salip/ikuti/bertahan; bukan tiap langkah fisika

// Kepribadian mengubah ruang, jarak mengikuti, waktu menyerang, dan keputusan di entry;
// skill/kemampuan menikung tetap ditentukan difficultyProfile, bukan top speed kepribadian.
const STYLES = Object.freeze({
  aggressive: { aggression: 0.95, space: 1.82, headway: 0.065, trigger: 2.3, entry: 0.85 },
  balanced: { aggression: 0.76, space: 1.92, headway: 0.085, trigger: 1.9, entry: 1.15 },
  defensive: { aggression: 0.58, space: 2.08, headway: 0.12, trigger: 1.55, entry: 1.6 },
});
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
   * @param {{percent?:number, seed?:number, paceBias?:number, aggression?:number, style?:'aggressive'|'balanced'|'defensive'}} [opts]
   */
  constructor(track, physics, { percent = 50, seed = 1, paceBias = 0, aggression, style } = {}) {
    this.track = track;
    this.p = physics;
    this.me = null; // entri rider milik Race (untuk mengenali diri sendiri di daftar lawan)
    physics.assist = false;
    physics.auto = true;
    const rand = (this.rand = mulberry32(seed));
    this.paceBias = paceBias;
    this.style = Object.prototype.hasOwnProperty.call(STYLES, style) ? style
      : aggression >= 0.86 ? 'aggressive' : aggression <= 0.66 ? 'defensive' : 'balanced';
    this.tactics = STYLES[this.style];
    this.aggression = aggression ?? this.tactics.aggression;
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
    this.tacticClock = 0;
    this.T = 0; // offset lalu lintas yang sedang dijalani (m, relatif garis sendiri)
    this.dev = 0; // posisi lateral saat ini relatif garis balap dasar
    this.intent = 'race'; // race / follow / defend / pass / hold
    this.passSide = 0; // -1 kiri, +1 kanan, 0 tidak sedang menyalip
    this.passTarget = null; // rider yang disalip; jangan lepas hanya karena keluar dari filter depan
    this.passGoal = 0;
    this.passAge = 0;
    this.passNearestGap = Infinity;
    this.holdGoal = 0;
    this.cooldown = 0;
    this.near = []; // buffer pengamatan dipakai ulang; tidak dialokasikan per frame
    this.nearCount = 0;
    this.fire = 0; // 0..1 semangat membalas setelah disalip
    this.fightTime = 0; // dtk sejak disalip; membatasi lamanya serangan balik
    this.rival = null;
    this.vFree = 0;
    this.cornerDir = 0;
    this.cornerDist = Infinity;
    this.braking = false;
    this.sideLo = -Infinity; // batas lateral nyata karena motor berdampingan
    this.sideHi = Infinity;
    this.launch = null; // hanya diaktifkan oleh Race sesudah ditempatkan di kotak grid
    this.launchBlend = 1;
    this.input.throttle = this.input.brake = this.input.steer = 0;
  }

  /** Kunci jalur awal pada kotak grid; bukan timer start seragam. */
  armLaunch() {
    const { p, track } = this;
    let corner = Infinity;
    for (const c of track.corners) {
      const ahead = (c.start * track.ds - p.loc.s + track.length) % track.length;
      corner = Math.min(corner, ahead);
    }
    this.launch = { s: p.loc.s, d: p.loc.d, corner };
    this.launchBlend = 0;
    this.intent = 'launch';
  }

  /** Pelepasan grid berdasarkan ruang, kecepatan, dan jarak ke T1, bukan jeda kaku. */
  updateLaunch(own0) {
    if (!this.launch) return;
    const { p, track, launch } = this;
    const distance = (p.loc.s - launch.s + track.length) % track.length;
    const traveled = distance < track.length / 2 ? distance : 0; // kontak mundur bukan satu lap penuh
    const shift = Math.abs(launch.d - this.baseLine(p.loc.s) - own0);
    // Perpindahan empat meter pada motor cepat butuh jarak lebih panjang: saat
    // masih pelan, akselerasi lurus lebih dahulu dari kotak yang ditempati.
    const merge = 10 + 0.95 * p.v + 1.8 * shift;
    const natural = smooth(traveled, 3, merge) * smooth(p.v, 3, 11);
    // Grid dekat tikungan tak boleh memaksakan jalur lurus sampai apex. Radius
    // perubahan lajur dan jarak antisipasi ikut bertambah bersama kecepatan.
    const lead = 12 + 1.4 * p.v + 2 * shift;
    const corner = smooth(lead + 25 - (launch.corner - traveled), 0, 35);
    const desired = Math.max(natural, corner);
    // Ketika celah baru terbuka setelah lama tertahan, jangan lompat dari
    // jalur grid ke racing line dalam satu tick. Blend mengikuti jarak fisik
    // yang sanggup ditempuh motor pada kecepatan ini, termasuk urgensi T1.
    const mergeLength = Math.max(16, 8 + 0.95 * p.v + 1.8 * shift);
    const advance = p.v * THINK_DT * (1 + 0.6 * corner) / mergeLength;
    const next = Math.min(Math.max(this.launchBlend, desired), this.launchBlend + advance);
    if (next > this.launchBlend) {
      // Cek LANGKAH lateral berikutnya, bukan menolak seluruh jalur sampai
      // racing line hanya karena rider masih jauh di lajur tujuan. Selama
      // rider bersebelahan, langkah yang benar-benar berisiko tetap ditahan.
      const goal = lerp(launch.d, this.baseLine(p.loc.s) + own0 + this.T, next) - this.baseLine(p.loc.s);
      if (this.corridor(goal).clear) this.launchBlend = next;
    }
    if (this.launchBlend >= 0.999) {
      this.launchBlend = 1;
      this.launch = null;
      this.tacticClock = 0; // lakukan pemilihan strategi pada siklus kontrol ini
    }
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
  /** Arah dan jarak tikungan berikutnya diketahui SEBELUM keputusan traffic. */
  previewCorner() {
    const { k, N, ds } = this.track;
    this.cornerDir = 0;
    this.cornerDist = Infinity;
    for (let x = 0; x < 170; x += ds * 4) {
      const i = (this.p.loc.i + Math.round(x / ds)) % N;
      if (Math.abs(k[i]) > 0.006) {
        this.cornerDir = Math.sign(k[i]);
        this.cornerDist = x;
        break;
      }
    }
  }

  /** Empat lawan diamati sekali per siklus kontrol; buffer dipakai ulang. */
  sense(riders) {
    const { p, track, near } = this;
    let count = 0;
    for (const rider of riders ?? []) {
      if (rider === this.me || rider.physics === p) continue;
      const q = rider.physics;
      let gap = q.loc.s - p.loc.s;
      if (gap > track.length / 2) gap -= track.length;
      else if (gap < -track.length / 2) gap += track.length;
      if (rider === this.rival) {
        if (gap < -8 || gap > 90) this.fire = Math.min(this.fire, 0.35);
        else if (gap > 0 && gap < 35 && this.fire > 0 && this.fightTime < 30) this.fire = Math.max(this.fire, 0.7);
      }
      if (gap < -80 || gap > 220 || Math.abs(q.loc.d) > HALF_WIDTH + 2.5) continue;
      const o = near[count] ?? (near[count] = {});
      o.rider = rider;
      o.gap = gap;
      o.s = q.loc.s;
      o.d = q.loc.d;
      o.dev = q.loc.d - this.baseLine(q.loc.s);
      o.v = q.v;
      // Error arah laju terhadap tangent, BUKAN sudut rebah: positif berarti bergerak kiri.
      // Prediksi singkat dibatasi supaya tidak mengekstrapolasi manuver selamanya.
      o.dVel = clamp(-q.v * Math.sin(q.headingError()), -3.5, 3.5);
      o.accel = clamp(q.accel || 0, -7, 4);
      count++;
    }
    this.nearCount = count;
  }

  predictedGap(o, t) {
    return o.gap + (o.v - this.p.v) * t
      + 0.5 * (o.accel - clamp(this.p.accel || 0, -7, 4)) * t * t;
  }

  predictedD(o, t) {
    // Lawan AI cenderung meneruskan racing line; pemain manusia tidak diasumsikan
    // mengejar garis itu. Keduanya tetap diproyeksikan dari heading terukur.
    const line = o.rider.driver ? this.baseLine(o.s + o.v * t) + o.dev : o.d;
    return line + o.dVel * Math.min(t, 0.5);
  }

  /** Periksa seluruh lintasan perpindahan jalur, bukan hanya lebar di sisi blocker. */
  corridor(goal, target = null) {
    const { p, near, nearCount, tactics } = this;
    let edge = Infinity;
    for (let x = 0; x <= 60; x += 12) {
      edge = Math.min(edge, EDGE - Math.abs(this.baseLine(p.loc.s + x) + goal));
    }
    if (edge < 0.15) return { clear: false, reason: 'edge', score: -Infinity };

    const grip = Math.min(1, Math.abs(p.latAccel) / LAT_MAX);
    const move = clamp(Math.abs(goal - this.dev) / (2.9 * (1 - 0.6 * grip)) + 0.3, 0.55, 2.5);
    const catchTime = target ? (target.gap + PASS_CLEAR) / Math.max(2, p.v - target.v) : 0;
    const horizon = clamp(Math.max(1.2, move + 0.3, catchTime + 0.15), 1.2, 2.7);
    let occupied = 0;
    for (let j = 0; j <= 8; j++) {
      const t = (horizon * j) / 8;
      const myDev = lerp(this.dev, goal, clamp(t / move, 0, 1));
      const myD = this.baseLine(p.loc.s + p.v * t) + myDev;
      for (let i = 0; i < nearCount; i++) {
        const o = near[i];
        const g = this.predictedGap(o, t);
        const lateral = Math.abs(myD - this.predictedD(o, t));
        // Panjang motor 2,1 m + buffer saat mulai/selesai menyilang lajur.
        if (Math.abs(g) < 4.1 && lateral < tactics.space - 0.06) {
          return { clear: false, reason: o === target ? 'target' : 'traffic', score: -Infinity };
        }
        // Lajur yang ditempati motor lain di DEPAN tidak harus terlarang selamanya,
        // tetapi kalah menarik dibanding lajur kosong. Kontrol laju menangani sisanya.
        if (j === 6 && o !== target && g > 3 && g < 28 && lateral < tactics.space + 0.6) {
          occupied += (28 - g) * 0.11;
        }
      }
    }
    return { clear: true, score: Math.min(edge, 3) * 0.35 - occupied };
  }

  /** Sisi yang aman dan tidak memotong rider belakang / rider lain di lajur tujuan. */
  pickSide(blocker) {
    let best = null;
    for (const side of [-1, 1]) {
      const goal = blocker.dev + side * (this.tactics.space + 0.18);
      const path = this.corridor(goal, blocker);
      if (!path.clear) continue;
      const score = path.score
        + (side === Math.sign(this.dev - blocker.dev) ? 0.65 : 0)
        + (side === this.cornerDir && this.cornerDist < 110 ? 1.1 * this.aggression : 0);
      if (!best || score > best.score) best = { side, goal, score };
    }
    return best;
  }

  /** Strategi 8 Hz: satu target/sisi salipan sampai benar-benar terlewati. */
  decide(own0) {
    const { near, nearCount, p } = this;
    if (this.passTarget) {
      let target = null;
      for (let i = 0; i < nearCount; i++) if (near[i].rider === this.passTarget) target = near[i];
      if (target && target.gap >= -PASS_CLEAR - 0.02 * p.v && target.gap < 90) {
        this.passAge += TACTIC_DT;
        this.passNearestGap = Math.min(this.passNearestGap, target.gap);
        // Lawan sudah menarik jarak belasan meter dan kini lebih cepat: itu
        // bukan salipan yang masih berlangsung. Hentikan mengejar dari lajur luar.
        const escaped = this.passAge > 4 && target.gap > Math.max(20, this.passNearestGap + 9)
          && target.v >= p.v - 0.5;
        // Bila sebelum berdampingan celah mendadak tertutup: tetap di sisi sekarang,
        // batalkan serangan dan rem; JANGAN banting setir ke sisi lain.
        const path = this.corridor(this.passGoal, target);
        if (target.gap > SIDE_ZONE + 0.8 && (escaped || (!path.clear
          && (path.reason !== 'target' || target.dVel * this.passSide > 0.7)))) {
          this.holdGoal = this.dev;
          this.intent = 'hold';
          this.cooldown = escaped ? 2.5 : 0.9;
          this.passTarget = null;
          this.passSide = 0;
          return;
        }
        // Bila hanya kecepatan tutup yang membuat prediksi tertabrak buritan,
        // JANGAN buang sisi salip: rem sebentar hingga motor selesai bergeser.
        const desired = target.dev + this.passSide * (this.tactics.space + 0.18);
        if (this.corridor(desired, target).clear) {
          this.passGoal += clamp(desired - this.passGoal, -0.22, 0.22);
        }
        this.intent = 'pass';
        return;
      }
      // Belakang motor sudah clear (atau target jauh sekali): kembali bertahap,
      // tetapi jangan menyilang ke lajur lain bila ditempati rider berikutnya.
      this.passTarget = null;
      this.passSide = 0;
      this.holdGoal = this.dev;
      this.intent = 'hold';
      this.cooldown = 0.35;
    }
    if (this.intent === 'hold' && Math.abs(this.T) > 0.25 && !this.corridor(own0).clear) {
      this.holdGoal = this.dev;
      return;
    }

    let blocker = null;
    let rear = null;
    for (let i = 0; i < nearCount; i++) {
      const o = near[i];
      if (o.gap > SIDE_ZONE && o.gap < 85
        && (Math.abs(o.dev - this.dev) < 1.65 || Math.abs(o.dev - own0 - this.T) < 1.5)) {
        if (!blocker || o.gap < blocker.gap) blocker = o;
      }
      if (o.gap < -2 && o.gap > -28 && o.v > p.v + 3 && Math.abs(o.dev - this.dev) < 2.5) {
        if (!rear || o.gap > rear.gap) rear = o;
      }
    }

    if (blocker && !this.cruise) {
      // Saat mengikuti, laju aktual hampir sama dengan rider depan karena rem;
      // gunakan laju bebas di lintasan untuk memutuskan KAPAN mencari celah.
      const closing = Math.max(p.v, Math.min(this.vFree, p.v + 18)) - blocker.v;
      const ttc = (blocker.gap - 3) / Math.max(closing, 0.1);
      const fight = this.fire > 0.05;
      const faster = this.vFree > blocker.v + (fight ? -0.5 : 0.8);
      const trigger = ttc < this.tactics.trigger + (fight ? 0.35 : 0)
        || blocker.gap < (fight ? 10 : 7);
      const passTime = (blocker.gap + PASS_CLEAR) / Math.max(closing, 2);
      // Jangan memulai perubahan lajur di titik rem bila tak sempat selesai
      // sebelum entry; rider yang SUDAH sejajar tetap mempertahankan sisinya.
      const entry = this.cornerDist < p.v * this.tactics.entry
        && passTime * p.v > this.cornerDist - 6;
      if (faster && trigger && !entry && this.cooldown <= 0) {
        const choice = this.pickSide(blocker);
        if (choice) {
          this.passSide = choice.side;
          this.passTarget = blocker.rider;
          this.passGoal = choice.goal;
          this.passAge = 0;
          this.passNearestGap = blocker.gap;
          this.intent = 'pass';
          return;
        }
      }
      // Ikuti buritan di lurus (slipstream), bukan ganti jalur setiap frame.
      this.holdGoal = faster && blocker.gap < 42 && this.cornerDir === 0
        ? lerp(own0, blocker.dev, 0.8) : own0;
      this.intent = 'follow';
    } else if (rear) {
      // Pertahankan jalur ketika rider lebih cepat mendekat dari belakang;
      // jangan menutup pintu pada detik terakhir dengan kembali ke racing line.
      this.holdGoal = this.dev;
      this.intent = 'defend';
    } else {
      this.holdGoal = own0;
      this.intent = 'race';
      if (this.fire > 0.05 && this.cornerDir === 0) {
        for (let i = 0; i < nearCount; i++) {
          const o = near[i];
          if (o.rider === this.rival && o.gap > SIDE_ZONE && o.gap < 45) {
            this.holdGoal = lerp(own0, o.dev, 0.8);
            this.intent = 'follow';
            break;
          }
        }
      }
    }
  }

  /** Keselamatan 40 Hz: semua rider depan, samping, dan belakang, bukan satu blocker. */
  traffic(own0) {
    const { p, near, nearCount } = this;
    const v = p.v;
    let want = this.intent === 'pass' ? this.passGoal
      : this.intent === 'race' ? own0 : this.holdGoal;
    let vCap = Infinity;
    this.sideLo = -Infinity;
    this.sideHi = Infinity;
    const room = SEP_SIDE + Math.min(0.32, v * 0.005);
    for (let i = 0; i < nearCount; i++) {
      const o = near[i];
      const delta = this.dev - o.dev;
      // Motor di belakang >1,6 m belum berdampingan: jangan banting setir
      // melawan racing line di apex untuk memberi ruang pada penyalip yang jauh.
      if (o.gap > -1.6 && o.gap < 2.4 && Math.abs(delta) > 0.5 && Math.abs(delta) < 3.6) {
        const drift = clamp(o.dVel * 0.25, -0.6, 0.6);
        if (delta > 0) this.sideLo = Math.max(this.sideLo, Math.min(EDGE - 0.15, o.d + room + Math.max(0, drift)));
        else this.sideHi = Math.min(this.sideHi, Math.max(-EDGE + 0.15, o.d - room + Math.min(0, drift)));
        // Perpindahan MENDADAK ke badan motor kita saat sejajar tidak bisa
        // diselesaikan dengan setir penuh; beri mereka jalan secara longitudinal.
        const intentionalCut = !o.rider.driver || (o.rider.driver.intent === 'pass'
          && o.rider.driver.passSide === Math.sign(p.loc.d - o.d));
        if (intentionalCut && Math.sign(p.loc.d - o.d) * o.dVel > (o.rider.driver ? 3.2 : 2.6)
          && Math.abs(p.loc.d - o.d) < room + 0.9) {
          vCap = Math.min(vCap, Math.max(0, o.v - 5));
        }
      }
    }
    // Jika diapit dan tidak ada ruang cukup, tetap di lajur sekarang, jangan
    // mengejar titik tengah yang meloncat atau berusaha menembus rider samping.
    if (this.sideLo > this.sideHi) want = this.dev;
    else {
      const base = this.baseLine(p.loc.s);
      want = clamp(want, this.sideLo - base, this.sideHi - base);
    }

    for (let i = 0; i < nearCount; i++) {
      const o = near[i];
      if (o.gap < 1.5) continue; // yang di belakang tidak menyebabkan rem mendadak
      const closing = v - o.v;
      const look = Math.max(14 + v * 0.55, Math.min(220, closing * 2.6 + 8));
      if (o.gap > look) continue;
      const t = clamp((o.gap - 3) / Math.max(0.5, closing), 0, 2.2);
      // Lean dan yaw punya inersia: perubahan T bukan perpindahan posisi instan.
      // Sisakan ±0,45 dtk sebelum menganggap motor berhasil mengisi lajur tujuan.
      const rate = 2.1 * (1 - 0.45 * Math.min(1, Math.abs(p.latAccel) / LAT_MAX));
      const myDev = this.dev + clamp(want - this.dev,
        -rate * Math.max(0, t - 0.45), rate * Math.max(0, t - 0.45));
      const myD = this.baseLine(p.loc.s + v * t) + myDev;
      const side = Math.abs(myD - this.predictedD(o, t));
      const passing = o.rider === this.passTarget && this.passSide !== 0;
      // Bebaskan gas bila benar-benar sudah berada di lajur salip. Sebelum
      // berpindah, hitung jarak rem sampai motor depan, bukan kecepatan fiktif.
      if ((o.gap > SIDE_ZONE && side < (passing ? this.tactics.space - 0.05 : 1.3))
        || (o.gap > 1.7 && closing > 1.5 && side < room + 0.05)
        || (o.gap > 1.7 && side < 0.75)) {
        const gMin = 3.6 + v * this.tactics.headway;
        const follow = o.v + clamp((o.gap - gMin) * 1.5, -5, 10);
        const stopping = Math.sqrt(o.v * o.v + 15 * Math.max(0, o.gap - gMin));
        vCap = Math.min(vCap, Math.max(0, follow), stopping);
      }
    }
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
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.fire > 0) {
      this.fightTime += dt;
      this.fire = Math.max(0, this.fire - dt / (11 + 7 * this.aggression));
    }

    this.dev = p.loc.d - this.baseLine(s0);
    const own0 = this.own(s0);
    this.previewCorner();
    this.sense(riders);
    this.updateLaunch(own0);
    this.tacticClock -= dt;
    if (this.tacticClock <= 0) {
      this.tacticClock += TACTIC_DT;
      if (!this.launch) this.decide(own0);
    }
    if (this.launch) {
      this.intent = 'launch';
      this.holdGoal = own0; // T tetap bebas untuk keamanan traffic, bukan menarik ke garis tengah
    }
    const { want, vCap } = riders ? this.traffic(own0) : { want: own0, vCap: Infinity };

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
    const raceHere = this.baseLine(s0) + own0 + this.T;
    const plannedHere = this.launch ? lerp(this.launch.d, raceHere, this.launchBlend) : raceHere;
    const e0 = p.loc.d - plannedHere;
    const kMove = (0.6 * Math.abs(e0)) / (lam * lam); // kelengkungan tambahan karena pindah lajur
    const { kk, vc, vp } = this;
    for (let j = 0; j <= n; j++) {
      const i = (i0 + j * PLAN_STEP) % N;
      const x = j * dx;
      const e = Math.exp(-x / lam);
      const s = s0 + x;
      const raceD = line[i] + this.own(s) + this.T;
      const laneD = this.launch ? lerp(this.launch.d, raceD, this.launchBlend) : raceD;
      const d = clamp(laneD + e0 * e, -EDGE, EDGE);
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
    }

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
    // Saat beringsut di belakang motor mogok, engine brake saja tidak akan
    // menghentikan 0,3–0,8 m/s sebelum buritan: gunakan rem sungguhan.
    const stopForTraffic = vCap < 1 && v > vCap + 0.05;
    this.braking = this.braking
      ? stopForTraffic || (over > -BRAKE_BAND && (ff > 0.03 || over > 0.2))
      : stopForTraffic || over > 0.9 || (ff > 0.12 && over > -BRAKE_BAND * 0.75);
    // Zona rem: rencana sedang meminta melambat dan motor sudah dekat kurva pengereman.
    // Di sini gas tidak dibuka lagi (roll-off dulu, baru rem), jadi tidak ada gas-rem-gas.
    const zone = ff > 0.08 && v - this.vFree > -BRAKE_BAND - 0.6;
    if (this.braking) {
      const blend = ff > 0.03 ? clamp((over + BRAKE_BAND) / BRAKE_BAND, 0, 1) : 1;
      brake = clamp(ff * blend + Math.max(0, over - 0.2) * 0.4, 0, 1);
      if (stopForTraffic) brake = Math.max(brake, clamp((over + 0.15) * 0.6, 0, 0.6));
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

  /** Jaga jalur di samping rider lain tanpa melompat ke titik tengah saat diapit. */
  beside(d) {
    if (this.sideLo > this.sideHi) return this.p.loc.d;
    return clamp(d, this.sideLo, this.sideHi);
  }

  // ---------------------------------------------------------------- Kemudi (tiap langkah fisika)
  steer() {
    const { p } = this;
    const v = p.v;
    const s0 = p.loc.s;
    const look = clamp(v * this.tLook, 7, 48);
    const lam = Math.max(14, v * 0.9);
    const lineHere = this.baseLine(s0) + this.own(s0) + this.T;
    const from = this.launch ? lerp(this.launch.d, lineHere, this.launchBlend) : lineHere;
    const e0 = p.loc.d - from;
    const sAim = s0 + look;
    const raceAim = this.baseLine(sAim) + this.own(sAim) + this.T;
    const laneAim = this.launch ? lerp(this.launch.d, raceAim, this.launchBlend) : raceAim;
    const free = laneAim + e0 * Math.exp(-look / lam);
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
    while (this.clock <= 0) {
      this.clock += THINK_DT;
      this.think(riders);
    }
    this.input.steer = this.steer();
    return this.input;
  }
}
