/**
 * Data sirkuit (tanpa rendering).
 *
 * Bentuk sirkuit didefinisikan sebagai poligon yang tiap sudutnya dibulatkan dengan
 * radius tertentu, jadi lintasan dijamin tertutup dan trek lurusnya benar-benar lurus.
 *
 * Konvensi: `d` = jarak lateral dari garis tengah (positif = kanan arah balap).
 * Kelengkungan `k` positif = tikungan ke kanan.
 */

export const HALF_WIDTH = 7;
export const CIRCUIT_NAME = 'Sirkuit Tanjung Angin';

// x, y (utara positif), radius
const CORNERS = [
  [-600, 0, 62], // T11 kanan, masuk trek lurus utama
  [505, 0, 46], // T1 kanan, pengereman keras
  [455, -185, 52], // T2 kiri
  [715, -245, 48], // T3 kanan
  [680, -425, 50], // T4 kanan, masuk trek lurus belakang
  [35, -335, 26], // T5 hairpin kiri
  [430, -565, 66], // T6 kanan
  [330, -745, 62], // T7 kanan
  [-440, -650, 120], // T8 kanan cepat
  [-446, -425, 40], // T9 chicane kiri
  [-556, -345, 40], // T10 chicane kanan
];
const START_X = -60;

export const SURFACE = {
  TRACK: 0,
  KERB: 1,
  RUNOFF: 2,
  GRASS: 3,
  GRAVEL: 4,
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function buildOutline() {
  const pts = [];
  const n = CORNERS.length;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = CORNERS[(i + n - 1) % n];
    const [bx, by, r] = CORNERS[i];
    const [cx, cy] = CORNERS[(i + 1) % n];
    const l1 = Math.hypot(ax - bx, ay - by);
    const l2 = Math.hypot(cx - bx, cy - by);
    const u1x = (ax - bx) / l1;
    const u1y = (ay - by) / l1;
    const u2x = (cx - bx) / l2;
    const u2y = (cy - by) / l2;
    const inner = Math.acos(clamp(u1x * u2x + u1y * u2y, -1, 1));
    const t = r / Math.tan(inner / 2);
    const sx = bx + u1x * t;
    const sy = by + u1y * t;
    const bisLen = r / Math.sin(inner / 2);
    let mx = u1x + u2x;
    let my = u1y + u2y;
    const ml = Math.hypot(mx, my);
    mx /= ml;
    my /= ml;
    const ox = bx + mx * bisLen;
    const oy = by + my * bisLen;
    const a0 = Math.atan2(sy - oy, sx - ox);
    const ex = bx + u2x * t;
    const ey = by + u2y * t;
    let da = Math.atan2(ey - oy, ex - ox) - a0;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    const steps = Math.max(8, Math.ceil((Math.abs(da) * r) / 1.5));
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (da * k) / steps;
      pts.push([ox + Math.cos(a) * r, -(oy + Math.sin(a) * r)]);
    }
  }
  return pts;
}

function resample(pts, targetDs) {
  const n = pts.length;
  const cum = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const L = cum[n];
  const count = Math.round(L / targetDs);
  const out = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = (i / count) * L;
    while (cum[j + 1] < s) j++;
    const f = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    const a = pts[j];
    const b = pts[(j + 1) % n];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return { pts: out, length: L };
}

/** Gaussian blur melingkar untuk array 1D. */
function smoothLoop(arr, radius) {
  const n = arr.length;
  const out = new Float32Array(n);
  const w = [];
  let sum = 0;
  for (let k = -radius; k <= radius; k++) {
    const g = Math.exp(-(k * k) / (2 * (radius / 2.2) ** 2));
    w.push(g);
    sum += g;
  }
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = -radius; k <= radius; k++) v += arr[(i + k + n * 4) % n] * w[k + radius];
    out[i] = v / sum;
  }
  return out;
}

function extremeLoop(arr, before, after, fn) {
  const n = arr.length;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = arr[i];
    for (let k = -before; k <= after; k++) v = fn(v, arr[(i + k + n * 4) % n]);
    out[i] = v;
  }
  return out;
}

export function createTrack() {
  let { pts } = resample(buildOutline(), 2);
  // Haluskan sambungan lurus -> tikungan supaya kemiringan motor bisa berkembang natural.
  const sx = smoothLoop(pts.map((p) => p[0]), 11);
  const sz = smoothLoop(pts.map((p) => p[1]), 11);
  pts = Array.from(sx, (x, i) => [x, sz[i]]);

  // Titik nol = garis start di trek lurus utama.
  let start = 0;
  let best = Infinity;
  pts.forEach((p, i) => {
    const dist = Math.hypot(p[0] - START_X, p[1]);
    if (dist < best) {
      best = dist;
      start = i;
    }
  });
  pts = pts.slice(start).concat(pts.slice(0, start));
  const re = resample(pts, 2);
  pts = re.pts;

  const N = pts.length;
  const px = new Float64Array(N);
  const pz = new Float64Array(N);
  const tx = new Float64Array(N);
  const tz = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    px[i] = pts[i][0];
    pz[i] = pts[i][1];
  }
  let length = 0;
  for (let i = 0; i < N; i++) {
    const a = (i + N - 1) % N;
    const b = (i + 1) % N;
    const dx = px[b] - px[a];
    const dz = pz[b] - pz[a];
    const l = Math.hypot(dx, dz);
    tx[i] = dx / l;
    tz[i] = dz / l;
    length += Math.hypot(px[b] - px[i], pz[b] - pz[i]);
  }
  const ds = length / N;

  const rawK = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i + N - 1) % N;
    const b = (i + 1) % N;
    // belok kanan => (tx,tz) berputar ke arah vektor kanan (-tz, tx)
    const cross = tx[a] * tz[b] - tz[a] * tx[b];
    rawK[i] = Math.asin(clamp(cross, -1, 1)) / (2 * ds);
  }
  const k = smoothLoop(rawK, 3);

  // ---- Penampang melintang per sisi (0 = kiri, 1 = kanan) ----
  const m = (meters) => Math.round(meters / ds);
  const sides = [0, 1].map((side) => {
    const dir = side === 1 ? 1 : -1;
    const inside = new Float32Array(N);
    const outside = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const c = k[i] * dir;
      inside[i] = c > 0.0035 ? 1 : 0;
      outside[i] = c < -0.0035 ? 1 : 0;
    }
    const outWide = smoothLoop(extremeLoop(outside, m(24), m(34), Math.max), m(22));
    const outKerb = extremeLoop(outside, m(18), m(4), Math.max);
    // Kerb sisi luar hanya di pintu masuk dan keluar tikungan.
    const kerbRaw = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const exiting = outKerb[i] && !outside[(i + m(14)) % N];
      const entering = !outside[(i - m(10) + N) % N] && outside[(i + m(6)) % N];
      kerbRaw[i] = inside[i] || exiting || entering ? 1.35 : 0;
    }
    const kerb = smoothLoop(kerbRaw, 4);

    const wall = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let w = 13.5 + outWide[i] * 15;
      const c = k[i] * dir;
      if (c > 0.002) w = Math.min(w, 0.66 / c);
      wall[i] = w;
    }
    // Jangan sampai pagar menembus bagian lintasan lain.
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j += 4) {
        const gap = Math.min((i - j + N) % N, (j - i + N) % N) * ds;
        if (gap < 110) continue;
        const dist = Math.hypot(px[i] - px[j], pz[i] - pz[j]);
        if (dist < 64) wall[i] = Math.min(wall[i], Math.max(HALF_WIDTH + 3, dist / 2 - 2.5));
      }
    }
    const wallMin = extremeLoop(wall, 5, 5, Math.min);
    const wallS = smoothLoop(wallMin, 9);

    const runoff = new Float32Array(N);
    const gravel = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const room = Math.max(0, wallS[i] - HALF_WIDTH - kerb[i] - 1);
      runoff[i] = Math.min(room, outWide[i] * 8.5);
      gravel[i] = Math.min(Math.max(0, room - runoff[i] - 2), outWide[i] * 9);
    }
    return { dir, kerb, wall: wallS, runoff, gravel };
  });

  // ---- Garis balap (minimum curvature) untuk jejak karet di aspal & papan jarak rem ----
  const stride = 4;
  const M = Math.floor(N / stride);
  const idx = Array.from({ length: M }, (_, j) => Math.floor((j * N) / M));
  const off = new Float64Array(M);
  const lim = HALF_WIDTH - 1.3;
  const qx = new Float64Array(M);
  const qz = new Float64Array(M);
  for (let j = 0; j < M; j++) {
    qx[j] = px[idx[j]];
    qz[j] = pz[idx[j]];
  }
  for (let it = 0; it < 6000; it++) {
    for (let j = 0; j < M; j++) {
      const a = (j + M - 2) % M;
      const b = (j + M - 1) % M;
      const c = (j + 1) % M;
      const d = (j + 2) % M;
      const gx = qx[a] - 4 * qx[b] + 6 * qx[j] - 4 * qx[c] + qx[d];
      const gz = qz[a] - 4 * qz[b] + 6 * qz[j] - 4 * qz[c] + qz[d];
      const i = idx[j];
      const nx = -tz[i];
      const nz = tx[i];
      off[j] = clamp(off[j] - 0.16 * (gx * nx + gz * nz), -lim, lim);
      qx[j] = px[i] + nx * off[j];
      qz[j] = pz[i] + nz * off[j];
    }
  }
  const lineRaw = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const f = (i / N) * M;
    const j = Math.floor(f);
    lineRaw[i] = off[j % M] + (off[(j + 1) % M] - off[j % M]) * (f - j);
  }
  const line = smoothLoop(lineRaw, 6);

  // Kelengkungan garis balap -> profil kecepatan target.
  const lineK = new Float32Array(N);
  {
    const step = 3;
    const pos = (i) => {
      const j = (i + N) % N;
      return [px[j] - tz[j] * line[j], pz[j] + tx[j] * line[j]];
    };
    for (let i = 0; i < N; i++) {
      const a = pos(i - step);
      const b = pos(i);
      const c = pos(i + step);
      const ux = b[0] - a[0];
      const uz = b[1] - a[1];
      const vx = c[0] - b[0];
      const vz = c[1] - b[1];
      const ang = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
      lineK[i] = ang / ((Math.hypot(ux, uz) + Math.hypot(vx, vz)) / 2);
    }
  }
  const lineKs = smoothLoop(lineK, 4);
  const speed = new Float32Array(N);
  for (let i = 0; i < N; i++) speed[i] = Math.min(94, Math.sqrt(14.2 / Math.max(1e-4, Math.abs(lineKs[i]))));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = N - 1; i >= 0; i--) {
      const nxt = speed[(i + 1) % N];
      speed[i] = Math.min(speed[i], Math.sqrt(nxt * nxt + 2 * 9.6 * ds));
    }
  }

  // ---- Daftar tikungan ----
  const corners = [];
  {
    const th = 0.004;
    let i0 = 0;
    while (Math.abs(k[i0]) > th) i0++;
    let cur = null;
    for (let q = 0; q < N; q++) {
      const i = (i0 + q) % N;
      const sgn = k[i] > th ? 1 : k[i] < -th ? -1 : 0;
      if (cur && sgn !== cur.dir) {
        corners.push(cur);
        cur = null;
      }
      if (!cur && sgn) cur = { start: i, end: i, dir: sgn, maxK: 0, apex: i };
      if (cur) {
        cur.end = i;
        if (Math.abs(k[i]) > cur.maxK) {
          cur.maxK = Math.abs(k[i]);
          cur.apex = i;
        }
      }
    }
    if (cur) corners.push(cur);
  }

  const track = {
    N,
    ds,
    length,
    px,
    pz,
    tx,
    tz,
    k,
    sides,
    line,
    lineSpeed: speed,
    corners,

    /** Posisi & arah di jarak s, offset lateral d. */
    pose(s, d = 0, out = {}) {
      const f = ((((s % length) + length) % length) / length) * N;
      const i = Math.floor(f) % N;
      const j = (i + 1) % N;
      const t = f - Math.floor(f);
      let ax = tx[i] + (tx[j] - tx[i]) * t;
      let az = tz[i] + (tz[j] - tz[i]) * t;
      const l = Math.hypot(ax, az);
      ax /= l;
      az /= l;
      out.i = i;
      out.tx = ax;
      out.tz = az;
      out.x = px[i] + (px[j] - px[i]) * t - az * d;
      out.z = pz[i] + (pz[j] - pz[i]) * t + ax * d;
      out.heading = Math.atan2(ax, az);
      return out;
    },

    /** Proyeksi titik ke garis tengah. `hint` = indeks terakhir (pencarian lokal, murah). */
    locate(x, z, hint, out) {
      let bi = hint;
      let bd = Infinity;
      for (let q = -14; q <= 14; q++) {
        const i = (hint + q + N) % N;
        const dx = x - px[i];
        const dz = z - pz[i];
        const dd = dx * dx + dz * dz;
        if (dd < bd) {
          bd = dd;
          bi = i;
        }
      }
      const dx = x - px[bi];
      const dz = z - pz[bi];
      const along = dx * tx[bi] + dz * tz[bi];
      const t = clamp(along / ds, -1, 1);
      const j = (bi + (t >= 0 ? 1 : N - 1)) % N;
      const at = Math.abs(t);
      let ax = tx[bi] + (tx[j] - tx[bi]) * at;
      let az = tz[bi] + (tz[j] - tz[bi]) * at;
      const l = Math.hypot(ax, az);
      ax /= l;
      az /= l;
      const cx = px[bi] + (px[j] - px[bi]) * at;
      const cz = pz[bi] + (pz[j] - pz[bi]) * at;
      out.i = bi;
      out.s = (((bi + t) * ds) % length + length) % length;
      out.d = -(x - cx) * az + (z - cz) * ax;
      out.tx = ax;
      out.tz = az;
      out.k = k[bi] + (k[j] - k[bi]) * at;
      return out;
    },

    wallAt(i, d) {
      return sides[d >= 0 ? 1 : 0].wall[i];
    },

    surfaceAt(i, d) {
      const a = Math.abs(d);
      if (a <= HALF_WIDTH) return SURFACE.TRACK;
      const sd = sides[d >= 0 ? 1 : 0];
      let e = HALF_WIDTH + sd.kerb[i];
      if (a <= e) return SURFACE.KERB;
      e += sd.runoff[i];
      if (a <= e) return SURFACE.RUNOFF;
      e += sd.gravel[i];
      if (a <= e) return SURFACE.GRAVEL;
      return SURFACE.GRASS;
    },
  };
  return track;
}
