import * as THREE from 'three';

// Bentuk tajuk yang berbeda memecah pola pohon identik di sepanjang tiga sirkuit.
export const TREE_VARIANTS = [
  { name: 'trembesi', trunk: 3.1, spread: 3.5, rise: 0.6, lobes: 7, width: 1.55, depth: 1.25 },
  { name: 'mahoni', trunk: 4.1, spread: 2.4, rise: 1.4, lobes: 6, width: 1.38, depth: 1.7 },
  { name: 'ketapang', trunk: 3.55, spread: 3.0, rise: 1.0, lobes: 6, width: 1.5, depth: 1.35 },
];

const TWO_PI = Math.PI * 2;
const ATLAS_W = 1024;
const ATLAS_H = 512;
const TILE = 256;

// Seed lokal: varian geometri/tekstur tidak mengubah seed penempatan objek sirkuit.
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Batang, cabang, dan kartu rumpun daun berbagi satu atlas agar tetap satu draw call per sel. */
export function createTreeGeometry(variant = 0, distant = false) {
  const form = TREE_VARIANTS[variant];
  if (!form) throw new RangeError(`Varian pohon tidak dikenal: ${variant}`);
  const rand = random(7001 + variant * 741 + (distant ? 1 : 0));
  const pos = [];
  const norm = [];
  const uv = [];
  const color = [];
  const indices = [];
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

  function vertex(p, n, u, v, tint) {
    const i = pos.length / 3;
    pos.push(p.x, p.y, p.z);
    norm.push(n.x, n.y, n.z);
    uv.push(u, v);
    color.push(...tint);
    return i;
  }

  // Masing-masing ruas menyempit menuju ujung. Kulit kayu memakai kolom kiri atlas.
  function branch(a, b, baseRadius, tipRadius, shade = 1) {
    const axis = b.clone().sub(a).normalize();
    const right = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.92 ? v3(1, 0, 0) : v3(0, 1, 0)).normalize();
    const forward = new THREE.Vector3().crossVectors(axis, right).normalize();
    const sides = distant ? 5 : 7;
    const start = pos.length / 3;
    const tint = [shade, shade * 0.98, shade * 0.94];
    for (let end = 0; end < 2; end++) {
      const center = end ? b : a;
      const radius = end ? tipRadius : baseRadius;
      for (let j = 0; j <= sides; j++) {
        const angle = (j / sides) * TWO_PI;
        const n = right.clone().multiplyScalar(Math.cos(angle)).addScaledVector(forward, Math.sin(angle));
        const p = center.clone().addScaledVector(n, radius * (1 + 0.06 * Math.sin(j * 12.3 + variant * 4)));
        vertex(p, n, 0.012 + (j / sides) * 0.225, end ? 0.95 : 0.04, tint);
      }
    }
    for (let j = 0; j < sides; j++) {
      const a0 = start + j;
      const b0 = start + sides + 1 + j;
      indices.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
    }
  }

  const trunk = form.trunk;
  const lean = v3((rand() - 0.5) * 0.24, 0, (rand() - 0.5) * 0.24);
  const base = v3(0, 0, 0);
  const low = v3(lean.x * 0.34, trunk * 0.42, lean.z * 0.34);
  const crown = v3(lean.x, trunk, lean.z);
  branch(base, low, 0.38, 0.3);
  branch(low, crown, 0.3, 0.2);
  if (!distant) {
    // Akar banir dan kulit kayu yang meruncing membuat pangkal tidak tampak seperti tiang.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TWO_PI + rand() * 0.25;
      branch(v3(Math.cos(a) * 0.18, 0.43, Math.sin(a) * 0.18),
        v3(Math.cos(a) * (0.53 + rand() * 0.14), 0.025, Math.sin(a) * (0.53 + rand() * 0.14)),
        0.13, 0.015, 0.84);
    }
  }

  const lobes = [];
  for (let i = 0; i < form.lobes; i++) {
    const angle = ((i + (rand() - 0.5) * 0.35) / form.lobes) * TWO_PI;
    const r = form.spread * (0.66 + rand() * 0.26);
    const y = trunk + form.rise + (rand() - 0.5) * (variant === 1 ? 1.5 : 0.9);
    const end = v3(Math.cos(angle) * r + crown.x, y, Math.sin(angle) * r + crown.z);
    const fork = v3(end.x * 0.55, trunk + (y - trunk) * 0.44 + 0.18, end.z * 0.55);
    const root = v3(crown.x * 0.85, trunk * (0.79 + rand() * 0.15), crown.z * 0.85);
    branch(root, fork, 0.145, 0.105, 0.92);
    branch(fork, end, 0.105, 0.035, 0.9);
    if (!distant) {
      for (const sign of [-1, 1]) {
        const tip = end.clone().add(v3(Math.cos(angle + sign * 0.7) * 0.65, 0.25 + rand() * 0.35, Math.sin(angle + sign * 0.7) * 0.65));
        branch(fork.clone().lerp(end, 0.6), tip, 0.052, 0.014, 0.85);
      }
    }
    lobes.push({ center: end.clone().add(v3(0, 0.18, 0)), w: form.width * (0.86 + rand() * 0.34), h: form.depth * (0.86 + rand() * 0.34) });
  }
  // Rumpun puncak menutup ruang di antara percabangan, tanpa menutup batang bagian bawah.
  const top = crown.clone().add(v3(0, form.rise + (variant === 1 ? 1.85 : 1.35), 0));
  branch(crown, top, 0.18, 0.045, 0.91);
  lobes.push({ center: top, w: form.width * 1.13, h: form.depth * 1.08 });

  function leafCard(center, width, height, angle, tilt, tile, brightness) {
    const normal = v3(Math.sin(angle) * Math.cos(tilt), Math.sin(tilt), Math.cos(angle) * Math.cos(tilt));
    const right = v3(Math.cos(angle), 0, -Math.sin(angle));
    const up = new THREE.Vector3().crossVectors(normal, right).normalize();
    const roll = (rand() - 0.5) * 0.6;
    right.applyAxisAngle(normal, roll);
    up.applyAxisAngle(normal, roll);
    const hw = width * 0.5;
    const hh = height * 0.5;
    const tileX = TILE + (tile % 3) * TILE;
    const tileY = Math.floor(tile / 3) * TILE;
    const u0 = (tileX + 5) / ATLAS_W;
    const u1 = (tileX + TILE - 5) / ATLAS_W;
    const v0 = 1 - (tileY + 5) / ATLAS_H;
    const v1 = 1 - (tileY + TILE - 5) / ATLAS_H;
    const tint = [brightness * (0.95 + rand() * 0.1), brightness, brightness * (0.86 + rand() * 0.1)];
    const start = pos.length / 3;
    vertex(center.clone().addScaledVector(right, -hw).addScaledVector(up, -hh), normal, u0, v1, tint);
    vertex(center.clone().addScaledVector(right, hw).addScaledVector(up, -hh), normal, u1, v1, tint);
    vertex(center.clone().addScaledVector(right, hw).addScaledVector(up, hh), normal, u1, v0, tint);
    vertex(center.clone().addScaledVector(right, -hw).addScaledVector(up, hh), normal, u0, v0, tint);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }

  for (const [i, lobe] of lobes.entries()) {
    const count = distant ? (i === lobes.length - 1 ? 11 : 8) : (i === lobes.length - 1 ? 29 : 24);
    for (let j = 0; j < count; j++) {
      const a = rand() * TWO_PI;
      const r = Math.sqrt(rand()) * (0.83 + rand() * 0.18);
      const center = lobe.center.clone().add(v3(
        Math.cos(a) * r * lobe.w,
        (rand() * 2 - 1) * lobe.h * (0.65 + 0.25 * r),
        Math.sin(a) * r * lobe.w,
      ));
      const w = (distant ? 1.65 : 1.18) * (0.72 + rand() * 0.63);
      const h = w * (0.77 + rand() * 0.37);
      const brightness = 0.75 + (center.y / (trunk + form.rise + form.depth + 2.2)) * 0.27 + rand() * 0.14;
      leafCard(center, w, h, rand() * TWO_PI, (rand() - 0.3) * 0.72, Math.floor(rand() * 6), brightness);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(indices);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Atlas sRGB: kulit kayu di kiri; enam rumpun daun berlubang di kanan. */
export function createTreeTexture() {
  const rand = random(7157);
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#61523e';
  ctx.fillRect(0, 0, TILE, ATLAS_H);
  for (let i = 0; i < 4300; i++) {
    const x = rand() * TILE;
    const y = rand() * ATLAS_H;
    const dark = rand() > 0.42;
    ctx.fillStyle = dark ? `rgba(34,36,31,${0.08 + rand() * 0.3})` : `rgba(179,159,115,${0.07 + rand() * 0.21})`;
    ctx.fillRect(x, y, 0.5 + rand() * 3.5, 7 + rand() * 55);
  }

  for (let tile = 0; tile < 6; tile++) {
    const ox = TILE + (tile % 3) * TILE;
    const oy = Math.floor(tile / 3) * TILE;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.beginPath();
    ctx.rect(6, 6, TILE - 12, TILE - 12);
    ctx.clip();

    // Ranting tipis tampak melalui sela-sela helai, bukan gumpalan hijau solid.
    for (let j = 0; j < 18; j++) {
      const a = rand() * TWO_PI;
      const r = 55 + rand() * 80;
      ctx.strokeStyle = `rgba(52,60,35,${0.18 + rand() * 0.18})`;
      ctx.lineWidth = 0.8 + rand() * 1.3;
      ctx.beginPath();
      ctx.moveTo(128 + (rand() - 0.5) * 75, 132 + (rand() - 0.5) * 75);
      ctx.quadraticCurveTo(128 + Math.cos(a) * r * 0.7, 132 + Math.sin(a) * r * 0.7, 128 + Math.cos(a) * r, 132 + Math.sin(a) * r);
      ctx.stroke();
    }

    for (let i = 0; i < 490; i++) {
      const a = rand() * TWO_PI;
      const r = Math.sqrt(rand()) * (0.87 + 0.18 * Math.sin(a * (4 + tile % 3) + tile));
      const x = 128 + Math.cos(a) * r * 113;
      const y = 132 + Math.sin(a) * r * 109;
      const w = 3.2 + rand() * 5.8;
      const h = 8.5 + rand() * 12;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a + Math.PI * 0.5 + (rand() - 0.5) * 2.5);
      const lit = Math.floor(27 + rand() * 17 + (1 - y / TILE) * 8);
      const hue = 91 + tile * 3 + rand() * 32;
      ctx.fillStyle = `hsl(${hue} ${23 + rand() * 24}% ${lit}%)`;
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.55);
      ctx.quadraticCurveTo(w * 0.78, -h * 0.12, 0, h * 0.53);
      ctx.quadraticCurveTo(-w * 0.78, -h * 0.12, 0, -h * 0.55);
      ctx.fill();
      if (i % 3 === 0) {
        ctx.strokeStyle = 'rgba(196,213,159,0.25)';
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.moveTo(0, -h * 0.4);
        ctx.lineTo(0, h * 0.35);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 4;
  return texture;
}