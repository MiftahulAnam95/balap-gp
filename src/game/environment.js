import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_WIDTH } from './track.js';
import * as TX from './textures.js';

const { rand } = TX;

export const SUN_DIR = new THREE.Vector3(-0.52, 0.5, 0.62).normalize();
export const HORIZON = new THREE.Color(0xbfd3e2);

/** Kumpulkan banyak geometri kecil jadi satu mesh per material (hemat draw call). */
class Batch {
  constructor() {
    this.map = new Map();
  }
  add(material, geometry, matrix) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!this.map.has(material)) this.map.set(material, []);
    this.map.get(material).push(g);
  }
  build(parent, { cast = true, receive = true } = {}) {
    for (const [material, list] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      mesh.castShadow = cast && !material.transparent;
      mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      list.forEach((g) => g.dispose());
    }
  }
}

const M4 = new THREE.Matrix4();
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Pita sepanjang lintasan antara offset lateral a(i) dan b(i). */
function ribbon(track, a, b, { ya = 0, yb = 0, cols = 1, uvAcross = 1, uvAlong = 4, color, worldUv = 0 } = {}) {
  const { N, px, pz, tx, tz, length } = track;
  const pos = [];
  const uv = [];
  const col = [];
  const index = [];
  const rep = Math.max(1, Math.round(length / uvAlong));
  for (let i = 0; i <= N; i++) {
    const k = i % N;
    const da = a(k);
    const db = b(k);
    for (let c = 0; c <= cols; c++) {
      const f = c / cols;
      const d = da + (db - da) * f;
      const x = px[k] - tz[k] * d;
      const z = pz[k] + tx[k] * d;
      pos.push(x, ya + (yb - ya) * f, z);
      if (worldUv) uv.push(x / worldUv, z / worldUv);
      else uv.push(f * uvAcross, (i / N) * rep);
      if (color) col.push(...color(k, d));
    }
    if (i < N) {
      const n = (i + 1) % N;
      if (Math.abs(db - da) < 0.04 && Math.abs(b(n) - a(n)) < 0.04) continue;
      const w = cols + 1;
      for (let c = 0; c < cols; c++) {
        const p = i * w + c;
        // d naik ke kanan; normal menghadap ke atas
        if (db >= da) index.push(p, p + 1, p + w, p + 1, p + w + 1, p + w);
        else index.push(p, p + w, p + 1, p + 1, p + w, p + w + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function makeSky(renderer, scene) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sun: { value: SUN_DIR }, horizon: { value: HORIZON } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `
      varying vec3 vD; uniform vec3 sun; uniform vec3 horizon;
      float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<6;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
      void main(){
        vec3 d = normalize(vD);
        float y = max(d.y, 0.);
        vec3 zen = vec3(.055,.19,.50);
        vec3 c = mix(horizon, zen, 1.-exp(-y*3.6));
        float sd = max(dot(d,sun),0.);
        c += vec3(1.,.72,.42)*pow(sd,10.)*.28;
        vec2 p = d.xz/(y+.13);
        float cl = fbm(p*.75+vec2(3.1,8.4));
        float w = fbm(p*vec2(.5,2.1)+4.);
        float m = smoothstep(.50,.78,cl)*.9 + smoothstep(.52,.8,w)*.28;
        m *= smoothstep(.015,.16,d.y);
        float lit = .82 + .35*pow(sd,3.) - .24*smoothstep(.6,.9,cl);
        c = mix(c, vec3(1.02,1.,.98)*lit, clamp(m,0.,.95));
        c += vec3(1.,.86,.62)*(pow(sd,900.)*14. + pow(sd,90.)*.35);
        if(d.y<0.) c = mix(horizon, vec3(.20,.25,.14), smoothstep(0.,-.06,d.y));
        gl_FragColor = vec4(c,1.);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), mat);
  const tmp = new THREE.Scene();
  tmp.add(sky);
  // Langit dipanggang sekali ke cubemap: gratis saat bermain & jadi sumber pantulan motor.
  const rt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(0.1, 50, rt).update(renderer, tmp);
  scene.background = rt.texture;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(tmp, 0, 0.1, 50);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.62;
  pm.dispose();
  sky.geometry.dispose();
  mat.dispose();
  return [rt, env];
}

function treeGeometry(detail = 1) {
  const parts = [];
  const paint = (g, fn) => {
    const p = g.attributes.position;
    const c = [];
    for (let i = 0; i < p.count; i++) c.push(...fn(p.getY(i)));
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    g.deleteAttribute('uv');
    return g;
  };
  parts.push(paint(new THREE.CylinderGeometry(0.16, 0.28, 3, 5).toNonIndexed().translate(0, 1.5, 0), () => [0.2, 0.14, 0.09]));
  const blobs = [
    [0, 4.6, 0, 2.2],
    [1.3, 3.7, 0.5, 1.6],
    [-1.2, 3.9, -0.6, 1.7],
    [0.1, 3.5, -1.3, 1.5],
    [-0.3, 3.4, 1.3, 1.5],
    [0.3, 6.1, 0.1, 1.5],
  ];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, detail);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const n = 1 + 0.2 * Math.sin(vx * 5.1 + vy * 3.7 + x) * Math.cos(vz * 4.3 + y);
      p.setXYZ(i, vx * n + x, vy * n * 0.86 + y, vz * n + z);
    }
    g.computeVertexNormals();
    parts.push(
      paint(g, (yy) => {
        const t = THREE.MathUtils.clamp((yy - 2.3) / 5, 0, 1);
        const j = 0.86 + rand() * 0.28;
        return [(0.05 + 0.1 * t) * j, (0.1 + 0.17 * t) * j, (0.03 + 0.03 * t) * j];
      }),
    );
  }
  return mergeGeometries(parts);
}

export function buildEnvironment(track, renderer, scene) {
  const root = new THREE.Group();
  scene.add(root);
  const { N, ds, length, sides } = track;
  const disposables = makeSky(renderer, scene);
  TX.setSeed(1337);

  scene.fog = new THREE.FogExp2(HORIZON, 0.00052);

  const lit = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });
  const mesh = (g, m, receive = true) => {
    const o = new THREE.Mesh(g, m);
    o.receiveShadow = receive;
    o.matrixAutoUpdate = false;
    root.add(o);
    return o;
  };

  // ---------------------------------------------------------------- Tanah & rumput
  const grass = TX.grassTexture();
  {
    const size = 3600;
    const seg = 120;
    const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2).translate(60, -0.03, 380);
    const p = g.attributes.position;
    const uv = [];
    const col = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      uv.push(x / 7, z / 7);
      const n = 0.5 + 0.25 * Math.sin(x * 0.013 + Math.sin(z * 0.021) * 2) + 0.25 * Math.sin(z * 0.017 - x * 0.007);
      const k = 0.78 + n * 0.3 + (rand() - 0.5) * 0.12;
      col.push(k * (0.94 + n * 0.14), k, k * 0.86);
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    mesh(g, lit({ map: grass, vertexColors: true, roughness: 1 }));
  }

  // ---------------------------------------------------------------- Aspal
  const asphalt = TX.asphaltTexture();
  const bump = TX.asphaltBump();
  bump.repeat.set(2, 2);
  const roadMat = lit({ map: asphalt, bumpMap: bump, bumpScale: 0.6, vertexColors: true, roughness: 0.84, color: 0xd2d0cc });
  // Garis balap lebih gelap karena karet ban, terutama di zona rem dan tikungan.
  const road = ribbon(track, () => -HALF_WIDTH, () => HALF_WIDTH, {
    cols: 14,
    uvAcross: 4,
    uvAlong: 3.5,
    color: (i, d) => {
      const slow = 1 - THREE.MathUtils.clamp((track.lineSpeed[i] - 22) / 60, 0, 1);
      const g = Math.exp(-(((d - track.line[i]) / 1.7) ** 2));
      const patch = 0.03 * Math.sin(i * 0.021) + 0.02 * Math.sin(i * 0.0057 + 2);
      const k = 1 + patch - g * (0.13 + 0.2 * slow);
      return [k, k, k * (1 + g * 0.015)];
    },
  });
  mesh(road, roadMat);

  const paint = lit({ color: 0xe9e8e2, roughness: 0.62 });
  mesh(ribbon(track, () => -HALF_WIDTH + 0.12, () => -HALF_WIDTH + 0.3, { ya: 0.012, yb: 0.012 }), paint);
  mesh(ribbon(track, () => HALF_WIDTH - 0.3, () => HALF_WIDTH - 0.12, { ya: 0.012, yb: 0.012 }), paint);

  const kerbMat = lit({ map: TX.kerbTexture(), roughness: 0.6 });
  const runMat = lit({ map: asphalt, color: 0xffffff, roughness: 0.92 });
  const gravelMat = lit({ map: TX.gravelTexture(), roughness: 1 });
  for (const sd of sides) {
    const D = sd.dir;
    const e1 = (i) => D * (HALF_WIDTH + sd.kerb[i]);
    const e2 = (i) => D * (HALF_WIDTH + sd.kerb[i] + sd.runoff[i]);
    const e3 = (i) => D * (HALF_WIDTH + sd.kerb[i] + sd.runoff[i] + sd.gravel[i]);
    mesh(ribbon(track, () => D * (HALF_WIDTH - 0.02), e1, { ya: 0.008, yb: 0.055, uvAlong: 3.2 }), kerbMat);
    mesh(ribbon(track, e1, e2, { ya: 0.004, yb: 0.0, worldUv: 4 }), runMat);
    mesh(ribbon(track, e2, e3, { ya: -0.004, yb: -0.006, worldUv: 3 }), gravelMat);
  }

  // ---------------------------------------------------------------- Pagar pembatas + papan sponsor
  const batch = new Batch();
  const far = new Batch();
  const concrete = lit({ map: TX.concreteTexture(), roughness: 0.95 });
  const boards = lit({ map: TX.boardAtlas(), roughness: 0.55 });
  const steel = lit({ color: 0x8f979f, roughness: 0.45, metalness: 0.6 });
  const dark = lit({ color: 0x20242b, roughness: 0.7 });
  const WALL_H = 1.1;
  const pt = (i, d, y) => {
    const k = ((i % N) + N) % N;
    return [track.px[k] - track.tz[k] * d, y, track.pz[k] + track.tx[k] * d];
  };
  {
    const pos = [];
    const uv = [];
    const PER = 4;
    const count = Math.floor(N / PER);
    for (const sd of sides) {
      for (let b = 0; b < count; b++) {
        const i0 = Math.round((b * N) / count);
        const i1 = Math.round(((b + 1) * N) / count);
        const mid = (i0 + 2) % N;
        const s = mid * ds;
        const main = s > length - 480 || s < 440;
        let row;
        if (sd.runoff[mid] > 5) row = b % 6 === 0 ? 5 : 7;
        else if (main && sd.dir > 0) row = (Math.floor(b / 3) * 2 + 1) % 7;
        else if (main || Math.floor(b / 12) % 3 !== 1) row = Math.floor(b / 2) % 7;
        else row = 8;
        const v1 = 1 - row / TX.BOARD_ROWS - 0.002;
        const v0 = 1 - (row + 1) / TX.BOARD_ROWS + 0.002;
        for (let i = i0; i < i1; i++) {
          let ua = (i - i0) / (i1 - i0);
          let ub = (i + 1 - i0) / (i1 - i0);
          // sisi kanan dicermin supaya tulisan terbaca dari lintasan
          if (sd.dir > 0) {
            ua = 1 - ua;
            ub = 1 - ub;
          }
          const da = sd.dir * sd.wall[i % N];
          const db = sd.dir * sd.wall[(i + 1) % N];
          const A = pt(i, da, 0);
          const B = pt(i + 1, db, 0);
          const C = pt(i + 1, db, WALL_H);
          const E = pt(i, da, WALL_H);
          const quad = sd.dir < 0 ? [A, B, C, A, C, E] : [A, C, B, A, E, C];
          const uvs = sd.dir < 0
            ? [[ua, v0], [ub, v0], [ub, v1], [ua, v0], [ub, v1], [ua, v1]]
            : [[ua, v0], [ub, v1], [ub, v0], [ua, v0], [ua, v1], [ub, v1]];
          quad.forEach((q) => pos.push(...q));
          uvs.forEach((q) => uv.push(...q));
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    mesh(g, boards);
    for (const sd of sides) {
      const D = sd.dir;
      const w = (i) => D * sd.wall[i];
      const o = (i) => D * (sd.wall[i] + 0.4);
      const top = mesh(ribbon(track, w, o, { ya: WALL_H, yb: WALL_H, uvAlong: 3 }), concrete);
      top.castShadow = true;
      const back = mesh(ribbon(track, o, (i) => D * (sd.wall[i] + 0.55), { ya: WALL_H, yb: -0.05, uvAlong: 3 }), concrete);
      back.castShadow = true;
    }
  }

  // Pagar kawat tinggi di belakang tembok pada trek lurus dan depan tribun.
  const fenceZones = [
    [0, length - 470, length + 430],
    [0, 470, 640],
    [0, 1610, 1760],
    [1, 1560, 1760],
    [0, 2900, 3080],
    [0, 3560, 3720],
  ];
  {
    const pos = [];
    const uv = [];
    const posts = [];
    for (const [side, s0, s1] of fenceZones) {
      const sd = sides[side];
      for (let i = Math.floor(s0 / ds); i < s1 / ds; i++) {
        const k = i % N;
        const n = (i + 1) % N;
        const a = sd.dir * (sd.wall[k] + 0.2);
        const b = sd.dir * (sd.wall[n] + 0.2);
        const A = pt(i, a, WALL_H);
        const B = pt(i + 1, b, WALL_H);
        const C = pt(i + 1, b, 3.7);
        const E = pt(i, a, 3.7);
        [A, B, C, A, C, E].forEach((q) => pos.push(...q));
        const u0 = i * 2;
        [[0, 0], [2, 0], [2, 2.6], [0, 0], [2, 2.6], [0, 2.6]].forEach(([u, v]) => uv.push(u0 + u, v));
        if (i % 3 === 0) posts.push(A);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    mesh(g, new THREE.MeshBasicMaterial({ map: TX.fenceTexture(), transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }), false);
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 2.9, 0.08), steel, posts.length);
    posts.forEach((p, i) => im.setMatrixAt(i, M4.makeTranslation(p[0], WALL_H + 1.45, p[2])));
    im.computeBoundingSphere();
    im.castShadow = true;
    root.add(im);
  }

  // ---------------------------------------------------------------- Tribun
  const crowd = new THREE.MeshStandardMaterial({ map: TX.crowdTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 });
  const seat = lit({ color: 0x2c4f8c, roughness: 0.8 });
  const roofTop = lit({ color: 0xdfe2e4, roughness: 0.6 });
  const roofUnder = lit({ color: 0x27406f, roughness: 0.8 });
  const zones = []; // area terlarang untuk pohon: [x, z, radius]
  const frameAt = (s, d) => {
    // sumbu lokal: +x searah laju, +z menjauhi lintasan
    const p = track.pose(s, d);
    const sg = Math.sign(d);
    const m = new THREE.Matrix4();
    const ax = new THREE.Vector3(p.tx, 0, p.tz);
    const az = new THREE.Vector3(-p.tz * sg, 0, p.tx * sg);
    if (sg < 0) ax.negate(); // jaga basis tetap tangan kanan
    m.makeBasis(ax, new THREE.Vector3(0, 1, 0), az);
    m.setPosition(p.x, 0, p.z);
    return m;
  };
  const faceTrack = (w, h) => new THREE.PlaneGeometry(w, h).rotateY(Math.PI);

  function grandstand(s, side, len, rows, banner, gap = 5) {
    const i = Math.floor((((s % length) + length) % length) / ds);
    const d = (side ? 1 : -1) * (sides[side].wall[i] + gap);
    const m = frameAt(s, d);
    const RH = 0.48;
    const RD = 0.86;
    const Y0 = 1.9;
    const depth = rows * RD;
    const top = Y0 + rows * RH;
    for (let r = 0; r < rows; r++) {
      const y = Y0 + r * RH;
      const z = r * RD;
      batch.add(r % 2 ? seat : concrete, new THREE.PlaneGeometry(len, RH).rotateY(Math.PI).translate(0, y + RH / 2, z), m);
      batch.add(concrete, new THREE.PlaneGeometry(len, RD).rotateX(-Math.PI / 2).translate(0, y + RH, z + RD / 2), m);
      const cg = faceTrack(len, 1.3).translate(0, y + RH + 0.6, z + 0.5);
      const uv = cg.attributes.uv;
      const u0 = rand();
      const v0 = rand() < 0.5 ? 0 : 0.5;
      for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getX(q) * (len / 27) + u0, uv.getY(q) * 0.5 + v0);
      batch.add(crowd, cg, m);
    }
    batch.add(concrete, box(len, Y0, 0.4, 0, Y0 / 2, 0.1), m);
    batch.add(concrete, box(len, top + 1.6, 0.4, 0, (top + 1.6) / 2, depth + 0.3), m);
    for (const e of [-1, 1]) {
      // dinding samping bertingkat
      for (let r = 0; r < rows; r += 2) {
        const y = Y0 + (r + 1.6) * RH;
        batch.add(concrete, box(0.3, y, RD * 2, (e * len) / 2, y / 2, (r + 1) * RD), m);
      }
    }
    if (banner) {
      const g = faceTrack(len * 0.96, 1.25).translate(0, 1.05, -0.14);
      const uv = g.attributes.uv;
      for (let q = 0; q < uv.count; q++) uv.setX(q, uv.getX(q) * Math.max(1, Math.round(len / 14)));
      batch.add(banner, g, m);
    }
    // atap kantilever
    const rh = top + 4.6;
    const tilt = new THREE.Matrix4().makeRotationX(0.1).setPosition(0, rh, depth * 0.46);
    batch.add(roofTop, new THREE.BoxGeometry(len + 2, 0.18, depth + 4), m.clone().multiply(tilt));
    batch.add(roofUnder, new THREE.BoxGeometry(len + 1.6, 0.1, depth + 3.6).translate(0, -0.15, 0), m.clone().multiply(tilt));
    const nP = Math.max(3, Math.round(len / 9));
    for (let q = 0; q <= nP; q++) {
      const x = -len / 2 + (q * len) / nP;
      batch.add(steel, box(0.28, rh - 0.2, 0.28, x, (rh - 0.2) / 2, depth + 0.8), m);
      batch.add(steel, new THREE.BoxGeometry(0.16, 0.34, depth + 3.4).translate(0, -0.34, 0), m.clone().multiply(tilt).multiply(new THREE.Matrix4().makeTranslation(x, 0, 0)));
    }
    const c = new THREE.Vector3(0, 0, depth / 2).applyMatrix4(m);
    zones.push([c.x, c.z, len / 2 + 10]);
  }
  const rep = (t) => {
    t.wrapS = THREE.RepeatWrapping;
    return t;
  };
  const banA = lit({ map: rep(TX.bannerTexture('TANJUNG ANGIN', '#14161c', '#f4f2ec')), roughness: 0.6 });
  const banB = lit({ map: rep(TX.bannerTexture('RAJAWALI TYRES', '#143fae', '#ffd60a')), roughness: 0.6 });
  const banC = lit({ map: rep(TX.bannerTexture('VOLTARA', '#ff3d14', '#ffffff')), roughness: 0.6 });
  grandstand(length - 150, 0, 84, 15, banA);
  grandstand(length - 56, 0, 84, 15, banB);
  grandstand(38, 0, 84, 15, banC);
  grandstand(132, 0, 84, 15, banA);
  grandstand(280, 0, 60, 11, banB);
  grandstand(420, 0, 52, 11, banC, 9);
  grandstand(545, 0, 44, 12, banB, 7);
  grandstand(1500, 1, 64, 11, banA);
  grandstand(1666, 1, 40, 13, banC, 7);
  grandstand(2960, 0, 56, 11, banB, 8);
  grandstand(3300, 0, 44, 10, banA, 8);
  grandstand(3632, 0, 52, 12, banC, 8);

  // ---------------------------------------------------------------- Gedung pit
  {
    const pit = lit({ map: TX.pitTexture(), roughness: 0.5 });
    const L = 264;
    const m = frameAt(40, sides[1].wall[0] + 13);
    const g = faceTrack(L, 8.4).translate(0, 4.2, 0);
    const uv = g.attributes.uv;
    for (let q = 0; q < uv.count; q++) uv.setX(q, uv.getX(q) * 11);
    batch.add(pit, g, m);
    batch.add(concrete, box(L, 8.4, 11.8, 0, 4.2, 6), m);
    batch.add(roofTop, box(L + 4, 0.4, 16, 0, 8.7, 5), m);
    batch.add(dark, box(L + 4, 0.7, 0.2, 0, 8.7, -3.05), m);
    batch.add(roofTop, box(26, 5, 10, -40, 11.2, 6), m);
    batch.add(dark, box(26.2, 2.6, 0.2, -40, 11.6, 0.95), m);
    batch.add(roofTop, box(30, 0.4, 13, -40, 13.8, 5), m);
    batch.add(lit({ map: asphalt, color: 0xa4a7ab }), new THREE.PlaneGeometry(L + 90, 12.4).rotateX(-Math.PI / 2).translate(0, 0.0, -6.4), m);
    for (let q = -3; q <= 3; q++) zones.push([track.pose(40 + q * 40, 30).x, track.pose(40 + q * 40, 30).z, 34]);
  }

  // ---------------------------------------------------------------- Garis start/finish, grid, gantry
  {
    const line = new THREE.PlaneGeometry(HALF_WIDTH * 2 - 0.6, 1.1).rotateX(-Math.PI / 2);
    const m = (s, d, y = 0.016) => {
      const p = track.pose(s, d);
      return new THREE.Matrix4()
        .makeBasis(new THREE.Vector3(-p.tz, 0, p.tx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-p.tx, 0, -p.tz))
        .setPosition(p.x, y, p.z);
    };
    const l = mesh(line, lit({ map: TX.checkerTexture(), roughness: 0.6 }));
    l.matrix.copy(m(0, 0));
    for (let r = 0; r < 7; r++)
      for (let q = 0; q < 3; q++) {
        const s = -9 - r * 11 - q * 3;
        const d = -4 + q * 4;
        far.add(paint, new THREE.PlaneGeometry(1.5, 0.14).rotateX(-Math.PI / 2), m(s, d));
        for (const e of [-1, 1]) far.add(paint, new THREE.PlaneGeometry(0.12, 1.4).rotateX(-Math.PI / 2).translate(e * 0.72, 0, 0.7), m(s, d));
      }
  }
  const lampRed = new THREE.MeshStandardMaterial({ color: 0x14060a, emissive: 0x20e070, emissiveIntensity: 1.6 });
  function gantry(s, banner, lights) {
    const i = Math.floor((((s % length) + length) % length) / ds);
    const wl = sides[0].wall[i] + 1;
    const wr = sides[1].wall[i] + 1;
    const p = track.pose(s, 0);
    // menghadap pembalap yang datang
    const m = new THREE.Matrix4()
      .makeBasis(new THREE.Vector3(-p.tz, 0, p.tx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-p.tx, 0, -p.tz))
      .setPosition(p.x, 0, p.z);
    batch.add(dark, box(0.7, 9.4, 0.7, -wl, 4.7, 0), m);
    batch.add(dark, box(0.7, 9.4, 0.7, wr, 4.7, 0), m);
    const w = wl + wr;
    const cx = (wr - wl) / 2;
    batch.add(dark, box(w, 2.3, 0.7, cx, 7.9, 0), m);
    batch.add(banner, new THREE.PlaneGeometry(w * 0.9, 1.9).translate(cx, 7.9, 0.37), m);
    batch.add(banner, new THREE.PlaneGeometry(w * 0.9, 1.9).rotateY(Math.PI).translate(cx, 7.9, -0.37), m);
    if (lights) {
      batch.add(dark, box(5.4, 1.1, 0.5, 0, 6.2, 0.2), m);
      for (let q = 0; q < 5; q++) batch.add(lampRed, new THREE.CylinderGeometry(0.3, 0.3, 0.1, 14).rotateX(Math.PI / 2).translate(-2 + q, 6.2, 0.48), m);
    }
  }
  gantry(4, lit({ map: TX.bannerTexture('TANJUNG ANGIN', '#14161c', '#f4f2ec', 1024, 80), roughness: 0.6 }), true);
  gantry(1330, lit({ map: TX.bannerTexture('RAJAWALI TYRES', '#143fae', '#ffd60a', 1024, 80), roughness: 0.6 }), false);
  gantry(2520, lit({ map: TX.bannerTexture('VOLTARA ENERGY', '#ff3d14', '#ffffff', 1024, 80), roughness: 0.6 }), false);

  // Menara waktu di pintu masuk T1
  {
    const m = frameAt(330, sides[1].wall[Math.floor(330 / ds)] + 4);
    batch.add(dark, box(2.6, 17, 2.6, 0, 8.5, 0), m);
    batch.add(roofUnder, box(7.4, 3.6, 2.8, 0, 17.4, 0), m);
  }

  // ---------------------------------------------------------------- Papan jarak pengereman
  for (const c of track.corners) {
    let peak = 0;
    for (let q = 20; q < 130; q++) peak = Math.max(peak, track.lineSpeed[(c.start - q + N) % N]);
    if (peak - track.lineSpeed[c.apex] < 17) continue;
    const big = peak - track.lineSpeed[c.apex] > 30;
    for (const dist of big ? [200, 150, 100, 50] : [100, 50]) {
      const s = c.start * ds - dist + 8;
      const side = c.dir > 0 ? -1 : 1; // sisi luar
      const p = track.pose(s, side * (HALF_WIDTH + 2.6));
      const m = new THREE.Matrix4()
        .makeBasis(new THREE.Vector3(-p.tz, 0, p.tx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-p.tx, 0, -p.tz))
        .setPosition(p.x, 0, p.z);
      markerMats[dist] ||= lit({ map: TX.markerTexture(String(dist)), roughness: 0.6 });
      batch.add(markerMats[dist], new THREE.PlaneGeometry(1.25, 1.25).translate(0, 1.55, 0.04), m);
      batch.add(dark, box(1.3, 1.3, 0.05, 0, 1.55, 0), m);
      batch.add(steel, box(0.08, 1, 0.08, 0, 0.5, 0), m);
    }
  }
  for (const k of Object.keys(markerMats)) delete markerMats[k];

  // ---------------------------------------------------------------- Tiang lampu
  for (let s = 60; s < length; s += 170) {
    const i = Math.floor(s / ds);
    const side = Math.floor(s / 170) % 2;
    const m = frameAt(s, (side ? 1 : -1) * (sides[side].wall[i] + 2.6));
    batch.add(steel, new THREE.CylinderGeometry(0.12, 0.26, 24, 6).translate(0, 12, 0), m);
    batch.add(dark, box(3.4, 0.7, 0.4, 0, 24, 0), m);
  }

  batch.build(root);
  far.build(root, { cast: false });

  // ---------------------------------------------------------------- Pohon (instanced)
  {
    const spots = [];
    const free = (x, z, clear) => {
      for (let j = 0; j < N; j += 6) {
        const dx = x - track.px[j];
        const dz = z - track.pz[j];
        if (dx * dx + dz * dz < clear * clear) return false;
      }
      return !zones.some(([zx, zz, r]) => (x - zx) ** 2 + (z - zz) ** 2 < r * r);
    };
    for (let q = 0; q < 6000 && spots.length < 620; q++) {
      const cx = -760 + rand() * 1640;
      const cz = -190 + rand() * 1140;
      if (!free(cx, cz, 48)) continue;
      const n = 2 + Math.floor(rand() * 6);
      for (let e = 0; e < n; e++) {
        const x = cx + (rand() - 0.5) * 34;
        const z = cz + (rand() - 0.5) * 34;
        if (free(x, z, 42)) spots.push([x, z]);
      }
    }
    // sabuk hutan di sekeliling sirkuit
    for (let q = 0; q < 520; q++) {
      const a = (q / 520) * Math.PI * 2;
      const r = 1 + rand() * 0.16;
      spots.push([60 + Math.cos(a) * 960 * r, 380 + Math.sin(a) * 700 * r, true]);
    }
    const tree = treeGeometry();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.6 });
    // dibagi per sel supaya frustum culling tetap efektif
    const treeFar = treeGeometry(0);
    const cells = new Map();
    for (const p of spots) {
      const key = `${Math.floor(p[0] / 420)}:${Math.floor(p[1] / 420)}${p[2] ? ':far' : ''}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(p);
    }
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    for (const list of cells.values()) {
      const im = new THREE.InstancedMesh(list[0][2] ? treeFar : tree, mat, list.length);
      list.forEach(([x, z], i) => {
        const s = 1.1 + rand() * 1.1;
        q.setFromAxisAngle(up, rand() * 7);
        M4.compose(new THREE.Vector3(x, -0.1, z), q, new THREE.Vector3(s, s * (0.9 + rand() * 0.4), s));
        im.setMatrixAt(i, M4);
        const k = 0.8 + rand() * 0.5;
        im.setColorAt(i, c.setRGB(k * (0.9 + rand() * 0.3), k, k * 0.9));
      });
      im.computeBoundingSphere();
      im.castShadow = !list[0][2];
      root.add(im);
    }
  }

  // ---------------------------------------------------------------- Bukit di cakrawala
  for (const [radius, height, color, sd] of [
    [1500, 90, 0x5d7a5c, 1.3],
    [1950, 190, 0x7391a3, 4.1],
  ]) {
    const pos = [];
    const idx = [];
    const n = 160;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const h =
        height * (0.38 + 0.26 * Math.sin(a * 5 + sd) + 0.17 * Math.sin(a * 11 + sd * 2) + 0.1 * Math.sin(a * 23 + sd * 3) + 0.05 * Math.sin(a * 47));
      const x = 60 + Math.cos(a) * radius;
      const z = 380 + Math.sin(a) * radius;
      pos.push(x, -8, z, 60 + Math.cos(a) * (radius + 120), Math.max(6, h), 380 + Math.sin(a) * (radius + 120));
      if (i < n) {
        const p = i * 2;
        idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    mesh(g, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }), false);
  }

  return {
    root,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

const markerMats = {};
