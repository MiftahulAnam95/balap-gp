/**
 * Uji garis pandang kamera terhadap geometri sirkuit yang benar-benar digambar (tembok,
 * pitwall, tribun, gedung pit, gantry, papan jarak rem). Membaca mesh dari environment, jadi
 * benda baru di sirkuit otomatis ikut diperhitungkan.
 *
 * Segitiga disimpan dalam kisi XZ sehingga satu uji hanya memeriksa benda di sepanjang garis.
 * Permukaan datar (aspal, rumput), pagar kawat yang tembus pandang, dan pohon (instanced,
 * jauh di luar pembatas) tidak dianggap menghalangi.
 */

const CELL = 8; // m
const FLAT = 0.2; // m; segitiga yang seluruhnya di bawah ini adalah permukaan jalan/tanah
const OFFSET = 4096;
const key = (cx, cz) => (cx + OFFSET) * 8192 + (cz + OFFSET);

export class Sightline {
  /** @param {import('three').Object3D} root grup environment */
  constructor(root) {
    const tris = [];
    const v = new Float64Array(9);
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.noSight) return;
      if ([].concat(o.material).some((m) => m.transparent)) return;
      const position = o.geometry.attributes.position;
      const index = o.geometry.index;
      const m = o.matrixWorld.elements;
      const count = index ? index.count : position.count;
      for (let i = 0; i + 2 < count; i += 3) {
        let top = -Infinity;
        for (let k = 0; k < 3; k++) {
          const n = index ? index.getX(i + k) : i + k;
          const x = position.getX(n);
          const y = position.getY(n);
          const z = position.getZ(n);
          v[k * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
          v[k * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
          v[k * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
          top = Math.max(top, v[k * 3 + 1]);
        }
        if (top >= FLAT) for (let k = 0; k < 9; k++) tris.push(v[k]);
      }
    });
    this.tri = Float32Array.from(tris);
    const total = this.tri.length / 9;
    this.seen = new Uint32Array(total);
    this.stamp = 0;
    this.cells = new Map();
    const t = this.tri;
    for (let i = 0; i < total; i++) {
      const o = i * 9;
      const x0 = Math.floor(Math.min(t[o], t[o + 3], t[o + 6]) / CELL);
      const x1 = Math.floor(Math.max(t[o], t[o + 3], t[o + 6]) / CELL);
      const z0 = Math.floor(Math.min(t[o + 2], t[o + 5], t[o + 8]) / CELL);
      const z1 = Math.floor(Math.max(t[o + 2], t[o + 5], t[o + 8]) / CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const k = key(cx, cz);
          const list = this.cells.get(k);
          if (list) list.push(i);
          else this.cells.set(k, [i]);
        }
      }
    }
  }

  /**
   * Fraksi (0..1) dari titik a menuju b tempat pandangan pertama kali terhalang; 1 = bebas.
   * `any` = berhenti pada halangan pertama yang ditemukan (cukup untuk ya/tidak).
   */
  cast(ax, ay, az, bx, by, bz, any = false) {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const length = Math.hypot(dx, dy, dz);
    if (length < 0.5) return 1;
    // 0,3 m terakhir diabaikan: itu sudah badan motor/rider sendiri.
    let best = 1 - 0.3 / length;
    let found = false;
    const stamp = ++this.stamp;
    const t = this.tri;
    let cx = Math.floor(ax / CELL);
    let cz = Math.floor(az / CELL);
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const spanX = dx ? CELL / Math.abs(dx) : Infinity;
    const spanZ = dz ? CELL / Math.abs(dz) : Infinity;
    let nextX = dx ? ((cx + (dx > 0 ? 1 : 0)) * CELL - ax) / dx : Infinity;
    let nextZ = dz ? ((cz + (dz > 0 ? 1 : 0)) * CELL - az) / dz : Infinity;
    let entered = 0;
    while (entered <= best) {
      const list = this.cells.get(key(cx, cz));
      if (list) {
        for (let n = 0; n < list.length; n++) {
          const i = list[n];
          if (this.seen[i] === stamp) continue;
          this.seen[i] = stamp;
          // Möller–Trumbore dua sisi; arah tidak dinormalkan sehingga hasilnya fraksi ruas.
          const o = i * 9;
          const e1x = t[o + 3] - t[o];
          const e1y = t[o + 4] - t[o + 1];
          const e1z = t[o + 5] - t[o + 2];
          const e2x = t[o + 6] - t[o];
          const e2y = t[o + 7] - t[o + 1];
          const e2z = t[o + 8] - t[o + 2];
          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-9 && det < 1e-9) continue;
          const inv = 1 / det;
          const sx = ax - t[o];
          const sy = ay - t[o + 1];
          const sz = az - t[o + 2];
          const u = (sx * px + sy * py + sz * pz) * inv;
          if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y;
          const qy = sz * e1x - sx * e1z;
          const qz = sx * e1y - sy * e1x;
          const w = (dx * qx + dy * qy + dz * qz) * inv;
          if (w < 0 || u + w > 1) continue;
          const hit = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (hit > 1e-4 && hit < best) {
            best = hit;
            found = true;
            if (any) return hit;
          }
        }
      }
      if (nextX < nextZ) {
        entered = nextX;
        nextX += spanX;
        cx += stepX;
      } else {
        entered = nextZ;
        nextZ += spanZ;
        cz += stepZ;
      }
    }
    return found ? best : 1;
  }

  blocked(ax, ay, az, bx, by, bz) {
    return this.cast(ax, ay, az, bx, by, bz, true) < 1;
  }

  /** Motor dan helm di (x, z) sama-sama terlihat dari titik kamera. */
  sees(cx, cy, cz, x, z) {
    return !this.blocked(cx, cy, cz, x, 0.42, z) && !this.blocked(cx, cy, cz, x, 1.05, z);
  }
}
