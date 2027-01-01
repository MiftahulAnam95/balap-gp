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
// Tepi aspal Samudra: motif dimulai setelah cat merah, dipisahkan sedikit aspal.
// Dipakai bersama oleh alas run-off, mesh batik, dan pita cat agar tak saling tumpang tindih.
export const SAMUDRA_PAINT_WIDTH = 3.05;
export const SAMUDRA_BATIK_GAP = 0.25;
export const CIRCUIT_NAME = 'Sirkuit Tanjung Angin';
export const START_AFTER_LAST = 35;

export const GRID_BOXES = 21;

/**
 * Kotak grid ke-k (0 = pole) di belakang garis start/finish: baris berisi 3 motor berjenjang.
 * `s` relatif terhadap garis (negatif = sebelum garis) dan menunjuk garis depan kotak.
 * Dipakai untuk marka di aspal (environment.js) dan posisi start Quick Race (race.js).
 */
export function gridBox(k) {
  const row = Math.floor(k / 3);
  const col = k % 3;
  return { s: -9 - row * 11 - col * 3, d: -4 + col * 4 };
}

/** Titik grid time attack: sedikit setelah keluar tikungan terakhir. */
export function startDistance(track) {
  const last = track.corners[track.corners.length - 1];
  return last ? (last.end * track.ds + START_AFTER_LAST) % track.length : 0;
}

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
const PX_SCALE = 2.6; // meter per piksel pada gambar referensi
const fromPx = (list, cu, cv) => list.map(([u, v, r]) => [(u - cu) * PX_SCALE, -(v - cv) * PX_SCALE, r * PX_SCALE]);
// Samudra Raya: layout fiktif, diambil dari siluet referensi (u, v, radius dalam piksel).
const SAMUDRA_PX = [
  [152, 92, 22], [462, 92, 22], [480, 200, 12], [428, 222, 12], [415, 255, 12], [448, 318, 14],
  [440, 398, 16], [362, 458, 18], [300, 455, 14], [236, 490, 14], [92, 520, 16], [112, 408, 18],
  [200, 388, 16], [218, 250, 15], [160, 200, 14], [100, 110, 16], [128, 26, 12], [152, 40, 8],
];
const CU = 281;
const CV = 275;
// Sentul International Circuit — centerline resmi dari SVG publik Will Pittenger
// (CC BY-SA 3.0), https://commons.wikimedia.org/wiki/File:Sental_International_Circuit.svg
// Path diekstrak lalu diskalakan agar panjang total 3.965 m. Koordinat game: +x timur,
// +z selatan; titik pertama adalah garis start/finish di lurus utama, arah balap ke kiri.
const SENTUL_PATH_START = [73.072, 372.048];
const SENTUL_PATH_CURVES = [
  [-19.609,371.944,-109.593,369.017,-201.889,369.996], [-243.258,370.438,-270.52,331.924,-271.142,299.461], [-272.329,237.045,-272.433,189.224,-273.45,125.558],
  [-273.998,91.294,-302.595,71.421,-332.187,48.867], [-397.585,-0.977,-466.205,-46.95,-533.278,-94.769], [-611.551,-150.574,-684.866,-202.16,-761.813,-258.925],
  [-782.968,-274.531,-779.939,-291.519,-772.073,-313.301], [-765.278,-332.117,-760.151,-345.091,-750.784,-358.701], [-739.851,-374.584,-713.221,-376.92,-699.229,-363.061],
  [-614.947,-279.582,-542.641,-191.854,-459.408,-107.081], [-452.799,-100.35,-440.529,-89.384,-432.476,-84.51], [-349.559,-34.323,-273.061,11.026,-192.142,59.383],
  [-174.667,69.826,-177.31,87.316,-185.986,101.191], [-193.486,113.185,-207.81,141.885,-173.931,142.23], [-34.56,143.66,117.482,154.874,262.877,157.375],
  [280.942,157.681,292.547,172.506,297.247,184.295], [309.354,214.666,317.072,249.649,330.334,279.454], [336.478,293.263,354.812,300.815,367.269,298.691],
  [491.392,277.532,612.103,252.658,736.619,224.821], [744.383,223.085,751.837,223.015,757.395,228.412], [766.803,237.546,772.74,250.237,777.145,262.526],
  [779.238,268.362,777.212,280.029,774.324,285.866], [761.138,312.518,746.868,335.248,730.72,358.71], [725.864,365.766,712.397,370.433,703.532,370.509],
  [492.581,372.324,284.42,372.286,73.072,372.048],
];

/** Sample kurva Bézier kubik tertutup menjadi polyline (meter, langkah ~2 m). */
function sampleBezierLoop(start, curves, step = 2) {
  const pts = [start.slice()];
  let from = start;
  for (const c of curves) {
    const p1 = [c[0], c[1]];
    const p2 = [c[2], c[3]];
    const to = [c[4], c[5]];
    const approx = Math.hypot(p1[0] - from[0], p1[1] - from[1]) +
      Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) + Math.hypot(to[0] - p2[0], to[1] - p2[1]);
    const count = Math.max(3, Math.ceil(approx / step));
    for (let k = 1; k <= count; k++) {
      const t = k / count;
      const u = 1 - t;
      pts.push([
        u * u * u * from[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * to[0],
        u * u * u * from[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * to[1],
      ]);
    }
    from = to;
  }
  return pts;
}

export const LAYOUTS = {
  tanjung: {
    name: 'Sirkuit Tanjung Angin', corners: CORNERS, start: [-60, 0],
    // Pit di luar sisi utara lurus utama: masuk selepas T11 dan bergabung lagi sebelum T1.
    pitlane: { side: 0, startCorner: 11, endCorner: 1, startAfter: 30, endBefore: 110, entryCorner: 11, exitCorner: 1, buildings: 16 },
  },
  samudra: {
    name: 'Sirkuit Samudra Raya',
    corners: fromPx(SAMUDRA_PX, CU, CV),
    start: [(300 - CU) * PX_SCALE, (92 - CV) * PX_SCALE],
    // Pelebaran ekstra gravel sisi luar: [nomorTikungan, ekstraMeter, sebelumMeter, sesudahMeter]
    wideGravel: [
      [1, 42, 46, 110],
      [2, 34, 105, 22],
      [10, 44, 75, 78],
      [15, 38, 62, 95],
      [16, 44, 85, -16],
      [17, 28, 42, 8],
    ],
    // Bahu aspal merah sepanjang dua sisi trek, tepat setelah kerb/garis tepi.
    // Batas hijau pada sejumlah sektor, [nomorTikungan, meter sebelum, meter sesudah].
    paintedRunoff: 3.5,
    greenTrackLimit: [
      [2, 48, 55], [5, 42, 46], [8, 48, 58],
      [10, 52, 72], [13, 52, 58], [15, 36, 90], [16, 115, 20], [17, 32, 12],
    ],
    // T1 tetap aspal polos. Pada T10 dan T15–T17, aspal luas juga berlanjut
    // DI LUAR pita batik seperti foto udara; bukan motif di atas gravel.
    // [nomorTikungan, lebar ekstra di luar pita merah, sebelumMeter, sesudahMeter]
    plainRunoff: [
      [1, 10.2, -16, 48],
      [10, 29, 42, 46],
      [15, 24, 38, 85],
      [16, 20, 120, -6],
      [17, 21, 40, 8],
    ],
    // Batik putih-merah melengkung di luar tikungan. Jenis 1 = meander T10;
    // jenis 2 = pita garis/siku di tiga tikungan terakhir (T15–T17).
    // [nomorTikungan, lebar ekstra, sebelumMeter, sesudahMeter, jenis]
    batikRunoff: [
      [10, 10.2, 42, 46, 1],
      [15, 10.0, 38, 85, 2],
      [16, 10.2, 120, -6, 2],
      [17, 10.2, 40, 8, 2],
    ],
    // Pagar terlihat dilepas di Tikungan 2; batas fisik tak terlihat tetap menjaga motor di area sirkuit.
    wallOpen: [{ corner: 2, before: 120, after: 45, collisionExtra: 14 }],
    // Pitlane di sisi kiri dengan jalan masuk setelah Tikungan 16 dan jalan keluar masuk ke Tikungan 1.
    pitlane: { side: 0, startCorner: 17, endCorner: 1, startAfter: 34, endBefore: 102, entryCorner: 16, exitCorner: 1, buildings: 16 },
    // Deretan tribun penonton di sisi kanan, dari selepas tikungan terakhir sampai mendekati tikungan pertama.
    mainGrandstand: { side: 1, startCorner: 17, endCorner: 1, startAfter: 24, endBefore: 20, count: 7, rows: 14 },
  },
  sentul: {
    name: 'Sentul International Circuit',
    centerline: sampleBezierLoop(SENTUL_PATH_START, SENTUL_PATH_CURVES),
    start: SENTUL_PATH_START,
    smoothRadius: 2, // path SVG sudah halus; jangan rounded berlebihan seperti poligon lama
    // Perkerasan run-off & gravel di sisi luar tikungan: [nomorTikungan, ekstraMeter, sebelumMeter, sesudahMeter]
    wideGravel: [
      [1, 30, 45, 70],   // T1 — ujung lurus utama
      [3, 30, 60, 30],   // T3/T4 — hairpin Recovery
      [6, 22, 45, 35],   // T6/T7 — belokan teknis
      [10, 30, 55, 45],  // T10/T11 — hairpin kanan
    ],
    // Pit di kanan arah balap (utara lurus utama). Berakhir di lurus sebelum
    // T1: mulut keluar tidak memotong apex/trotoar di sisi dalam tikungan.
    pitlane: { side: 1, startCorner: 11, endCorner: 1, startAfter: 26, endBefore: 130,
      entryCorner: 11, exitCorner: 1, exitAfter: -10, buildings: 16 },
    // Tribun utama berpindah ke kiri arah balap, di seberang pit.
    mainGrandstand: { side: 0, startCorner: 11, endCorner: 1, startAfter: 26, endBefore: 60, count: 7, rows: 14 },
    // Aspal hijau hanya di sisi luar beberapa tikungan, bukan di jalur masuk/keluar pit.
    greenLimitOutsideOnly: true,
    greenTrackLimit: [
      [2, 38, 45], [4, 32, 48], [5, 36, 30],
      [7, 35, 40], [8, 50, 44], [9, 32, 52],
    ],
  },
};

export const SURFACE = {
  TRACK: 0,
  KERB: 1,
  RUNOFF: 2,
  GRASS: 3,
  GRAVEL: 4,
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function buildOutline(CORNERS) {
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

export function createTrack(id = 'tanjung') {
  const layout = LAYOUTS[id] ?? LAYOUTS.tanjung;
  const outline = layout.centerline ?? buildOutline(layout.corners);
  let { pts } = resample(outline, 2);
  // Haluskan sambungan lurus -> tikungan supaya kemiringan motor bisa berkembang natural.
  const radius = layout.smoothRadius ?? 11;
  const sx = smoothLoop(pts.map((p) => p[0]), radius);
  const sz = smoothLoop(pts.map((p) => p[1]), radius);
  pts = Array.from(sx, (x, i) => [x, sz[i]]);

  // Titik nol = garis start di trek lurus utama.
  let start = 0;
  let best = Infinity;
  pts.forEach((p, i) => {
    const dist = Math.hypot(p[0] - layout.start[0], p[1] - layout.start[1]);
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

  // ---- Daftar tikungan (dihitung lebih dulu agar penampang gravel per tikungan bisa menggunakannya) ----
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

  // ---- Jalur pitlane: masuk dari tikungan terakhir, bergabung sebelum/di T1 ----
  const ease = (x) => {
    const u = clamp(x, 0, 1);
    return 0.5 - 0.5 * Math.cos(Math.PI * u);
  };
  let pit = null;
  if (layout.pitlane?.entryCorner && layout.pitlane?.exitCorner) {
    const cfg = layout.pitlane;
    const cEntry = corners[cfg.entryCorner - 1];
    const cLast = corners[cfg.startCorner - 1];
    const cExit = corners[cfg.exitCorner - 1];
    if (cEntry && cLast && cExit) {
      const sEntry0 = cEntry.end * ds - 6;
      const sSplit = sEntry0 + 70;
      // Jaga jarak entry -> pitwall walau entryCorner == startCorner (mis. Sentul).
      const sWall0 = Math.max(cLast.end * ds + 16, sEntry0 + 90);
      const sGar0 = sWall0 + 18;
      const sGar1 = cExit.start * ds + length - (cfg.endBefore ?? 102);
      const sWall1 = sGar1 + 14;
      const sMerge = sWall1 + 64;
      const sExit1 = cExit.start * ds + length + (cfg.exitAfter ?? 46);
      const side = cfg.side === 1 ? 1 : -1; // tanda d; positif = kanan arah balap
      const wallCenter = side * 11.1;

      const active = new Uint8Array(N);
      const pitIn = new Float32Array(N);
      const pitOut = new Float32Array(N);
      const pitWall = new Uint8Array(N);
      const garages = new Uint8Array(N);
      const wallIn = new Float32Array(N);
      const wallOut = new Float32Array(N);

      const unwrap = (s) => (s < 1000 ? s + length : s);
      for (let i = 0; i < N; i++) {
        const s = unwrap(i * ds);
        if (s < sEntry0 || s > sExit1) continue;
        active[i] = 1;
        let dIn = 6.95;
        if (s > sSplit && s < sWall0) dIn += (11.4 - 6.95) * ease((s - sSplit) / (sWall0 - sSplit));
        else if (s >= sWall0 && s <= sWall1) dIn = 11.4;
        else if (s > sWall1 && s < sMerge) dIn = 11.4 + (6.95 - 11.4) * ease((s - sWall1) / (sMerge - sWall1));

        let dOut = 21.4;
        if (s < sEntry0 + 62) dOut = 7.0 + (21.4 - 7.0) * ease((s - sEntry0) / 62);
        else if (s > sWall1) dOut = 21.4 + (7.0 - 21.4) * ease((s - sWall1) / (sExit1 - sWall1));

        pitIn[i] = side * dIn;
        pitOut[i] = side * dOut;
        if (s >= sWall0 && s <= sWall1) {
          pitWall[i] = 1;
          wallIn[i] = side * 10.8;
          wallOut[i] = side * 11.4;
        }
        if (s >= sGar0 - 4 && s <= sGar1 + 4) garages[i] = 1;
      }
      pit = {
        side,
        wallCenter,
        active,
        in: pitIn,
        out: pitOut,
        wall: pitWall,
        garages,
        wallIn,
        wallOut,
        sEntry0,
        sSplit,
        sWall0,
        sGar0,
        sGar1,
        sWall1,
        sMerge,
        sExit1,
        unwrap,
      };
    }
  }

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

    // Tambahan lebar gravel khusus pada tikungan yang ditentukan di konfigurasi layout.
    const extraRaw = new Float32Array(N);
    for (const [num, addM, beforeM, afterM] of layout.wideGravel ?? []) {
      const c = corners[num - 1];
      if (!c || c.dir * dir >= 0) continue; // hanya sisi luar tikungan
      const span = (c.end - c.start + N) % N;
      const bSteps = m(beforeM);
      const aSteps = m(afterM);
      for (let q = -bSteps; q <= span + aSteps; q++) {
        const idx = (c.start + q + N * 4) % N;
        if (addM > extraRaw[idx]) extraRaw[idx] = addM;
      }
    }
    const extra = smoothLoop(extraRaw, m(28));

    const wall = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let w = 13.5 + outWide[i] * 15 + extra[i];
      if (pit && dir === pit.side && pit.active[i]) w = Math.max(w, Math.abs(pit.out[i]) + 1.1);
      const c = k[i] * dir;
      if (c > 0.002) w = Math.min(w, 0.66 / c);
      wall[i] = w;
    }
    // Jangan sampai pagar menembus bagian lintasan lain yang berada di sisi yang sama.
    for (let i = 0; i < N; i++) {
      const nx = -tz[i] * dir;
      const nz = tx[i] * dir;
      for (let j = 0; j < N; j += 4) {
        const gap = Math.min((i - j + N) % N, (j - i + N) % N) * ds;
        if (gap < 110) continue;
        const dx = px[j] - px[i];
        const dz = pz[j] - pz[i];
        if (dx * nx + dz * nz <= 0) continue;
        const dist = Math.hypot(dx, dz);
        if (dist < wall[i] + 32) wall[i] = Math.min(wall[i], Math.max(HALF_WIDTH + 3, dist / 2 - 2.5));
      }
    }
    const wallMin = extremeLoop(wall, 5, 5, Math.min);
    const wallS = smoothLoop(wallMin, 9);
    for (let i = 0; i < N; i++) {
      const c = k[i] * dir;
      if (c > 0.002) wallS[i] = Math.min(wallS[i], 0.68 / c);
      if (pit && dir === pit.side && pit.active[i]) {
        wallS[i] = Math.max(wallS[i], Math.abs(pit.out[i]) + 1.1);
      }
    }

    // `visible` hanya untuk rendering; `collisionWall` tetap memberi batas keselamatan tak terlihat.
    const visible = new Float32Array(N);
    visible.fill(1);
    const openExtra = new Float32Array(N);
    for (const zone of layout.wallOpen ?? []) {
      const c = corners[zone.corner - 1];
      if (!c) continue;
      const span = (c.end - c.start + N) % N;
      for (let q = -m(zone.before ?? 60); q <= span + m(zone.after ?? 60); q++) {
        const idx = (c.start + q + N * 4) % N;
        visible[idx] = 0;
        openExtra[idx] = Math.max(openExtra[idx], zone.collisionExtra ?? 0);
      }
    }
    const collisionWall = new Float32Array(N);
    const openSmooth = smoothLoop(openExtra, m(18));
    for (let i = 0; i < N; i++) collisionWall[i] = wallS[i] + openSmooth[i];
    if (pit && dir === pit.side) {
      // Di depan deretan gedung garasi pit, papan/pagar sisi luar ditiadakan agar pintu garasi menghadap langsung ke jalan pitlane.
      for (let i = 0; i < N; i++) {
        if (pit.garages[i]) visible[i] = 0;
      }
    }

    // Lebarkan alas aspal di T1 (polos) dan di bawah motif lain dengan envelope
    // yang sama. Tak boleh ada motif yang mengambang di atas gravel atau pit exit.
    const batik = new Float32Array(N);
    const batikStyle = new Uint8Array(N);
    const plain = new Float32Array(N);
    let batikMax = 0;
    const taperSteps = m(20);
    const addShoulder = (regions, target, styleTarget = null) => {
      for (const [num, widthM, beforeM, afterM, style = 0] of regions ?? []) {
        const c = corners[num - 1];
        if (!c || c.dir * dir >= 0) continue; // hanya sisi luar tikungan
        const span = (c.end - c.start + N) % N;
        const bSteps = m(beforeM);
        const total = bSteps + span + m(afterM);
        for (let kStep = 0; kStep <= total; kStep++) {
          let env = 1;
          if (kStep < taperSteps) env = 0.5 - 0.5 * Math.cos((Math.PI * kStep) / taperSteps);
          else if (total - kStep < taperSteps) env = 0.5 - 0.5 * Math.cos((Math.PI * (total - kStep)) / taperSteps);
          const idx = (c.start - bSteps + kStep + N * 4) % N;
          const width = widthM * env;
          if (width > target[idx]) {
            target[idx] = width;
            if (styleTarget) styleTarget[idx] = style;
          }
        }
      }
    };
    addShoulder(layout.batikRunoff, batik, batikStyle);
    addShoulder(layout.plainRunoff, plain);

    // Zona track-limit hijau meruncing halus di ujung sektor; Samudra di
    // kedua sisi, Sentul hanya di sisi luar tikungan yang punya aspal run-off.
    const greenLimit = layout.greenTrackLimit ? new Float32Array(N) : null;
    if (greenLimit) {
      const taper = m(18);
      for (const [num, beforeM, afterM] of layout.greenTrackLimit) {
        const c = corners[num - 1];
        if (!c || (layout.greenLimitOutsideOnly && c.dir * dir >= 0)) continue;
        const span = (c.end - c.start + N) % N;
        const before = m(beforeM);
        const total = before + span + m(afterM);
        for (let q = 0; q <= total; q++) {
          const idx = (c.start - before + q + N * 4) % N;
          const fade = ease(Math.min(q, total - q, taper) / taper);
          greenLimit[idx] = Math.max(greenLimit[idx], fade);
        }
      }
    }

    const runoff = new Float32Array(N);
    const gravel = new Float32Array(N);
    const paintedGap = layout.paintedRunoff ? SAMUDRA_PAINT_WIDTH + SAMUDRA_BATIK_GAP : 0.45;
    for (let i = 0; i < N; i++) {
      // Jangan taruh kerb penghalang di mulut masuk dan keluar jalan pitlane.
      if (pit && dir === pit.side && pit.active[i]) {
        const s = pit.unwrap(i * ds);
        if ((s >= pit.sEntry0 - 6 && s <= pit.sSplit + 12) || (s >= pit.sMerge - 12 && s <= pit.sExit1 - 4)) {
          kerb[i] = 0;
        }
      }
      const room = Math.max(0, wallS[i] - HALF_WIDTH - kerb[i] - 1);
      const boost = clamp(extra[i] / 18, 0, 1);
      const baseRunoff = Math.max(outWide[i], boost * 0.7) * (8.5 - 3.5 * boost);
      const fromKerb = HALF_WIDTH + kerb[i];
      const start = Math.max(fromKerb + paintedGap,
        pit && dir === pit.side && pit.active[i] ? Math.abs(pit.out[i]) + 0.25 : 0);
      const offset = start - fromKerb;
      const needBatik = batik[i] > 0.02 ? offset + batik[i] + 0.35 : 0;
      const needPlain = plain[i] > 0.02 ? offset + plain[i] + 0.35 : 0;
      // Cat tepi, aspal polos T1, dan motif harus beralas aspal yang sama.
      // Di sisi pit, apron dan jalur masuk/keluar diatur oleh geometri pit.
      const shoulder = layout.paintedRunoff && !(pit && dir === pit.side && pit.active[i])
        ? layout.paintedRunoff : 0;
      runoff[i] = Math.min(room, Math.max(baseRunoff, needBatik, needPlain, shoulder));
      const gravCap = Math.max(outWide[i] * 9, boost > 0.01 ? room : 0);
      gravel[i] = Math.min(Math.max(0, room - runoff[i] - (2 - 0.6 * boost)), gravCap);
      // Gravel sisi pit tidak boleh menimpa jalan masuk, garasi, atau keluar pit.
      if (pit && dir === pit.side) {
        const s = pit.unwrap(i * ds);
        if (s >= pit.sEntry0 - 16 && s <= pit.sWall1 - 6) {
          if (s <= pit.sEntry0 + 22) {
            gravel[i] *= 1 - ease((s - (pit.sEntry0 - 16)) / 36);
          } else {
            gravel[i] = 0;
            runoff[i] = 0;
          }
        } else if (s > pit.sWall1 - 6 && s <= pit.sExit1) {
          const outerSpace = Math.max(0, wallS[i] - Math.abs(pit.out[i]) - 1.5);
          const fExit = ease((s - pit.sWall1) / 48);
          gravel[i] = Math.min(gravel[i] * fExit, outerSpace);
        }
      }
      // Setelah penyesuaian pit/dinding, motif yang tersisa harus sepenuhnya
      // beralas aspal; jika area menyempit, pendekkan motif, bukan biarkan melayang.
      batik[i] = Math.min(batik[i], Math.max(0, runoff[i] - offset - 0.35));
      if (batik[i] < 0.01) batikStyle[i] = 0;
      batikMax = Math.max(batikMax, batik[i]);
    }
    return { dir, kerb, wall: wallS, collisionWall, visible, runoff, gravel, batik, batikStyle, batikMax, greenLimit };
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

  // Ruas lurus (radius > 285 m) sebagai daftar: dipakai untuk menaruh tribun, pagar, dan pit.
  const flat = (i) => Math.abs(k[i]) < 0.0035;
  const straights = [];
  {
    let st = -1;
    for (let i = 0; i < N; i++)
      if (!flat(i)) {
        st = i;
        break;
      }
    if (st >= 0) {
      let run = null;
      for (let q = 1; q <= N; q++) {
        const i = (st + q) % N;
        const f = flat(i);
        if (f && !run) run = { i0: i, count: 0 };
        if (f) run.count++;
        if (!f && run) {
          const midI = (run.i0 + (run.count >> 1)) % N;
          if (run.count * ds >= 60)
            straights.push({ i0: run.i0, count: run.count, len: run.count * ds, midI, mid: midI * ds });
          run = null;
        }
      }
    }
  }
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = 0; i < N; i++) {
    bounds.minX = Math.min(bounds.minX, px[i]);
    bounds.maxX = Math.max(bounds.maxX, px[i]);
    bounds.minZ = Math.min(bounds.minZ, pz[i]);
    bounds.maxZ = Math.max(bounds.maxZ, pz[i]);
  }

  // Rentang fasilitas yang boleh melintasi garis start/finish (0), disimpan sebagai start + panjang.
  const spanBetweenCorners = (cfg) => {
    if (!cfg) return null;
    const first = corners[cfg.startCorner - 1];
    const last = corners[cfg.endCorner - 1];
    if (!first || !last) return null;
    const start = first.end * ds + (cfg.startAfter ?? 20);
    let end = last.start * ds - (cfg.endBefore ?? 45);
    if (end <= start) end += length;
    return { ...cfg, start, end, length: end - start, side: cfg.side ?? 0 };
  };
  const pitlane = spanBetweenCorners(layout.pitlane);
  const mainGrandstand = spanBetweenCorners(layout.mainGrandstand);

  // Vertex pembatas dalam koordinat dunia: sama seperti pita tembok yang
  // digambar, termasuk perubahan lebar yang curam di sisi luar tikungan.
  const collisionEdges = sides.map((sd) => {
    const x = new Float64Array(N);
    const z = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const d = sd.dir * sd.collisionWall[i];
      x[i] = px[i] - tz[i] * d;
      z[i] = pz[i] + tx[i] * d;
    }
    return { x, z };
  });

  const track = {
    id,
    name: layout.name,
    straights,
    bounds,
    pitlane,
    pit,
    mainGrandstand,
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
    lineK: lineKs, // kelengkungan garis balap (positif = kanan); dipakai AI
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

    wallAt(i, d, s = i * ds) {
      // Wall dirender sebagai strip antar vertex, bukan kepingan per indeks.
      const f = (((s % length) + length) % length) / ds;
      const a = Math.floor(f) % N;
      const b = (a + 1) % N;
      const t = f - Math.floor(f);
      const wall = sides[d >= 0 ? 1 : 0].collisionWall;
      return wall[a] + (wall[b] - wall[a]) * t;
    },

    /** Jarak bertanda dari roda ke dinding terdekat; positif = masih di dalam. */
    nearestWall(x, z, side, hint, out = {}) {
      const edge = collisionEdges[side > 0 ? 1 : 0];
      let best = Infinity;
      let nx = 0, nz = 0, cx = 0, cz = 0;
      // locate bisa pindah beberapa vertex ketika motor datang serong di
      // run-off lebar. Cari ruas dinding dalam jendela yang sama dengan locate.
      for (let q = -15; q <= 15; q++) {
        const a = (hint + q + N * 2) % N;
        const b = (a + 1) % N;
        const dx = edge.x[b] - edge.x[a];
        const dz = edge.z[b] - edge.z[a];
        const len2 = dx * dx + dz * dz;
        if (len2 < 1e-8) continue;
        const t = clamp(((x - edge.x[a]) * dx + (z - edge.z[a]) * dz) / len2, 0, 1);
        const pxWall = edge.x[a] + t * dx;
        const pzWall = edge.z[a] + t * dz;
        const dist2 = (x - pxWall) ** 2 + (z - pzWall) ** 2;
        if (dist2 < best) {
          best = dist2;
          const sign = side < 0 ? 1 : -1;
          const inv = sign / Math.sqrt(len2);
          nx = -dz * inv;
          nz = dx * inv;
          cx = pxWall;
          cz = pzWall;
        }
      }
      out.gap = (x - cx) * nx + (z - cz) * nz;
      out.nx = nx;
      out.nz = nz;
      // Tangent tetap searah lintasan, termasuk pada sisi kanan.
      out.heading = Math.atan2(nz * (side < 0 ? 1 : -1), -nx * (side < 0 ? 1 : -1));
      return out;
    },

    surfaceAt(i, d) {
      const a = Math.abs(d);
      if (a <= HALF_WIDTH) return SURFACE.TRACK;
      if (pit && pit.active[i] && d * pit.side > HALF_WIDTH) {
        const lateral = d * pit.side;
        // Aspal menghubungkan tepi trek ke pitwall, juga mulut cabang Sentul
        // yang meruncing sebelum tembok mulai/sesudah berakhir.
        if (pit.wall[i] && lateral <= Math.abs(pit.wallIn[i])) return SURFACE.RUNOFF;
        if (pit.side > 0 && !pit.wall[i] && lateral < Math.abs(pit.in[i])) return SURFACE.RUNOFF;
        if (lateral >= Math.abs(pit.in[i]) && lateral <= Math.abs(pit.out[i])) return SURFACE.TRACK;
        if (lateral > Math.abs(pit.out[i])) {
          const sd = sides[pit.side > 0 ? 1 : 0];
          // Run-off di exit bisa melebar ke luar jalur pit; roda tetap di aspal.
          const pavedOut = Math.max(HALF_WIDTH + sd.kerb[i] + sd.runoff[i], Math.abs(pit.out[i]));
          if (a <= pavedOut) return SURFACE.RUNOFF;
          return sd.gravel[i] > 0.1 && a <= pavedOut + sd.gravel[i] ? SURFACE.GRAVEL : SURFACE.GRASS;
        }
      }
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
  if (pit) {
    // Frame kedua bantalan ujung (kotak 1,2 x 0,85 m di environment).
    // Indeks pit.wall saja tidak menutupi muka kotak di depan/belakangnya.
    pit.endCaps = [pit.sWall0, pit.sWall1].map((s) => {
      const p = track.pose(s, pit.wallCenter);
      return { x: p.x, z: p.z, tx: p.tx, tz: p.tz };
    });
  }
  return track;
}
