// Definisi sirkuit fiktif "Tirta Samudra" — lintasan tertutup dari segmen lurus & busur.
// Modul ini murni matematika (tanpa DOM / Three.js) supaya bisa diuji di Node.

export type Seg = ['S', number] | ['A', number, number]; // ['S', panjang] | ['A', radius, sudut derajat (+ = kiri)]

export const HALF_WIDTH = 6.5; // setengah lebar lintasan (m)
export const GRID_DISTANCE = 45; // posisi start: 45 m sebelum garis start

const DEG = Math.PI / 180;
const START_S = 420; // posisi garis start di sepanjang segmen pertama
const ORIGIN_Z = -380;
const FREE_X = 22; // indeks segmen lurus yang panjangnya diselesaikan otomatis
const FREE_Y = 28;

const LAYOUT: Seg[] = [
  ['S', 700], // lintasan lurus utama
  ['A', 100, 90], // T1 kiri
  ['S', 220],
  ['A', 95, -40], // T2 kanan (esses)
  ['S', 40],
  ['A', 95, 40], // T3 kiri (esses)
  ['S', 200],
  ['A', 36, -55], // chicane kanan
  ['S', 10],
  ['A', 36, 110], // chicane kiri
  ['S', 10],
  ['A', 36, -55], // chicane kanan
  ['S', 140],
  ['A', 80, 90], // T7 kiri
  ['S', 110],
  ['A', 34, 180], // hairpin kiri
  ['S', 75],
  ['A', 34, -180], // hairpin kanan
  ['S', 150],
  ['A', 120, 40], // kink kiri
  ['S', 30],
  ['A', 120, -40], // kink kanan
  ['S', 0], // bebas (X)
  ['A', 75, 90], // tikungan bawah (kiri) → heading barat
  ['S', 250],
  ['A', 300, 18], // kink cepat kiri
  ['S', 60],
  ['A', 300, -18], // kink cepat kanan
  ['S', 0], // bebas (Y)
  ['A', 95, 90], // tikungan terakhir kiri
];

interface SegInfo {
  kind: 'S' | 'A';
  len: number;
  s0: number;
  x: number;
  z: number;
  th: number;
  r: number;
  ang: number;
}

function layout(segs: Seg[]): SegInfo[] {
  const out: SegInfo[] = [];
  let x = 0;
  let z = ORIGIN_Z;
  let th = 0;
  let s = 0;
  for (const sg of segs) {
    if (sg[0] === 'S') {
      const len = sg[1];
      out.push({ kind: 'S', len, s0: s, x, z, th, r: 0, ang: 0 });
      x += Math.sin(th) * len;
      z += Math.cos(th) * len;
      s += len;
    } else {
      const r = sg[1];
      const ang = sg[2] * DEG;
      const len = Math.abs(ang) * r;
      out.push({ kind: 'A', len, s0: s, x, z, th, r, ang });
      const sgn = Math.sign(ang);
      const cx = x + Math.cos(th) * sgn * r;
      const cz = z - Math.sin(th) * sgn * r;
      const ox = x - cx;
      const oz = z - cz;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      x = cx + ox * ca + oz * sa;
      z = cz - ox * sa + oz * ca;
      th += ang;
      s += len;
    }
  }
  out.push({ kind: 'S', len: 0, s0: s, x, z, th, r: 0, ang: 0 });
  return out;
}

function evalAt(infos: SegInfo[], s: number, out: { x: number; z: number; th: number }) {
  let k = infos.length - 1;
  for (let i = 0; i < infos.length - 1; i++) {
    if (s < infos[i].s0 + infos[i].len) {
      k = i;
      break;
    }
  }
  const f = infos[k];
  const u = Math.min(Math.max(s - f.s0, 0), f.len);
  if (f.kind === 'S') {
    out.x = f.x + Math.sin(f.th) * u;
    out.z = f.z + Math.cos(f.th) * u;
    out.th = f.th;
  } else {
    const sgn = Math.sign(f.ang);
    const cx = f.x + Math.cos(f.th) * sgn * f.r;
    const cz = f.z - Math.sin(f.th) * sgn * f.r;
    const ox = f.x - cx;
    const oz = f.z - cz;
    const a = (u / f.r) * sgn;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.x = cx + ox * ca + oz * sa;
    out.z = cz - ox * sa + oz * ca;
    out.th = f.th + a;
  }
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Rata-rata bergerak melingkar. */
function blur(src: Float32Array, radius: number, passes = 1): Float32Array {
  const n = src.length;
  let cur = Float32Array.from(src);
  const nxt = new Float32Array(n);
  const w = 2 * radius + 1;
  for (let p = 0; p < passes; p++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += cur[(k + n) % n];
    for (let i = 0; i < n; i++) {
      nxt[i] = sum / w;
      sum += cur[(i + radius + 1) % n] - cur[(i - radius + n) % n];
    }
    const t = cur;
    cur = nxt.slice();
    void t;
  }
  return cur;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export interface CornerInfo {
  name: string;
  sStart: number;
  sEnd: number;
  sMid: number;
  dir: number; // +1 kiri, -1 kanan
  radius: number;
  angle: number; // derajat
}

export interface Loc {
  i: number;
  s: number;
  lat: number; // + = sisi kiri lintasan
}

export class Track {
  readonly n: number;
  readonly ds: number;
  readonly length: number;
  readonly px: Float32Array;
  readonly pz: Float32Array;
  readonly tx: Float32Array;
  readonly tz: Float32Array;
  readonly nx: Float32Array; // normal kiri
  readonly nz: Float32Array;
  readonly kappa: Float32Array; // kelengkungan bertanda (+ = kiri)
  readonly kappaS: Float32Array; // kelengkungan yang dihaluskan
  readonly wallL: Float32Array; // jarak dari garis tengah ke pagar (kiri)
  readonly wallR: Float32Array;
  readonly kerbL: Float32Array; // lebar kerb (0 = tidak ada)
  readonly kerbR: Float32Array;
  readonly surfL: Uint8Array; // permukaan run-off: 2 rumput, 3 kerikil
  readonly surfR: Uint8Array;
  readonly corners: CornerInfo[] = [];
  readonly gridS: number;
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  private readonly loc: Loc = { i: 0, s: 0, lat: 0 };

  constructor() {
    // 1) Selesaikan dua panjang lurus bebas agar lintasan tertutup sempurna.
    const probe = layout(LAYOUT);
    const end = probe[probe.length - 1];
    const fx = probe[FREE_X];
    const fy = probe[FREE_Y];
    const dXx = Math.sin(fx.th);
    const dXz = Math.cos(fx.th);
    const dYx = Math.sin(fy.th);
    const dYz = Math.cos(fy.th);
    const rx = 0 - end.x;
    const rz = ORIGIN_Z - end.z;
    const det = dXx * dYz - dYx * dXz;
    const X = (rx * dYz - dYx * rz) / det;
    const Y = (dXx * rz - rx * dXz) / det;
    if (!(X > 20 && Y > 20)) throw new Error('Layout sirkuit tidak tertutup: ' + X + ', ' + Y);
    (LAYOUT[FREE_X] as ['S', number])[1] = X;
    (LAYOUT[FREE_Y] as ['S', number])[1] = Y;
    const infos = layout(LAYOUT);
    const fin = infos[infos.length - 1];
    const closeErr = Math.hypot(fin.x, fin.z - ORIGIN_Z);
    if (closeErr > 0.01 || Math.abs(fin.th - Math.PI * 2) > 1e-6) {
      throw new Error('Sirkuit tidak tertutup: ' + closeErr + ' / ' + fin.th);
    }

    let total = 0;
    for (const f of infos) total += f.len;
    const n = Math.round(total);
    const ds = total / n;
    this.n = n;
    this.ds = ds;
    this.length = total;

    // 2) Sampling seragam, diputar agar indeks 0 = garis start.
    const i0 = Math.round(START_S / ds);
    const tmp = { x: 0, z: 0, th: 0 };
    const px = new Float32Array(n);
    const pz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      evalAt(infos, ((i + i0) % n) * ds, tmp); // indeks 0 = garis start
      px[i] = tmp.x;
      pz[i] = tmp.z;
    }
    // 3) Haluskan sambungan lurus↔busur.
    for (let pass = 0; pass < 14; pass++) {
      let lx = px[n - 1];
      let lz = pz[n - 1];
      const fx0 = px[0];
      const fz0 = pz[0];
      for (let i = 0; i < n; i++) {
        const nx = i + 1 < n ? px[i + 1] : fx0;
        const nz = i + 1 < n ? pz[i + 1] : fz0;
        const cx = px[i];
        const cz = pz[i];
        px[i] = 0.25 * lx + 0.5 * cx + 0.25 * nx;
        pz[i] = 0.25 * lz + 0.5 * cz + 0.25 * nz;
        lx = cx;
        lz = cz;
      }
    }
    this.px = px;
    this.pz = pz;

    const tx = new Float32Array(n);
    const tz = new Float32Array(n);
    const th = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      const dx = px[b] - px[a];
      const dz = pz[b] - pz[a];
      const l = Math.hypot(dx, dz) || 1;
      tx[i] = dx / l;
      tz[i] = dz / l;
      th[i] = Math.atan2(tx[i], tz[i]);
    }
    const kappa = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      kappa[i] = wrapAngle(th[b] - th[a]) / (2 * ds);
    }
    this.tx = tx;
    this.tz = tz;
    this.nx = Float32Array.from(tz);
    this.nz = Float32Array.from(tx, (v) => -v);
    this.kappa = kappa;
    const kappaS = blur(kappa, 18, 2);
    this.kappaS = kappaS;

    // 4) Pagar, kerb, dan jenis run-off.
    const out = new Float32Array(n);
    const cL = new Float32Array(n);
    const cR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = kappaS[i];
      out[i] = Math.min(1, Math.abs(k) * 140);
      cL[i] = k > 0 ? out[i] * 0.3 : out[i];
      cR[i] = k < 0 ? out[i] * 0.3 : out[i];
    }
    const cLs = blur(cL, 45, 2);
    const cRs = blur(cR, 45, 2);
    const wallL = new Float32Array(n);
    const wallR = new Float32Array(n);
    const kerbL = new Float32Array(n);
    const kerbR = new Float32Array(n);
    const surfL = new Uint8Array(n);
    const surfR = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      wallL[i] = HALF_WIDTH + 5.5 + 17 * cLs[i];
      wallR[i] = HALF_WIDTH + 5.5 + 17 * cRs[i];
      const kw = 1.7 * smoothstep(1 / 350, 1 / 160, Math.abs(kappaS[i]));
      kerbL[i] = kw;
      kerbR[i] = kw;
      surfL[i] = cLs[i] > 0.3 ? 3 : 2;
      surfR[i] = cRs[i] > 0.3 ? 3 : 2;
    }
    this.wallL = wallL;
    this.wallR = wallR;
    this.kerbL = kerbL;
    this.kerbR = kerbR;
    this.surfL = surfL;
    this.surfR = surfR;

    // 5) Daftar tikungan (untuk papan rem, tribun, dan kamera).
    let t = 1;
    for (const f of infos) {
      if (f.kind === 'A' && Math.abs(f.ang) >= 18 * DEG) {
        const sStart = (((f.s0 - START_S) % total) + total) % total;
        const sEnd = (((f.s0 + f.len - START_S) % total) + total) % total;
        this.corners.push({
          name: 'T' + t++,
          sStart,
          sEnd,
          sMid: (((f.s0 + f.len / 2 - START_S) % total) + total) % total,
          dir: Math.sign(f.ang),
          radius: f.r,
          angle: Math.abs(f.ang) / DEG,
        });
      }
    }

    this.gridS = total - GRID_DISTANCE;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, px[i]);
      maxX = Math.max(maxX, px[i]);
      minZ = Math.min(minZ, pz[i]);
      maxZ = Math.max(maxZ, pz[i]);
    }
    this.bounds = { minX, maxX, minZ, maxZ };
  }

  /** Cari titik terdekat di garis tengah. hint = indeks sebelumnya (-1 = cari global). */
  locate(x: number, z: number, hint: number): Loc {
    const n = this.n;
    const px = this.px;
    const pz = this.pz;
    let best = -1;
    let bd = Infinity;
    if (hint >= 0) {
      for (let k = -30; k <= 30; k++) {
        const i = (hint + k + n) % n;
        const dx = x - px[i];
        const dz = z - pz[i];
        const d = dx * dx + dz * dz;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      if (bd > 45 * 45) best = -1;
    }
    if (best < 0) {
      bd = Infinity;
      for (let i = 0; i < n; i++) {
        const dx = x - px[i];
        const dz = z - pz[i];
        const d = dx * dx + dz * dz;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
    }
    const dx = x - px[best];
    const dz = z - pz[best];
    const along = dx * this.tx[best] + dz * this.tz[best];
    const lat = dx * this.nx[best] + dz * this.nz[best];
    let s = best * this.ds + along;
    if (s < 0) s += this.length;
    else if (s >= this.length) s -= this.length;
    const loc = this.loc;
    loc.i = best;
    loc.s = s;
    loc.lat = lat;
    return loc;
  }

  /** 0 aspal, 1 kerb, 2 rumput, 3 kerikil */
  surfaceAt(lat: number, i: number): number {
    const a = Math.abs(lat);
    if (a <= HALF_WIDTH) return 0;
    const kerb = lat > 0 ? this.kerbL[i] : this.kerbR[i];
    if (a <= HALF_WIDTH + kerb) return 1;
    return lat > 0 ? this.surfL[i] : this.surfR[i];
  }

  /** Posisi dunia pada jarak s dengan offset lateral. */
  pointAt(s: number, lat: number): { x: number; z: number; yaw: number; i: number } {
    const L = this.length;
    const ss = ((s % L) + L) % L;
    const i = Math.min(this.n - 1, Math.floor(ss / this.ds));
    return {
      x: this.px[i] + this.nx[i] * lat,
      z: this.pz[i] + this.nz[i] * lat,
      yaw: Math.atan2(this.tx[i], this.tz[i]),
      i,
    };
  }
}
