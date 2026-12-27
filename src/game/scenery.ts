// Lingkungan sirkuit: lintasan, kerb, run-off, pagar, tribun, papan sponsor, pepohonan.
import * as THREE from 'three';
import { Track, HALF_WIDTH, GRID_DISTANCE } from './track';
import { makeProceduralNoiseMaps, makeRoughnessTexture, cloneNoiseTexture } from './noiseMaps';
import { Reflector } from 'three/addons/objects/Reflector.js';

type Off = (i: number) => number;

interface RibbonOpts {
  offA: Off;
  offB: Off;
  yA: number;
  yB: number;
  vScale?: number;
  uScale?: number;
  include?: (i: number) => boolean;
  worldUV?: number;
  vertical?: boolean;
  range?: [number, number];
  uv01?: [number, number];
}

function ribbon(track: Track, o: RibbonOpts): THREE.BufferGeometry {
  const n = track.n;
  const r0 = o.range ? o.range[0] : 0;
  const r1 = o.range ? o.range[1] : n;
  const rows = r1 - r0 + 1;
  const pos = new Float32Array(rows * 6);
  const uv = new Float32Array(rows * 4);
  for (let r = 0; r < rows; r++) {
    const rr = r0 + r;
    const i = ((rr % n) + n) % n;
    const s = rr * track.ds;
    const a = o.offA(i);
    const b = o.offB(i);
    const xa = track.px[i] + track.nx[i] * a;
    const za = track.pz[i] + track.nz[i] * a;
    const xb = track.px[i] + track.nx[i] * b;
    const zb = track.pz[i] + track.nz[i] * b;
    pos.set([xa, o.yA, za, xb, o.yB, zb], r * 6);
    if (o.worldUV) uv.set([xa / o.worldUV, za / o.worldUV, xb / o.worldUV, zb / o.worldUV], r * 4);
    else if (o.vertical) uv.set([s * (o.uScale ?? 0.25), 0, s * (o.uScale ?? 0.25), 1], r * 4);
    else if (o.uv01) uv.set([0, 0, o.uv01[0], o.uv01[1]], r * 4);
    else uv.set([0, s * (o.vScale ?? 0.1), o.uScale ?? 1, s * (o.vScale ?? 0.1)], r * 4);
  }
  const idx: number[] = [];
  const mid = (((r0 + (r1 - r0) / 2) % n) + n) % n;
  const leftFirst = o.offA(mid) >= o.offB(mid);
  for (let r = 0; r < rows - 1; r++) {
    const i = (((r0 + r) % n) + n) % n;
    if (o.include && !o.include(i)) continue;
    const a = r * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (leftFirst) idx.push(a, b, c, b, d, c);
    else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, aniso = 8): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

function noiseFill(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  base: [number, number, number],
  amp: number,
  rand: () => number,
  speck = 0.05,
) {
  const img = g.createImageData(w, h);
  const d = img.data;
  for (let i = 0; i < w * h; i++) {
    const nz = (rand() - 0.5) * 2 * amp;
    const q = rand();
    const k = q < speck ? 1.45 : q > 1 - speck ? 0.62 : 1;
    d[i * 4] = Math.max(0, Math.min(255, (base[0] + nz) * k));
    d[i * 4 + 1] = Math.max(0, Math.min(255, (base[1] + nz) * k));
    d[i * 4 + 2] = Math.max(0, Math.min(255, (base[2] + nz) * k));
    d[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

const SPONSORS: { name: string; bg: string; fg: string }[] = [
  { name: 'VOLT', bg: '#ffd400', fg: '#0a0a0a' },
  { name: 'APEX', bg: '#d8121c', fg: '#ffffff' },
  { name: 'NITROX', bg: '#0b0d10', fg: '#8dff2a' },
  { name: 'KAIRO', bg: '#f4f5f7', fg: '#0b2fbe' },
  { name: 'ZEPHYR', bg: '#0b2fbe', fg: '#ffffff' },
  { name: 'TORQ', bg: '#ff6a00', fg: '#0a0a0a' },
  { name: 'HELIX', bg: '#0f7a4a', fg: '#ffffff' },
  { name: 'ORBIT', bg: '#15171c', fg: '#ffd400' },
];

export function buildScenery(scene: THREE.Scene, track: Track): void {
  const rand = mulberry(20260);
  const n = track.n;
  const L = track.length;
  const HW = HALF_WIDTH;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = false, receive = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    scene.add(m);
    return m;
  };

  // ---------------- tekstur ----------------
  const asphalt = tex(512, 512, (g, w, h) => {
    noiseFill(g, w, h, [92, 94, 98], 15, rand, 0.06);
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.3, 'rgba(0,0,0,0.2)');
    grad.addColorStop(0.7, 'rgba(0,0,0,0.2)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  const grass = tex(256, 256, (g, w, h) => noiseFill(g, w, h, [62, 104, 44], 16, rand, 0.1), 4);
  const gravel = tex(256, 256, (g, w, h) => noiseFill(g, w, h, [172, 156, 130], 18, rand, 0.12), 4);
  const kerb = tex(8, 64, (g, w, h) => {
    g.fillStyle = '#c8102e';
    g.fillRect(0, 0, w, h / 2);
    g.fillStyle = '#f1f1f1';
    g.fillRect(0, h / 2, w, h / 2);
  });
  const wallTex = tex(256, 64, (g, w, h) => {
    noiseFill(g, w, h, [190, 193, 198], 7, rand, 0.02);
    g.fillStyle = '#7c8087';
    g.fillRect(0, 0, w, 9);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 2, h);
    g.fillStyle = '#0b2fbe';
    g.fillRect(0, 40, w, 10);
  });
  const fenceTex = tex(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(200,205,214,1)';
    g.lineWidth = 1.6;
    for (let k = 0; k <= 4; k++) {
      g.beginPath();
      g.moveTo(k * 16, 0);
      g.lineTo(k * 16, h);
      g.moveTo(0, k * 16);
      g.lineTo(w, k * 16);
      g.stroke();
    }
    g.fillStyle = 'rgba(120,125,135,1)';
    g.fillRect(0, 0, 4, h);
  });
  const atlas = tex(2048, 128, (g, _w, h) => {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    SPONSORS.slice(0, 4).forEach((s, k) => {
      g.fillStyle = s.bg;
      g.fillRect(k * 512, 0, 512, h);
      g.fillStyle = s.fg;
      g.font = 'italic 900 92px Arial, Helvetica, sans-serif';
      g.fillText(s.name, k * 512 + 256, h / 2 + 6);
    });
  });
  const crowd = tex(256, 256, (g, w, h) => {
    g.fillStyle = '#1a1e26';
    g.fillRect(0, 0, w, h);
    const pal = ['#d8121c', '#f4f5f7', '#0b2fbe', '#ffd400', '#e0a070', '#c68642', '#2a2d34', '#8dff2a', '#ff6a00', '#c9c9c9'];
    for (let y = 4; y < h; y += 9) {
      for (let x = 2 + (rand() * 3) | 0; x < w; x += 6) {
        if (rand() < 0.12) continue;
        g.fillStyle = pal[(rand() * pal.length) | 0];
        g.fillRect(x, y, 4, 5);
        g.fillStyle = '#d9a47a';
        g.fillRect(x + 1, y - 2, 2, 2);
      }
    }
  });
  const checker = tex(64, 64, (g, w, h) => {
    g.fillStyle = '#f4f4f4';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#0a0a0a';
    g.fillRect(0, 0, w / 2, h / 2);
    g.fillRect(w / 2, h / 2, w / 2, h / 2);
  });
  checker.magFilter = THREE.NearestFilter;
  const gridTex = tex(256, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#f4f4f4';
    const rowH = h / 10; // 10 slot
    for (let r = 0; r < 10; r++) {
      const y = h - (r + 1) * rowH + 10;
      const cx = r % 2 === 0 ? w * 0.3 : w * 0.7;
      g.fillRect(cx - 22, y, 44, 4);
      g.fillRect(cx - 22, y, 4, 16);
      g.fillRect(cx + 18, y, 4, 16);
    }
  });
  const buildingTex = tex(512, 128, (g, w, h) => {
    g.fillStyle = '#e9ebee';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#0b2fbe';
    g.fillRect(0, 0, w, 22);
    g.fillStyle = '#d8121c';
    g.fillRect(0, 22, w, 4);
    for (let x = 8; x < w; x += 64) {
      g.fillStyle = '#2b2f36';
      g.fillRect(x, 44, 52, 84);
      g.fillStyle = '#454a54';
      g.fillRect(x + 4, 48, 44, 30);
    }
  });
  const gantryTex = tex(1024, 128, (g, w, h) => {
    g.fillStyle = '#0a0c10';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        g.fillStyle = (x + y) % 2 ? '#0a0a0a' : '#f4f4f4';
        g.fillRect(x * 32, y * 32, 32, 32);
        g.fillRect(w - 128 + x * 32, y * 32, 32, 32);
      }
    }
    g.fillStyle = '#ffffff';
    g.font = 'italic 900 42px Arial, Helvetica, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('TIRTA SAMUDRA  •  START / FINISH', w / 2, h / 2 + 3);
  });
  const boardTex = (label: string) =>
    tex(128, 160, (g, w, h) => {
      g.fillStyle = '#f4f4f4';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#d8121c';
      g.fillRect(0, 0, w, 22);
      g.fillStyle = '#0a0a0a';
      g.font = '900 70px Arial, Helvetica, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, w / 2, h / 2 + 16);
    });

  // ---------------- material ----------------
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  // detail permukaan prosedural: noise → normal map (tileable) + roughness map khusus per permukaan
  const noiseMaps = makeProceduralNoiseMaps();
  const nz = (rx: number, ry: number, s: number, rough: THREE.DataTexture) => ({
    roughnessMap: cloneNoiseTexture(rough, rx, ry),
    normalMap: cloneNoiseTexture(noiseMaps.normal, rx, ry),
    normalScale: new THREE.Vector2(s, s),
  });
  const roughAsphalt = makeRoughnessTexture(0.93, 0.07, 51);
  const roughGrass = makeRoughnessTexture(0.97, 0.04, 52);
  const roughGravel = makeRoughnessTexture(0.96, 0.05, 53);
  const roughConcrete = makeRoughnessTexture(0.9, 0.09, 54);
  const mAsphalt = std({ map: asphalt, roughness: 1, metalness: 0, ...nz(6, 6, 0.35, roughAsphalt) });
  const mGrass = std({ map: grass, roughness: 1, ...nz(1, 1, 0.4, roughGrass) });
  const mGravel = std({ map: gravel, roughness: 1, ...nz(1, 1, 0.5, roughGravel) });
  const mKerb = std({ map: kerb, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -20 });
  const mLine = std({ color: 0xf2f2f2, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -20 });
  const mWall = std({ map: wallTex, roughness: 1, side: THREE.DoubleSide, ...nz(4, 1, 0.3, roughConcrete) });
  const mFence = std({
    map: fenceTex,
    transparent: true,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.5,
    metalness: 0.7,
  });
  const mBanner = std({ map: atlas, roughness: 0.6, side: THREE.DoubleSide });
  const mConcrete = std({ color: 0xb9bcc2, roughness: 1, ...nz(2, 2, 0.3, roughConcrete) });
  const mDark = std({ color: 0x23262c, roughness: 0.6, metalness: 0.4 });
  const mWhite = std({ color: 0xeef0f3, roughness: 0.7 });
  const mRoof = std({ color: 0xdfe3e8, roughness: 0.5, metalness: 0.3 });
  const mCrowd = std({ map: crowd, roughness: 0.95 });

  // ---------------- tanah ----------------
  const groundTex = grass.clone();
  groundTex.needsUpdate = true;
  groundTex.repeat.set(700, 700);
  const ground = add(
    new THREE.PlaneGeometry(7000, 7000, 64, 64).rotateX(-Math.PI / 2),
    std({ map: groundTex, roughness: 1 }),
  );
  ground.position.set(500, -0.5, 0); // cukup jauh di bawah aspal agar tidak terjadi z-fighting

  // ---------------- lintasan ----------------
  add(ribbon(track, { offA: () => HW, offB: () => -HW, yA: 0, yB: 0, vScale: 0.1 }), mAsphalt);
  for (const sg of [1, -1]) {
    // garis tepi putih
    add(
      ribbon(track, { offA: () => sg * (HW - 0.25), offB: () => sg * (HW - 0.45), yA: 0.012, yB: 0.012 }),
      mLine,
    );
    const kerb = sg > 0 ? track.kerbL : track.kerbR;
    const surf = sg > 0 ? track.surfL : track.surfR;
    const wall = sg > 0 ? track.wallL : track.wallR;
    const hasKerb = (i: number) => kerb[i] > 0.04 || kerb[(i + 1) % n] > 0.04;
    // kerb merah-putih
    add(
      ribbon(track, {
        offA: () => sg * HW,
        offB: (i) => sg * (HW + kerb[i]),
        yA: 0.012,
        yB: 0.06,
        vScale: 1 / 3.2,
        include: hasKerb,
      }),
      mKerb,
    );
    // run-off: rumput atau kerikil
    add(
      ribbon(track, {
        offA: () => sg * HW,
        offB: (i) => sg * (wall[i] + 0.3),
        yA: -0.012,
        yB: -0.012,
        worldUV: 9,
        include: (i) => surf[i] === 2,
      }),
      mGrass,
    );
    add(
      ribbon(track, {
        offA: (i) => sg * (HW + kerb[i]),
        offB: (i) => sg * (wall[i] + 0.3),
        yA: -0.012,
        yB: -0.012,
        worldUV: 7,
        include: (i) => surf[i] === 3,
      }),
      mGravel,
    );
    // pagar beton
    add(ribbon(track, { offA: (i) => sg * wall[i], offB: (i) => sg * wall[i], yA: -0.6, yB: 1.15, vertical: true }), mWall, true);
    // pagar kawat (di belakang pagar beton)
    const onMain = (i: number) => track.px[i] < 1 && Math.abs(track.kappaS[i]) < 0.002;
    const outside = (i: number) => wall[i] - HW - 5.5 > 4.5;
    add(
      ribbon(track, {
        offA: (i) => sg * (wall[i] + 0.12),
        offB: (i) => sg * (wall[i] + 0.12),
        yA: 1.15,
        yB: 3.9,
        vertical: true,
        include: (i) => onMain(i) || outside(i),
      }),
      mFence,
    );
    // banner sponsor di muka pagar
    add(
      ribbon(track, {
        offA: (i) => sg * (wall[i] - 0.07),
        offB: (i) => sg * (wall[i] - 0.07),
        yA: 0.12,
        yB: 1.12,
        vertical: true,
        uScale: sg > 0 ? 1 / 24 : -1 / 24,
        include: (i) => onMain(i) || outside(i),
      }),
      mBanner,
    );
  }

  // garis start/finish + grid
  add(
    ribbon(track, { offA: () => HW, offB: () => -HW, yA: 0.014, yB: 0.014, range: [0, 1], uv01: [26, 2] }),
    std({ map: checker, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -30 }),
  );
  add(
    ribbon(track, {
      offA: () => HW,
      offB: () => -HW,
      yA: 0.014,
      yB: 0.014,
      range: [n - (GRID_DISTANCE + 40), n - 2],
      uv01: [1, 1],
    }),
    std({
      map: gridTex,
      transparent: true,
      alphaTest: 0.3,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -30,
    }),
  );

  // ---------------- utilitas penempatan ----------------
  const facing = (i: number, side: number) => {
    // rotasi Y agar +Z lokal menghadap lintasan
    const fx = -side * track.nx[i];
    const fz = -side * track.nz[i];
    return Math.atan2(fx, fz);
  };

  // gantry start
  {
    const g = new THREE.Group();
    g.position.set(track.px[0], 0, track.pz[0]);
    g.rotation.y = Math.atan2(track.tx[0], track.tz[0]);
    const span = HW + 2.4;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.6, 0.5), mDark);
      post.position.set(sx * span, 3.8, 0);
      post.castShadow = true;
      g.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.5, 1.3, 0.6), mDark);
    beam.position.set(0, 7.3, 0);
    beam.castShadow = true;
    g.add(beam);
    const signMat = std({ map: gantryTex, roughness: 0.5 });
    for (const sz of [-1, 1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(span * 2 - 0.6, 1.15), signMat);
      sign.position.set(0, 7.3, sz * 0.31);
      if (sz < 0) sign.rotation.y = Math.PI;
      g.add(sign);
    }
    const lightMat = std({ color: 0x220000, emissive: 0xff1a1a, emissiveIntensity: 0.6 });
    for (let k = -2; k <= 2; k++) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), lightMat);
      lamp.position.set(k * 0.8, 6.45, -0.2);
      g.add(lamp);
    }
    scene.add(g);
  }

  // ---------------- tribun ----------------
  const exclusions: { x: number; z: number; r: number }[] = [];
  const stand = (s: number, side: number, len: number, depth = 14, height = 11) => {
    const i = Math.floor((((s % L) + L) % L) / track.ds);
    const wall = side > 0 ? track.wallL[i] : track.wallR[i];
    const lat = side * (wall + 5 + depth / 2);
    const g = new THREE.Group();
    g.position.set(track.px[i] + track.nx[i] * lat, 0, track.pz[i] + track.nz[i] * lat);
    g.rotation.y = facing(i, side);
    const hl = len / 2;
    const hd = depth / 2;
    // kemiringan tempat duduk (kerumunan)
    const slope = new THREE.BufferGeometry();
    slope.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-hl, 1.4, hd, hl, 1.4, hd, hl, height, -hd, -hl, height, -hd], 3),
    );
    slope.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, len / 12, 0, len / 12, 1, 0, 1], 2));
    slope.setIndex([0, 1, 2, 0, 2, 3]);
    slope.computeVertexNormals();
    const slopeMesh = new THREE.Mesh(slope, mCrowd);
    slopeMesh.receiveShadow = true;
    g.add(slopeMesh);
    const part = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    part(len, 2.1, 0.3, mConcrete, 0, 0.35, hd + 0.15);
    part(len, height + 0.7, 0.3, mConcrete, 0, (height - 0.7) / 2, -hd - 0.15);
    for (const sx of [-1, 1]) {
      const sideGeo = new THREE.BufferGeometry();
      sideGeo.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([sx * hl, -0.7, hd, sx * hl, -0.7, -hd, sx * hl, height, -hd, sx * hl, 1.4, hd], 3),
      );
      sideGeo.setIndex([0, 1, 2, 0, 2, 3]);
      sideGeo.computeVertexNormals();
      const sm = new THREE.Mesh(sideGeo, mConcrete);
      sm.castShadow = true;
      g.add(sm);
    }
    const roof = part(len + 1.6, 0.35, depth * 0.95, mRoof, 0, height + 3.4, -hd * 0.1);
    roof.rotation.x = 0.07;
    const posts = Math.max(2, Math.round(len / 18));
    for (let k = 0; k < posts; k++) {
      const x = -hl + 1 + ((len - 2) * k) / (posts - 1);
      part(0.3, 3.5, 0.3, mDark, x, height + 1.75, -hd + 0.4);
    }
    scene.add(g);
    exclusions.push({ x: g.position.x, z: g.position.z, r: len / 2 + 10 });
  };
  exclusions.push({ x: 430, z: -170, r: 110 }); // danau

  stand(110, -1, 200);
  stand(L - 190, -1, 160);
  for (const c of track.corners) {
    if (c.angle >= 80) stand(c.sMid, -c.dir, Math.min(70, Math.max(36, c.radius * 0.75)));
  }

  // gedung pit (sisi dalam lintasan lurus utama)
  {
    const s = L - 150;
    const i = Math.floor(s / track.ds);
    const lat = track.wallL[i] + 16;
    const b = new THREE.Mesh(new THREE.BoxGeometry(220, 8.2, 13), [
      mWhite,
      mWhite,
      mRoof,
      mWhite,
      std({ map: buildingTex, roughness: 0.8 }),
      std({ map: buildingTex, roughness: 0.8 }),
    ]);
    b.position.set(track.px[i] + track.nx[i] * lat, 3.4, track.pz[i] + track.nz[i] * lat);
    b.rotation.y = Math.atan2(track.tx[i], track.tz[i]) + Math.PI / 2;
    b.castShadow = true;
    b.receiveShadow = true;
    scene.add(b);
    exclusions.push({ x: b.position.x, z: b.position.z, r: 125 });
  }

  // papan sponsor besar di belakang pagar
  {
    const cell = (k: number) => {
      const t = atlas.clone();
      t.needsUpdate = true;
      t.repeat.set(0.25, 1);
      t.offset.set((k % 4) * 0.25, 0);
      return t;
    };
    let k = 0;
    for (let s = 40; s < L; s += 95) {
      const i = Math.floor(s / track.ds);
      if (Math.abs(track.kappaS[i]) > 1 / 600) continue;
      const side = k % 2 === 0 ? 1 : -1;
      const wall = side > 0 ? track.wallL[i] : track.wallR[i];
      const lat = side * (wall + 2.6);
      const g = new THREE.Group();
      g.position.set(track.px[i] + track.nx[i] * lat, 0, track.pz[i] + track.nz[i] * lat);
      g.rotation.y = facing(i, side);
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(13, 3.2),
        std({ map: cell(k), roughness: 0.6, side: THREE.DoubleSide }),
      );
      board.position.y = 3.3;
      board.castShadow = true;
      g.add(board);
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.25, 5.7, 0.25), mDark);
        post.position.set(sx * 5.5, 2.15, -0.15);
        post.castShadow = true;
        g.add(post);
      }
      scene.add(g);
      exclusions.push({ x: g.position.x, z: g.position.z, r: 12 });
      k++;
    }
  }

  // papan jarak pengereman (150 / 100 / 50)
  {
    const labels = ['150', '100', '50'];
    const mats = labels.map((l) => std({ map: boardTex(l), roughness: 0.7, side: THREE.DoubleSide }));
    for (const c of track.corners) {
      if (c.angle < 55 || c.radius > 130) continue;
      const side = -c.dir;
      labels.forEach((_, k) => {
        const p = track.pointAt(c.sStart - 150 + k * 50, side * (HW + 2.8));
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.6), mats[k]);
        m.position.set(p.x, 1.5, p.z);
        m.rotation.y = Math.atan2(-track.tx[p.i], -track.tz[p.i]);
        m.castShadow = true;
        scene.add(m);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 0.1), mDark);
        post.position.set(p.x, 0.4, p.z);
        scene.add(post);
      });
    }
  }

  // ---------------- pepohonan (instanced) ----------------
  {
    const conifers = 330;
    const broad = 190;
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.4, 3, 6);
    trunkGeo.translate(0, 1.5, 0);
    const coneGeo = new THREE.ConeGeometry(2.6, 8.5, 7);
    coneGeo.translate(0, 6.6, 0);
    const blobGeo = new THREE.IcosahedronGeometry(3.4, 1);
    blobGeo.translate(0, 6.2, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, std({ color: 0x4a3524, roughness: 1 }), conifers + broad);
    const cones = new THREE.InstancedMesh(coneGeo, std({ color: 0x1f4a2a, roughness: 1, flatShading: true }), conifers);
    const blobs = new THREE.InstancedMesh(blobGeo, std({ color: 0x356b2c, roughness: 1, flatShading: true }), broad);
    trunks.castShadow = cones.castShadow = blobs.castShadow = true;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const b = track.bounds;
    const col = new THREE.Color();
    let placed = 0;
    let guard = 0;
    while (placed < conifers + broad && guard++ < 20000) {
      const x = b.minX - 260 + rand() * (b.maxX - b.minX + 520);
      const z = b.minZ - 260 + rand() * (b.maxZ - b.minZ + 520);
      let ok = true;
      for (let i = 0; i < n && ok; i += 5) {
        const dx = x - track.px[i];
        const dz = z - track.pz[i];
        if (dx * dx + dz * dz < 44 * 44) ok = false;
      }
      for (const e of exclusions) {
        if (ok && (x - e.x) ** 2 + (z - e.z) ** 2 < e.r * e.r) ok = false;
      }
      if (!ok) continue;
      const isCone = placed < conifers;
      const s = 0.8 + rand() * 0.9;
      p.set(x, -0.5, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
      sc.set(s, s * (0.9 + rand() * 0.4), s);
      m4.compose(p, q, sc);
      trunks.setMatrixAt(placed, m4);
      if (isCone) {
        cones.setMatrixAt(placed, m4);
        cones.setColorAt(placed, col.setHSL(0.36 + rand() * 0.05, 0.4, 0.16 + rand() * 0.08));
      } else {
        blobs.setMatrixAt(placed - conifers, m4);
        blobs.setColorAt(placed - conifers, col.setHSL(0.27 + rand() * 0.07, 0.45, 0.22 + rand() * 0.1));
      }
      placed++;
    }
    trunks.count = placed;
    cones.count = Math.min(placed, conifers);
    blobs.count = Math.max(0, placed - conifers);
    scene.add(trunks, cones, blobs);
  }

  // danau di infield
  {
    const lake = add(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), std({ color: 0x2f6f95, roughness: 0.12, metalness: 0.4 }));
    lake.scale.set(130, 1, 85);
    lake.position.set(430, -0.44, -170);
  }

  // pegunungan di kejauhan
  {
    const mat = std({ color: 0x56705f, roughness: 1, flatShading: true });
    const cx = (track.bounds.minX + track.bounds.maxX) / 2;
    const cz = (track.bounds.minZ + track.bounds.maxZ) / 2;
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2 + rand() * 0.2;
      const r = 2000 + rand() * 700;
      const h = 140 + rand() * 240;
      const m = add(new THREE.ConeGeometry(380 + rand() * 380, h, 7), mat, false, false);
      m.position.set(cx + Math.cos(a) * r, h / 2 - 5, cz + Math.sin(a) * r);
      m.rotation.y = rand() * 6;
    }
  }

  // ---- planar reflection: tambalan aspal basah di lintasan start ----
  // Reflector merender scene dari kamera virtual di bawah bidang panel;
  // hasilnya diproyeksikan kembali dengan fresnel (memantul kuat saat peka)
  // dan distorsi kecil dari noise normal agar terlihat seperti genangan air.
  {
    const wetShader = {
      name: 'WetPatchShader',
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        uNoise: { value: null },
        uStrength: { value: 0.9 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vProj;
        varying vec3 vWorldPos;
        varying vec2 vMapUv;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vMapUv = uv;
          vec4 wp = modelMatrix * vec4( position, 1.0 );
          vWorldPos = wp.xyz;
          vProj = textureMatrix * vec4( position, 1.0 );
          gl_Position = projectionMatrix * viewMatrix * wp;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform sampler2D tDiffuse;
        uniform sampler2D uNoise;
        uniform float uStrength;
        varying vec4 vProj;
        varying vec3 vWorldPos;
        varying vec2 vMapUv;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          vec3 viewDir = normalize( cameraPosition - vWorldPos );
          float fresnel = 0.10 + 0.90 * pow( 1.0 - max( viewDir.y, 0.0 ), 3.0 );
          vec3 nz = texture2D( uNoise, vWorldPos.xz * 0.055 ).rgb * 2.0 - 1.0;
          vec4 proj = vProj;
          proj.xy += nz.xy * 0.05 * proj.w;
          vec3 refl = texture2DProj( tDiffuse, proj ).rgb * 0.9;
          float edge = smoothstep( 0.0, 0.16, vMapUv.x ) * smoothstep( 1.0, 0.84, vMapUv.x )
                     * smoothstep( 0.0, 0.09, vMapUv.y ) * smoothstep( 1.0, 0.91, vMapUv.y );
          float alpha = clamp( fresnel * uStrength, 0.0, 1.0 ) * edge;
          gl_FragColor = vec4( refl, alpha );
        }`,
    };
    const pf = track.pointAt(track.gridS + 20, 0);
    const wetGeo = new THREE.PlaneGeometry(HW * 2 * 0.94, 22);
    wetGeo.rotateX(-Math.PI / 2);
    const wet = new Reflector(wetGeo, {
      clipBias: 0.003,
      textureWidth: 1024,
      textureHeight: 1024,
      color: 0x889999,
      shader: wetShader,
      multisample: 4,
    });
    wet.position.set(pf.x, 0.035, pf.z);
    wet.rotation.y = pf.yaw;
    wet.renderOrder = 2;
    const wetMat = wet.material as THREE.ShaderMaterial;
    wetMat.transparent = true;
    wetMat.depthWrite = false;
    wetMat.uniforms.uNoise.value = makeProceduralNoiseMaps().normal;
    scene.add(wet);
  }
}
