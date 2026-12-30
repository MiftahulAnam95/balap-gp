/**
 * Tabrakan antar-motor sebagai benda padat. Tanpa ketergantungan ke Three.js.
 *
 * Tiap motor diwakili dua kapsul sejajar arah laju: jalur roda di aspal dan badan
 * motor+pembalap yang bergeser ke samping mengikuti sudut rebah. Karena itu dua motor yang
 * rebah berdampingan otomatis butuh ruang lebih lebar daripada saat tegak.
 */
export const BODY_RADIUS = 0.4; // m, setengah lebar setang/pembalap
const WHEEL_RADIUS = 0.22; // m, setengah lebar jalur roda
const HALF_SEGMENT = 0.65; // m; panjang total = 2 * (0,65 + 0,4) = 2,1 m
const BODY_HEIGHT = 0.8; // m, tinggi pusat badan dari aspal saat tegak
const REACH = 3.8; // m, di luar ini pasti tidak bersentuhan
const MAX_PUSH = 0.12; // m per motor per langkah; mencegah loncatan bila posisi awal menumpuk

/** Titik ujung (px, pz) terhadap ruas berpusat (cx, cz) berarah (fx, fz). */
function nearest(px, pz, cx, cz, fx, fz, out) {
  const t = Math.max(-HALF_SEGMENT, Math.min(HALF_SEGMENT, (px - cx) * fx + (pz - cz) * fz));
  out.x = cx + fx * t - px;
  out.z = cz + fz * t - pz;
  return Math.hypot(out.x, out.z);
}

const tmp = { x: 0, z: 0 };

/**
 * Tumpang tindih terdalam antara motor a dan b, atau null. Normal (nx, nz) menunjuk a -> b.
 * @returns {null | {depth:number, nx:number, nz:number}}
 */
export function bikeOverlap(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (dx * dx + dz * dz > REACH * REACH) return null;
  const afx = Math.sin(a.course);
  const afz = Math.cos(a.course);
  const bfx = Math.sin(b.course);
  const bfz = Math.cos(b.course);
  let best = null;
  for (let i = 0; i < 2; i++) {
    // Kanan arah laju = (-fz, fx); rebah positif = ke kanan.
    const ao = i ? Math.sin(a.lean) * BODY_HEIGHT : 0;
    const ax = a.x - afz * ao;
    const az = a.z + afx * ao;
    for (let j = 0; j < 2; j++) {
      const bo = j ? Math.sin(b.lean) * BODY_HEIGHT : 0;
      const bx = b.x - bfz * bo;
      const bz = b.z + bfx * bo;
      let dist = Infinity;
      let nx = 0;
      let nz = 0;
      for (const e of [-HALF_SEGMENT, HALF_SEGMENT]) {
        let d = nearest(ax + afx * e, az + afz * e, bx, bz, bfx, bfz, tmp);
        if (d < dist) {
          dist = d;
          nx = tmp.x;
          nz = tmp.z;
        }
        d = nearest(bx + bfx * e, bz + bfz * e, ax, az, afx, afz, tmp);
        if (d < dist) {
          dist = d;
          nx = -tmp.x;
          nz = -tmp.z;
        }
      }
      // Badan yang rebah sudah melewati garis motor sebelah: arah dorong tetap mengikuti urutan
      // posisi kedua motor, dan tumpang tindihnya justru lebih dalam.
      if (nx * dx + nz * dz < 0) dist = -dist;
      const depth = (i ? BODY_RADIUS : WHEEL_RADIUS) + (j ? BODY_RADIUS : WHEEL_RADIUS) - dist;
      if (depth <= 0 || (best && depth <= best.depth)) continue;
      if (Math.abs(dist) < 0.12) {
        // Garis tengah bersilangan: arah terdekat tidak bermakna, pisahkan ke samping.
        const side = -dx * afz + dz * afx >= 0 ? 1 : -1;
        nx = -afz * side;
        nz = afx * side;
      } else {
        nx /= dist;
        nz /= dist;
      }
      best = { depth, nx, nz };
    }
  }
  return best;
}

/** Terapkan perubahan kecepatan `j` searah normal pada satu motor. */
function impulse(p, nx, nz, j) {
  const fx = Math.sin(p.course);
  const fz = Math.cos(p.course);
  const along = nx * fx + nz * fz;
  const right = -nx * fz + nz * fx;
  // Senggolan samping hanya membelokkan arah; laju TIDAK dikurangi. Hanya benturan
  // depan-belakang yang memindahkan laju (total momentum kedua motor tetap).
  if (Math.abs(along) > 0.6) p.v = Math.max(0, p.v + j * along);
  if (p.v > 3) p.course -= Math.max(-0.12, Math.min(0.12, (j * right) / p.v));
}

/**
 * Pisahkan dua motor dan hilangkan laju saling mendekat.
 * @returns {number} laju benturan (m/s), atau -1 bila tidak bersentuhan
 */
export function resolveBikes(track, a, b) {
  const hit = bikeOverlap(a, b);
  if (!hit) return -1;
  const { nx, nz } = hit;
  const push = Math.min(MAX_PUSH, hit.depth * 0.5 + 0.0005);
  a.x -= nx * push;
  a.z -= nz * push;
  b.x += nx * push;
  b.z += nz * push;
  track.locate(a.x, a.z, a.loc.i, a.loc);
  track.locate(b.x, b.z, b.loc.i, b.loc);
  const closing =
    (Math.sin(a.course) * a.v - Math.sin(b.course) * b.v) * nx +
    (Math.cos(a.course) * a.v - Math.cos(b.course) * b.v) * nz;
  if (closing > 0) {
    impulse(a, nx, nz, -closing / 2);
    impulse(b, nx, nz, closing / 2);
  }
  return Math.max(0, closing);
}
