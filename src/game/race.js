import { BikePhysics } from './physics.js';
import { gridBox } from './track.js';
import { resolveBikes } from './bikeContact.js';
import { AIDriver, difficultyProfile } from './ai.js';

/**
 * Quick Race: MotoGP melawan AI; Moto2/Moto3 solo sampai tersedia rider lain.
 * Tanpa ketergantungan ke Three.js (lihat test/ai-race.test.mjs).
 *
 * Race memiliki fisika lawan bila ada, sedangkan fisika pemain tetap milik Game.
 * Satu step() melangkahkan seluruh peserta, lalu kontak, slipstream, dan lap.
 */

export const RIVAL_COUNT = 4;
export const LAP_CHOICES = [2, 3, 5, 8];
export const DEFAULT_RACE = { difficulty: 60, laps: 3, gridPos: 5 };

const CHECKPOINT = 100; // m, jarak antar titik pencatat selisih waktu
const DRAFT_RANGE = 30; // m di belakang motor lain yang masih terasa slipstream-nya
const DRAFT_WIDTH = 1.8; // m ke samping
const LIGHT_FIRST = 1; // dtk sebelum lampu merah pertama menyala
const LIGHT_STEP = 0.7;
const IDLE = Object.freeze({ throttle: 0, brake: 0, rearBrake: 0, steer: 0 });
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Posisi start slot ke-k (0 = pole): roda depan tepat di belakang garis kotak grid di aspal. */
export function gridSlot(track, k) {
  const box = gridBox(k);
  return { s: track.length + box.s - 0.85, d: box.d };
}

function wrapDelta(d, length) {
  if (d > length / 2) return d - length;
  if (d < -length / 2) return d + length;
  return d;
}

export class Race {
  /**
   * @param track hasil createTrack()
   * @param playerPhysics BikePhysics pemain
   * @param {{
   *   player: {id:string,name:string,number:number,main:string,accent:string},
   *   rivals: {id:string,name:string,number:number,main:string,accent:string}[],
   *   laps?: number, difficulty?: number, gridPos?: number, seed?: number,
   *   autoPlayer?: number|null,  // % kesulitan bila motor pemain dikendarai AI (uji & demo)
   * }} opts
   */
  constructor(track, playerPhysics, opts) {
    this.track = track;
    this.laps = opts.laps ?? DEFAULT_RACE.laps;
    this.difficulty = clamp(opts.difficulty ?? DEFAULT_RACE.difficulty, 0, 100);
    this.seed = opts.seed ?? 1;
    this.autoPlayer = opts.autoPlayer ?? null;
    const rivals = opts.rivals.slice(0, RIVAL_COUNT);
    this.gridPos = clamp(Math.round(opts.gridPos ?? DEFAULT_RACE.gridPos), 1, rivals.length + 1);
    const cps = Math.ceil(((this.laps + 1) * track.length) / CHECKPOINT) + 2;
    const make = (info, physics, isPlayer) => ({
      info, physics, isPlayer, driver: null, cpT: new Float32Array(cps),
      prog: 0, prevS: 0, lapsDone: 0, lapStart: 0, lastLap: null, bestLap: null,
      finished: false, finishTime: null, position: 0, gap: 0, interval: 0, cpNext: 0,
      // Statistik untuk layar hasil.
      grid: 0, lapTimes: [], topSpeed: 0, passes: 0, passed: 0,
      launchAt: 0, stall: 0, bump: 0, shift: 0,
    });
    this.player = make(opts.player, playerPhysics, true);
    /** Pemain selalu di indeks 0; AI di indeks 1..n (urutan tetap untuk model 3D). */
    this.riders = [this.player];
    // Identitas rider tidak menentukan kemampuan; profil tiap AI dibuat ulang
    // oleh reset(), termasuk ketika pemain menekan Ulangi balapan.
    rivals.forEach((info) => this.riders.push(make(info, new BikePhysics(track, playerPhysics.classId), false)));
    this.order = this.riders.slice();
    this.events = [];
    this.reset();
  }

  /** Susun ulang grid dan mulai hitung mundur lampu start. */
  reset() {
    const { track, riders } = this;
    this.runs = (this.runs ?? 0) + 1;
    let seed = (Math.imul(this.seed, 2654435761) + Math.imul(this.runs, 40503)) >>> 0;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    this.state = 'countdown';
    this.lights = 0;
    this.lightsT = 0;
    this.goAt = LIGHT_FIRST + 5 * LIGHT_STEP + 0.7 + rand() * 1.1; // jeda acak sebelum lampu padam
    this.clock = 0; // waktu balapan sejak lampu padam
    this.tick = 0;
    this.winner = null;
    this.finishCount = 0;
    this.endAt = Infinity;
    this.done = false;
    this.events.length = 0;

    const p = this.player;
    p.physics.assist = true;
    p.driver = null;
    if (this.autoPlayer !== null) {
      p.driver = new AIDriver(track, p.physics, { percent: this.autoPlayer, seed: this.seed + 4242 });
      p.driver.me = p;
    }
    // Fisher-Yates memakai bit acak tinggi (bukan modulo bit rendah LCG). Setiap
    // sesi, termasuk rematch, mengacak siapa yang unggul tanpa mengikat skill
    // permanen pada nomor/nama rider. Kesulitan menu tetap pusat rentangnya.
    const ai = riders.slice(1);
    const ranks = ai.map((_, i) => i);
    for (let i = ranks.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [ranks[i], ranks[j]] = [ranks[j], ranks[i]];
    }
    // Setiap grid empat lawan punya gaya agresif, seimbang, dan defensif.
    // Acak terpisah dari rank/skill agar tidak selalu rider tercepat yang menyerang.
    const styles = ['aggressive', 'balanced', 'defensive', 'balanced'];
    for (let i = styles.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [styles[i], styles[j]] = [styles[j], styles[i]];
    }
    ai.forEach((r, i) => {
      const spread = ai.length > 1 ? 1 - (2 * ranks[i]) / (ai.length - 1) : 0;
      const skill = clamp(this.difficulty + spread * 4.5, 0, 100);
      r.driver = new AIDriver(track, r.physics, {
        percent: skill,
        seed: (this.seed * 7919 + this.runs * 104729 + i * 40503 + 13) >>> 0,
        paceBias: spread * 0.008,
        style: styles[i],
      });
      r.driver.me = r;
    });
    // "Kualifikasi": AI mengisi slot selain milik pemain; yang lebih cepat cenderung di depan,
    // dengan sedikit keberuntungan sehingga grid tidak selalu sama saat balapan diulang.
    const slots = [];
    for (let k = 0; k < riders.length; k++) if (k !== this.gridPos - 1) slots.push(k);
    const slotOf = new Map([[p, this.gridPos - 1]]);
    riders
      .slice(1)
      .map((r) => ({ r, key: r.driver.paceBias + rand() * 0.012 }))
      .sort((a, b) => b.key - a.key)
      .forEach(({ r }, i) => slotOf.set(r, slots[i]));
    const prof = difficultyProfile(this.difficulty);
    riders.forEach((r) => {
      const k = slotOf.get(r);
      const slot = gridSlot(track, k);
      r.physics.placeAt(slot.s, slot.d);
      r.physics.events.length = 0;
      r.prevS = r.physics.loc.s;
      r.prog = slot.s - track.length; // negatif: masih di belakang garis start
      r.cpNext = 0;
      r.cpT.fill(0);
      r.lapsDone = 0;
      r.lapStart = 0;
      r.lastLap = r.bestLap = null;
      r.finished = false;
      r.finishTime = null;
      r.position = r.grid = k + 1;
      r.lapTimes = [];
      r.topSpeed = r.passes = r.passed = 0;
      r.gap = r.interval = 0;
      r.stall = r.bump = r.shift = 0;
      r.launchAt = r.isPlayer && this.autoPlayer === null ? 0 : prof.reaction + rand() * 0.14;
      if (r.driver) {
        r.driver.cruise = false;
        r.driver.reset();
        r.driver.armLaunch(); // lokasi grid ditetapkan; lurus dulu sebelum merge/racing line
      }
    });
    this.rank(false);
  }

  get racing() {
    return this.state === 'racing';
  }

  /** Lap yang sedang dijalani rider (1..laps). */
  lapOf(r) {
    return clamp(r.lapsDone + 1, 1, this.laps);
  }

  // ---------------------------------------------------------------- Satu langkah fisika
  step(dt, playerInput = IDLE) {
    if (this.state === 'countdown') {
      // Kopling ditahan di grid: gas menaikkan RPM (HUD + suara), tetapi fisika
      // gerak, timer, dan posisi seluruh rider baru berjalan setelah lampu padam.
      this.player.physics.rev(dt, playerInput.throttle);
      this.lightsT += dt;
      this.lights = clamp(Math.floor((this.lightsT - LIGHT_FIRST) / LIGHT_STEP) + 1, 0, 5);
      if (this.lightsT >= this.goAt) {
        this.state = 'racing';
        this.lights = 0;
        this.events.push({ type: 'go' });
      }
      return;
    }
    this.clock += dt;
    const { riders } = this;
    // Baca keputusan semua rider dari keadaan yang SAMA di awal tick. Sebelumnya
    // AI belakang melihat pemain/AI awal sudah maju satu langkah, AI depan belum.
    for (const r of riders) {
      r.input = this.clock < r.launchAt ? IDLE : r.driver ? r.driver.read(dt, riders) : playerInput;
    }
    for (const r of riders) {
      r.physics.step(dt, r.input);
      if (!r.finished && r.physics.v > r.topSpeed) r.topSpeed = r.physics.v;
      this.advance(r, dt);
      if (!r.isPlayer) this.drainEvents(r);
      r.bump = Math.max(0, r.bump - dt);
    }
    this.contacts();
    this.drafts(dt);
    for (const r of riders) if (r.driver) this.unstick(r, dt);
    if (++this.tick % 6 === 0) this.rank(true);
    if (!this.done && this.clock >= this.endAt) {
      this.done = true;
      this.rank(false);
    }
  }

  /** Event fisika AI tidak dibunyikan; hanya perpindahan gigi yang diteruskan ke animasi. */
  drainEvents(r) {
    const { events } = r.physics;
    for (const e of events) if (e.type === 'up' || e.type === 'down') r.shift = e.type === 'up' ? 1 : -1;
    events.length = 0;
  }

  /** Jarak tempuh, titik pencatat waktu, lap, dan finish. */
  advance(r, dt) {
    const L = this.track.length;
    const s = r.physics.loc.s;
    const ds = wrapDelta(s - r.prevS, L);
    r.prevS = s;
    r.prog += ds;
    while (r.cpNext < r.cpT.length && r.prog >= r.cpNext * CHECKPOINT) r.cpT[r.cpNext++] = this.clock;
    if (r.finished || ds <= 0) return;
    const laps = Math.floor(r.prog / L);
    if (laps <= r.lapsDone) return;
    // Waktu lintas garis diinterpolasi di dalam langkah fisika; lap 1 dihitung sejak lampu padam.
    const t = this.clock - dt * ((r.prog - laps * L) / ds);
    const time = t - r.lapStart;
    r.lapStart = t;
    r.lastLap = time;
    r.lapTimes.push(time);
    if (r.bestLap === null || time < r.bestLap) r.bestLap = time;
    r.lapsDone = laps;
    // Bendera finish: setelah pemenang masuk, rider lain selesai saat melintas garis berikutnya.
    if (laps >= this.laps || this.winner) {
      r.finished = true;
      r.finishTime = t;
      r.finishPos = ++this.finishCount;
      if (!this.winner) this.winner = r;
      if (r.isPlayer) {
        // Lap pendinginan: motor pemain dikendarai AI pelan sementara hasil ditampilkan.
        if (!r.driver) {
          r.driver = new AIDriver(this.track, r.physics, { percent: 40, seed: this.seed + 99 });
          r.driver.me = r;
        }
        this.endAt = Math.min(this.endAt, this.clock + 25);
      }
      r.driver.cruise = true;
      if (this.finishCount === this.riders.length) this.endAt = Math.min(this.endAt, this.clock);
      this.rank(false);
      this.events.push({ type: 'finish', rider: r, position: r.finishPos });
    } else {
      this.events.push({ type: 'lap', rider: r, lap: laps, time });
    }
  }

  /** Motor adalah benda padat: tidak saling menembus, dan senggolan samping tidak memperlambat. */
  contacts() {
    const { riders, track } = this;
    // Beberapa putaran agar rombongan rapat (A mendorong B ke C) atau motor yang terjepit
    // di pagar tetap terpisah pada akhir langkah.
    for (let pass = 0; pass < 4; pass++) {
      let touched = false;
      for (let i = 0; i < riders.length; i++) {
        for (let j = i + 1; j < riders.length; j++) {
          const a = riders[i];
          const b = riders[j];
          const closing = resolveBikes(track, a.physics, b.physics);
          if (closing < 0) continue;
          touched = true;
          // Bunyi & event hanya untuk benturan baru, bukan selama motor terus bergesekan.
          if (a.bump <= 0 && b.bump <= 0) {
            const power = clamp(closing / 10 + 0.15, 0.15, 0.8);
            for (const r of [a, b]) if (r.isPlayer) r.physics.events.push({ type: 'wall', power });
            this.events.push({ type: 'contact', a, b });
          }
          a.bump = b.bump = 0.5;
        }
      }
      if (!touched) return;
      for (const r of riders) if (r.bump === 0.5) r.physics.collideWall(0);
    }
  }

  /** Slipstream: menempel di belakang motor lain mengurangi hambatan angin (lihat physics.js). */
  drafts(dt) {
    const { riders, track } = this;
    const L = track.length;
    const blend = 1 - Math.exp(-dt * 3);
    for (const r of riders) {
      const p = r.physics;
      let target = 0;
      for (const o of riders) {
        if (o === r) continue;
        const q = o.physics;
        const g = wrapDelta(q.loc.s - p.loc.s, L);
        if (g < 1.5 || g > DRAFT_RANGE) continue;
        const side = Math.abs(q.loc.d - p.loc.d);
        if (side > DRAFT_WIDTH) continue;
        const f = (1 - g / DRAFT_RANGE) * (1 - side / DRAFT_WIDTH) * clamp((q.v - 25) / 25, 0, 1);
        if (f > target) target = f;
      }
      p.draft += (target - p.draft) * blend;
    }
  }

  /** AI yang terjebak (menempel pagar / salah arah) dikembalikan ke lintasan. */
  unstick(r, dt) {
    const p = r.physics;
    if (this.clock < r.launchAt + 4) return;
    const lost = p.v < 2 || Math.abs(p.headingError()) > 1.4;
    r.stall = lost ? r.stall + dt : 0;
    if (r.stall > 2.5) {
      p.placeAt(p.loc.s, clamp(p.loc.d, -3, 3));
      r.prevS = p.loc.s;
      r.stall = 0;
      r.driver.reset();
    }
  }

  /** Urutan posisi, selisih waktu, dan deteksi salip-menyalip. */
  rank(detect) {
    const order = this.riders.slice().sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished) return a.finishPos - b.finishPos;
      return b.prog - a.prog;
    });
    // Rider yang baru saja disalip ingin membalas (lihat AIDriver.onPassedBy).
    if (detect && this.clock > 3) {
      for (let i = 0; i < order.length; i++) {
        const x = order[i];
        if (x.finished) continue;
        for (let j = i + 1; j < order.length; j++) {
          const y = order[j];
          if (y.finished || y.position > x.position) continue; // y memang sudah di belakang x
          if (x.prog - y.prog > 25) continue;
          if (y.driver && !y.isPlayer) y.driver.onPassedBy(x);
          x.passes++;
          y.passed++;
          this.events.push({ type: 'pass', by: x, on: y });
        }
      }
    }
    const leader = order[0];
    order.forEach((r, i) => {
      r.position = i + 1;
      r.gap = i === 0 ? 0 : this.timeBehind(r, leader);
      r.interval = i === 0 ? 0 : this.timeBehind(r, order[i - 1]);
    });
    this.order = order;
  }

  /** Selisih waktu `r` terhadap `ahead`, diukur di titik pencatat terakhir yang dilewati `r`. */
  timeBehind(r, ahead) {
    if (r.finished && ahead.finished) return r.lapsDone === ahead.lapsDone ? r.finishTime - ahead.finishTime : NaN;
    const c = r.cpNext - 1;
    if (c >= 1 && ahead.cpNext > c) return Math.max(0, r.cpT[c] - ahead.cpT[c]);
    return Math.max(0, ahead.prog - r.prog) / Math.max(r.physics.v, 25);
  }
}
