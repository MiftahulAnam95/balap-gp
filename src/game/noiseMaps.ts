// Procedural noise maps: heightfield fraktal tileable yang dihasilkan murni dari kode
// (tanpa file gambar eksternal) lalu diturunkan menjadi roughness map + normal map
// tangent-space untuk memberi detail permukaan mikro pada material.
import * as THREE from 'three';

function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value noise fraktal tileable: lattice per oktaf dibungkus modulo periodenya. */
function makeNoiseHeight(size: number, seed: number): Float32Array {
  const rand = mulberry(seed);
  const h = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (const period of [4, 8, 16, 32, 64, 128]) {
    const grid = new Float32Array(period * period);
    for (let i = 0; i < grid.length; i++) grid[i] = rand();
    const at = (ix: number, iy: number) => grid[(((iy % period) + period) % period) * period + (((ix % period) + period) % period)];
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * period;
      const iy = Math.floor(gy);
      const fy = gy - iy;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * period;
        const ix = Math.floor(gx);
        const fx = gx - ix;
        const sx = fx * fx * (3 - 2 * fx);
        const v00 = at(ix, iy);
        const v10 = at(ix + 1, iy);
        const v01 = at(ix, iy + 1);
        const v11 = at(ix + 1, iy + 1);
        h[y * size + x] += amp * (v00 + (v10 - v00) * sx + (v01 - v00) * sy + (v00 - v10 - v01 + v11) * sx * sy);
      }
    }
    total += amp;
    amp *= 0.55;
  }
  for (let i = 0; i < h.length; i++) h[i] /= total;
  return h;
}

export interface ProceduralNoiseMaps {
  roughness: THREE.DataTexture;
  normal: THREE.DataTexture;
}

function dataTexture(data: Uint8Array, size: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Buat pasangan roughness+normal map dari satu heightfield noise (tileable). */
export function makeProceduralNoiseMaps(size = 256, seed = 1337): ProceduralNoiseMaps {
  const h = makeNoiseHeight(size, seed);
  const roughData = new Uint8Array(size * size * 4);
  const normData = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  const strength = 2.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const o = i * 4;
      // roughness: variasi halus 0,60..1,00 (dikali nilai roughness material)
      const rv = Math.round((0.6 + 0.4 * h[i]) * 255);
      roughData[o] = rv;
      roughData[o + 1] = rv;
      roughData[o + 2] = rv;
      roughData[o + 3] = 255;
      // normal dari gradien heightfield (indeks dibungkus → sambungan tile mulus)
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      normData[o] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      normData[o + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      normData[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      normData[o + 3] = 255;
    }
  }
  return { roughness: dataTexture(roughData, size), normal: dataTexture(normData, size) };
}

/**
 * Roughness map khusus satu kelas material: nilai roughness absolut di sekitar
 * `base` dengan variasi `variation` dari noise (dipakai dengan material.roughness = 1).
 */
export function makeRoughnessTexture(base: number, variation: number, seed = 41, size = 256): THREE.DataTexture {
  const h = makeNoiseHeight(size, seed);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < h.length; i++) {
    const v = Math.max(0.03, Math.min(1, base + (h[i] - 0.5) * 2 * variation));
    const b = Math.round(v * 255);
    data[i * 4] = b;
    data[i * 4 + 1] = b;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return dataTexture(data, size);
}

/** Texture RGB acak (untuk rotasi kernel SSAO per-piksel, dsb.). */
export function makeRandomNoiseTexture(size = 256, seed = 777): THREE.DataTexture {
  const rand = mulberry(seed);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.floor(rand() * 256);
    data[i + 1] = Math.floor(rand() * 256);
    data[i + 2] = Math.floor(rand() * 256);
    data[i + 3] = 255;
  }
  return dataTexture(data, size);
}

/** Clone texture noise dengan pengulangan sendiri (berbagi data gambar yang sama). */
export function cloneNoiseTexture(src: THREE.DataTexture, repeatX: number, repeatY: number): THREE.DataTexture {
  const t = src.clone();
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.needsUpdate = true;
  return t;
}
