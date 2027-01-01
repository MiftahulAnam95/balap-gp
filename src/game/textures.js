import * as THREE from 'three';

/** Tekstur prosedural digambar di canvas; sponsor pitwall memakai gambar lokal yang disediakan. */

const FONT = '"Plus Jakarta Sans Variable", "Arial Black", sans-serif';

let seed = 1337;
export function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
export const setSeed = (v) => {
  seed = v;
};

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(c, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

/** Value noise yang bisa diulang (tileable). */
function tileNoise(size, cells) {
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells;
    const y0 = Math.floor(fy);
    let ty = fy - y0;
    ty = ty * ty * (3 - 2 * ty);
    const y1 = (y0 + 1) % cells;
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const x0 = Math.floor(fx);
      let tx = fx - x0;
      tx = tx * tx * (3 - 2 * tx);
      const x1 = (x0 + 1) % cells;
      const a = g[y0 * cells + x0] * (1 - tx) + g[y0 * cells + x1] * tx;
      const b = g[y1 * cells + x0] * (1 - tx) + g[y1 * cells + x1] * tx;
      out[y * size + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

function noiseTexture(size, layers, shade, opts) {
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  const maps = layers.map(([cells]) => tileNoise(size, cells));
  for (let i = 0; i < size * size; i++) {
    let v = 0;
    for (let l = 0; l < layers.length; l++) v += (maps[l][i] - 0.5) * layers[l][1];
    const [r, g, b] = shade(v, rand());
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, opts);
}

export function asphaltTexture() {
  return noiseTexture(
    512,
    [
      [5, 16],
      [24, 12],
      [150, 30],
      [256, 34],
    ],
    (v, r) => {
      const chip = r > 0.985 ? 38 : r < 0.02 ? -26 : 0;
      const k = 128 + v + chip;
      return [k, k + 1, k + 4];
    },
    { aniso: 16 },
  );
}

export function asphaltBump() {
  return noiseTexture(
    256,
    [
      [128, 160],
      [48, 60],
    ],
    (v) => [128 + v, 128 + v, 128 + v],
    { srgb: false, aniso: 8 },
  );
}

/** Bayangan kontak untuk bidikan dekat, termasuk saat motor berada di bawah atap tribun. */
export function contactShadow(frontZ, rearZ) {
  const [c, x] = canvas(128, 256);
  const shade = (z, w, h, alpha) => {
    x.save();
    x.translate(64, 128 + z * 100);
    x.scale(w, h);
    const fade = x.createRadialGradient(0, 0, 0, 0, 0, 1);
    fade.addColorStop(0, `rgba(0,0,0,${alpha})`);
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = fade;
    x.fillRect(-1, -1, 2, 2);
    x.restore();
  };
  shade(0, 62, 125, 0.42);
  shade(frontZ, 17, 29, 0.82);
  shade(rearZ, 19, 33, 0.82);
  return toTexture(c, { repeat: false, srgb: false });
}

export function grassTexture() {
  return noiseTexture(
    512,
    [
      [6, 26],
      [40, 30],
      [180, 60],
    ],
    (v, r) => {
      const k = v + (r - 0.5) * 34;
      return [98 + k * 0.8, 122 + k, 58 + k * 0.5];
    },
    { aniso: 8 },
  );
}

export function gravelTexture() {
  return noiseTexture(
    256,
    [
      [8, 18],
      [64, 40],
      [128, 60],
    ],
    (v, r) => {
      const k = v + (r - 0.5) * 50;
      return [196 + k, 180 + k, 150 + k];
    },
    { aniso: 8 },
  );
}

export function concreteTexture() {
  return noiseTexture(
    256,
    [
      [4, 26],
      [32, 14],
      [128, 14],
    ],
    (v) => [186 + v, 185 + v, 180 + v],
  );
}

export const KERB_RED = '#d3200f';
// Merah batik sebelumnya; cat tepi dan sapuan luar Samudra memakai pigmen yang sama.
export const BATIK_RED = '#941617';

export function kerbTexture() {
  const [c, x] = canvas(64, 256);
  x.fillStyle = KERB_RED;
  x.fillRect(0, 0, 64, 128);
  x.fillStyle = '#f1efe9';
  x.fillRect(0, 128, 64, 128);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = `rgba(20,20,22,${rand() * 0.14})`;
    x.fillRect(rand() * 64, rand() * 256, 2 + rand() * 10, 2 + rand() * 4);
  }
  return toTexture(c, { aniso: 16 });
}

const between = (v, a, b) => v >= a && v < b;

/**
 * Pita batik dari foto udara: putih mendominasi, tiga jalur merah sejajar
 * mengikuti tikungan, dengan sambungan siku ala meander. U berulang sepanjang
 * lintasan, V dari sisi dekat kerb ke sisi luar. T10 lebih rapat daripada T15–T17.
 */
export function batikRunoffInk(u, v, style = 1) {
  const t = ((u % 1) + 1) % 1;
  if (between(v, 0.08, 0.14) || between(v, 0.46, 0.52) || between(v, 0.86, 0.92)) return true;
  if (style === 1) {
    return (between(t, 0.1, 0.16) && between(v, 0.14, 0.33))
      || (between(t, 0.1, 0.73) && between(v, 0.27, 0.33))
      || (between(t, 0.67, 0.73) && between(v, 0.33, 0.46))
      || (between(t, 0.24, 0.3) && between(v, 0.52, 0.76))
      || (between(t, 0.24, 0.84) && between(v, 0.7, 0.76))
      || (between(t, 0.78, 0.84) && between(v, 0.76, 0.86));
  }
  // Di tiga tikungan terakhir sambungan lebih jarang; garis memanjang lebih
  // dominan, seperti pita putih/merah di foto kedua.
  return (between(t, 0.16, 0.2) && between(v, 0.14, 0.46))
    || (between(t, 0.16, 0.76) && between(v, 0.34, 0.39))
    || (between(t, 0.72, 0.76) && between(v, 0.39, 0.46))
    || (between(t, 0.36, 0.41) && between(v, 0.52, 0.86))
    || (between(t, 0.36, 0.8) && between(v, 0.71, 0.76));
}

/** Tekstur merah di atas latar putih untuk dua gaya pita run-off Samudra. */
export function batikRunoffTexture(style = 1) {
  const W = 1024;
  const H = 512;
  const [c, ctx] = canvas(W, H);
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const pigment = Number.parseInt(BATIK_RED.slice(1), 16);
  const red = [(pigment >> 16) & 255, (pigment >> 8) & 255, pigment & 255];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let ink = 0;
      for (let sy = 0.25; sy < 1; sy += 0.5) {
        const v = (y + sy) / H;
        for (let sx = 0.25; sx < 1; sx += 0.5) {
          if (batikRunoffInk((x + sx) / W, v, style)) ink += 0.25;
        }
      }
      // Butiran halus cat di atas aspal supaya menyatu dengan permukaan sirkuit.
      const h = (((x * 73856093) ^ (y * 19349663)) >>> 0) / 4294967296 - 0.5;
      const grit = h * 11;
      const r = 244 + (red[0] - 244) * ink + grit;
      const g = 242 + (red[1] - 242) * ink + grit;
      const b = 236 + (red[2] - 236) * ink + grit;
      const idx = (y * W + x) * 4;
      d[idx] = r < 0 ? 0 : r > 255 ? 255 : r;
      d[idx + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      d[idx + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = toTexture(c, { repeat: false, aniso: 16 });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function checkerTexture() {
  const [c, x] = canvas(512, 64);
  const q = 32;
  for (let i = 0; i < 16; i++)
    for (let j = 0; j < 2; j++) {
      x.fillStyle = (i + j) % 2 ? '#f4f4f2' : '#15161a';
      x.fillRect(i * q, j * q, q, q);
    }
  return toTexture(c, { repeat: false, aniso: 16 });
}

const SPONSORS = [
  ['RAJAWALI', 'TYRES', '#143fae', '#ffd60a'],
  ['VOLTARA', 'ENERGY', '#ff3d14', '#ffffff'],
  ['SAMUDRA', 'OIL', '#f4f3ee', '#0f3fa8'],
  ['KOPI KAWI', '1928', '#ffd60a', '#14161c'],
  ['NUSALINK', '5G', '#0b8f6a', '#ffffff'],
  ['BRAMA', 'BRAKES', '#f4f3ee', '#d3200f'],
  ['ARGOJET', 'AIRLINES', '#14161c', '#ffffff'],
];
export const BOARD_ROWS = 9; // 7 sponsor + ban + guardrail

function fitText(x, text, maxW, size, weight = 900, stretch = 'expanded') {
  let s = size;
  do {
    x.font = `${weight} ${stretch} ${s}px ${FONT}`;
    s -= 2;
  } while (x.measureText(text).width > maxW && s > 8);
}

/** Atlas papan sponsor; tiap baris = satu papan 8 m x 1.1 m. */
export function boardAtlas() {
  const W = 1024;
  const H = 128;
  const [c, x] = canvas(W, H * BOARD_ROWS);
  SPONSORS.forEach(([name, sub, bg, fg], i) => {
    const y = i * H;
    x.fillStyle = bg;
    x.fillRect(0, y, W, H);
    x.save();
    x.beginPath();
    x.rect(0, y, W, H);
    x.clip();
    x.fillStyle = fg;
    x.beginPath();
    x.moveTo(26, y + 104);
    x.lineTo(70, y + 22);
    x.lineTo(112, y + 22);
    x.lineTo(68, y + 104);
    x.fill();
    x.globalAlpha = 0.55;
    x.beginPath();
    x.moveTo(84, y + 104);
    x.lineTo(128, y + 22);
    x.lineTo(146, y + 22);
    x.lineTo(102, y + 104);
    x.fill();
    x.globalAlpha = 1;
    x.textBaseline = 'middle';
    x.textAlign = 'left';
    fitText(x, name, 590, 100);
    x.fillText(name, 176, y + 68);
    x.textAlign = 'right';
    fitText(x, sub, 200, 44, 700);
    x.fillText(sub, W - 28, y + 70);
    x.fillStyle = 'rgba(0,0,0,.25)';
    x.fillRect(0, y + H - 5, W, 5);
    x.fillRect(W - 3, y, 3, H);
    x.restore();
  });
  // tembok ban berlapis sabuk
  let y = 7 * H;
  x.fillStyle = '#17181b';
  x.fillRect(0, y, W, H);
  for (let i = 0; i < 32; i++)
    for (let j = 0; j < 3; j++) {
      x.strokeStyle = '#34363b';
      x.lineWidth = 4;
      x.strokeRect(i * 32 + 2, y + 4 + j * 42, 28, 34);
    }
  for (let i = 0; i < 8; i++) {
    x.fillStyle = i % 2 ? '#d3200f' : '#ecebe5';
    x.fillRect(i * 128, y + 34, 128, 58);
  }
  // guardrail
  y = 8 * H;
  x.fillStyle = '#5b626b';
  x.fillRect(0, y, W, H);
  for (const r of [10, 68]) {
    const g = x.createLinearGradient(0, y + r, 0, y + r + 50);
    g.addColorStop(0, '#d9dde1');
    g.addColorStop(0.3, '#9aa1a8');
    g.addColorStop(0.5, '#c9ced3');
    g.addColorStop(0.75, '#8b929a');
    g.addColorStop(1, '#5d646c');
    x.fillStyle = g;
    x.fillRect(0, y + r, W, 50);
  }
  x.fillStyle = '#454b53';
  for (let i = 0; i < 4; i++) x.fillRect(i * 256 + 10, y, 14, H);
  return toTexture(c, { repeat: false, aniso: 16 });
}

/** Gambar sponsor dari unggahan, diulang hanya di muka pitwall yang menghadap trek. */
export function pitwallSponsorTexture() {
  const texture = new THREE.TextureLoader().load(new URL('../assets/gpart-pitwall.png', import.meta.url).href);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 16;
  return texture;
}

export function bannerTexture(name, bg, fg, w = 1024, h = 160) {
  const [c, x] = canvas(w, h);
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  x.fillStyle = fg;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  fitText(x, name, w * 0.88, h * 0.72);
  x.fillText(name, w / 2, h * 0.55);
  return toTexture(c, { repeat: false });
}

export function fenceTexture() {
  const [c, x] = canvas(128, 128);
  x.clearRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(70,76,84,.85)';
  x.lineWidth = 2.4;
  for (let i = -4; i < 8; i++) {
    x.beginPath();
    x.moveTo(i * 32, 0);
    x.lineTo(i * 32 + 128, 128);
    x.moveTo(i * 32 + 128, 0);
    x.lineTo(i * 32, 128);
    x.stroke();
  }
  return toTexture(c, { aniso: 8 });
}

export function crowdTexture() {
  const W = 2048;
  const H = 256;
  const [c, x] = canvas(W, H);
  const shirts = ['#d3341f', '#f0ede6', '#1d3f94', '#f2c417', '#24272e', '#2f8f6b', '#8fb9d9', '#e8762b', '#b9bcc2', '#7a1f2b'];
  const skins = ['#8d5a3b', '#b57a52', '#6e4229', '#d3a07a'];
  for (let v = 0; v < 2; v++) {
    const base = (v + 1) * 128;
    for (let i = 0; i < 46; i++) {
      if (rand() < 0.1) continue;
      const px = (i + 0.5) * (W / 46) + (rand() - 0.5) * 12;
      const up = rand() < 0.22 ? 12 : 0;
      const sh = shirts[Math.floor(rand() * shirts.length)];
      const sk = skins[Math.floor(rand() * skins.length)];
      const top = base - 66 - up - rand() * 8;
      x.fillStyle = sh;
      x.beginPath();
      x.roundRect(px - 15, top, 30, base - top, 9);
      x.fill();
      x.fillStyle = 'rgba(0,0,0,.22)';
      x.fillRect(px + 5, top + 8, 10, base - top);
      if (up || rand() < 0.15) {
        x.strokeStyle = sk;
        x.lineWidth = 6;
        x.beginPath();
        x.moveTo(px - 13, top + 8);
        x.lineTo(px - 20, top - 26);
        x.moveTo(px + 13, top + 8);
        x.lineTo(px + 20, top - 24);
        x.stroke();
      }
      x.fillStyle = sk;
      x.beginPath();
      x.arc(px, top - 11, 10.5, 0, 7);
      x.fill();
      x.fillStyle = rand() < 0.5 ? shirts[Math.floor(rand() * shirts.length)] : '#1c1613';
      x.beginPath();
      x.arc(px, top - 13, 11, Math.PI, 0);
      x.fill();
    }
  }
  return toTexture(c, { aniso: 4 });
}

export function pitTexture() {
  const [c, x] = canvas(1024, 512);
  x.fillStyle = '#dcdcd7';
  x.fillRect(0, 0, 1024, 512);
  // lantai atas: kaca
  const g = x.createLinearGradient(0, 40, 0, 210);
  g.addColorStop(0, '#5d7f9b');
  g.addColorStop(1, '#1c2c3a');
  x.fillStyle = g;
  x.fillRect(0, 50, 1024, 150);
  x.fillStyle = '#c9cac6';
  for (let i = 0; i <= 16; i++) x.fillRect(i * 64 - 3, 50, 6, 150);
  x.fillStyle = '#ff3d14';
  x.fillRect(0, 222, 1024, 26);
  // garasi
  for (let i = 0; i < 4; i++) {
    x.fillStyle = '#14171c';
    x.fillRect(i * 256 + 18, 276, 220, 236);
    x.fillStyle = '#23303d';
    x.fillRect(i * 256 + 34, 290, 188, 90);
    x.fillStyle = '#e9e7e0';
    x.fillRect(i * 256 + 60, 400, 60, 112);
    x.fillStyle = '#ff3d14';
    x.fillRect(i * 256 + 140, 430, 60, 82);
  }
  return toTexture(c, { aniso: 8 });
}

export function markerTexture(label) {
  const [c, x] = canvas(128, 128);
  x.fillStyle = '#f4f3ee';
  x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#14161c';
  x.fillRect(0, 0, 128, 10);
  x.fillRect(0, 118, 128, 10);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  fitText(x, label, 112, 70, 900, 'normal');
  x.fillText(label, 64, 68);
  return toTexture(c, { repeat: false });
}

// ---------------------------------------------------------------- Motor & pembalap

const INK = '#10131a';
const HOT = '#ff3d14';
const WHITE = '#f4f2ec';

/** Livery proyeksi samping. Separuh atas = sisi kanan motor (-x), separuh bawah = sisi kiri (+x). */
export const LIVERY = { z0: -1.08, z1: 1.08, y0: 0.14, y1: 1.24 };
export function liveryTexture() {
  const S = 2048;
  const H = S / 2;
  const [c, x] = canvas(S, S);
  for (const half of [0, 1]) {
    const front = half === 0 ? 1 : -1; // arah depan motor di canvas
    const X = (z) => {
      const u = (z - LIVERY.z0) / (LIVERY.z1 - LIVERY.z0);
      return (front > 0 ? u : 1 - u) * S;
    };
    const Y = (y) => half * H + (1 - (y - LIVERY.y0) / (LIVERY.y1 - LIVERY.y0)) * H;
    const poly = (color, pts) => {
      x.fillStyle = color;
      x.beginPath();
      pts.forEach(([z, y], i) => (i ? x.lineTo(X(z), Y(y)) : x.moveTo(X(z), Y(y))));
      x.fill();
    };
    const text = (s, z, y, px, color, tilt = 0, maxW = 900) => {
      x.save();
      x.translate(X(z), Y(y));
      x.rotate(tilt * front);
      x.transform(1, 0, -0.18, 1, 0, 0);
      x.fillStyle = color;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      fitText(x, s, maxW, px);
      x.fillText(s, 0, 0);
      x.restore();
    };
    x.save();
    x.beginPath();
    x.rect(0, half * H, S, H);
    x.clip();
    x.fillStyle = WHITE;
    x.fillRect(0, half * H, S, H);
    // bawah gelap
    poly(INK, [[1.1, 0.1], [1.1, 0.7], [0.62, 0.62], [0.3, 0.5], [-0.12, 0.62], [-0.4, 0.84], [-1.1, 0.95], [-1.1, 0.1]]);
    // sapuan oranye-merah
    poly(HOT, [[1.1, 0.7], [1.1, 0.84], [0.66, 0.74], [0.3, 0.62], [-0.1, 0.76], [-0.42, 0.92], [-1.1, 1.0], [-1.1, 0.95], [-0.4, 0.84], [-0.12, 0.62], [0.3, 0.5], [0.62, 0.62]]);
    poly(HOT, [[0.34, 1.3], [0.2, 1.3], [0.02, 0.86], [0.12, 0.86]]);
    poly(INK, [[0.16, 1.3], [0.1, 1.3], [-0.06, 0.88], [-0.01, 0.88]]);
    text('27', 0.56, 0.86, 170, INK, 0, 260);
    text('VOLTARA', 0.13, 0.41, 120, WHITE, 0.05, 490);
    text('RAJAWALI', 0.13, 0.295, 56, HOT, 0.04, 360);
    text('27', -0.74, 0.975, 96, INK, 0, 170);
    text('SAMUDRA', 0.14, 0.93, 52, INK, 0, 220);
    x.restore();
  }
  return toTexture(c, { repeat: false, aniso: 8 });
}

/** Wearpack bagian punggung (dilihat dari belakang; atas canvas = leher). */
export function suitBackTexture() {
  const [c, x] = canvas(512, 768);
  x.fillStyle = INK;
  x.fillRect(0, 0, 512, 768);
  x.fillStyle = WHITE;
  x.beginPath();
  x.moveTo(0, 0);
  x.lineTo(512, 0);
  x.lineTo(512, 250);
  x.lineTo(256, 330);
  x.lineTo(0, 250);
  x.fill();
  x.fillStyle = HOT;
  x.beginPath();
  x.moveTo(0, 250);
  x.lineTo(256, 330);
  x.lineTo(512, 250);
  x.lineTo(512, 300);
  x.lineTo(256, 384);
  x.lineTo(0, 300);
  x.fill();
  x.fillRect(0, 0, 70, 250);
  x.fillRect(442, 0, 70, 250);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillStyle = INK;
  x.fillStyle = WHITE;
  fitText(x, '27', 260, 210);
  x.fillText('27', 256, 490);
  fitText(x, 'RAJAWALI', 280, 46, 800);
  x.fillStyle = HOT;
  x.fillText('RAJAWALI', 256, 640);
  x.strokeStyle = 'rgba(255,255,255,.12)';
  x.lineWidth = 4;
  for (const p of [90, 422]) {
    x.beginPath();
    x.moveTo(p, 330);
    x.bezierCurveTo(p + (p < 256 ? 40 : -40), 470, p, 620, p + (p < 256 ? 26 : -26), 768);
    x.stroke();
  }
  return toTexture(c, { repeat: false });
}

/** Lengan/kaki: v = 0 pangkal sendi, 1 ujung. */
export function limbTexture(kind) {
  const [c, x] = canvas(128, 256);
  const art = {
    upperArm: [WHITE, HOT, INK],
    foreArm: [INK, HOT, INK],
    thigh: [INK, INK, WHITE],
    shin: [HOT, HOT, WHITE],
  }[kind];
  x.fillStyle = art[0];
  x.fillRect(0, 0, 128, 256);
  x.fillStyle = art[1];
  x.fillRect(0, 90, 128, 76);
  x.fillStyle = art[2];
  x.fillRect(0, 166, 128, 90);
  x.strokeStyle = 'rgba(0,0,0,.25)';
  x.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    x.beginPath();
    x.moveTo(0, 6 + i * 5);
    x.lineTo(128, 6 + i * 5);
    x.stroke();
  }
  const t = toTexture(c);
  t.flipY = false;
  return t;
}

export function helmetTexture() {
  const [c, x] = canvas(1024, 512);
  x.fillStyle = HOT;
  x.fillRect(0, 0, 1024, 512);
  x.fillStyle = WHITE;
  x.beginPath();
  x.moveTo(0, 210);
  for (let i = 0; i <= 8; i++) x.lineTo(i * 128, i % 2 ? 150 : 230);
  x.lineTo(1024, 300);
  for (let i = 8; i >= 0; i--) x.lineTo(i * 128, i % 2 ? 214 : 300);
  x.fill();
  x.fillStyle = INK;
  x.fillRect(0, 372, 1024, 140);
  x.fillStyle = INK;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  for (const p of [256, 768]) {
    fitText(x, '27', 120, 92);
    x.fillText('27', p, 330);
  }
  return toTexture(c, { repeat: false });
}
