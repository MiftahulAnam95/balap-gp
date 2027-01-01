import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_WIDTH, GRID_BOXES, SAMUDRA_BATIK_GAP, SAMUDRA_PAINT_WIDTH, gridBox } from './track.js';
import * as TX from './textures.js';
import { createTreeGeometry, createTreeTexture, TREE_VARIANTS } from './trees.js';
import { RACE_CONDITIONS, normalizeCondition } from './raceConditions.js';
import { createWetReflection, REFLECTION_LAYER } from './wetReflection.js';
import { puddleGeometry } from './wetPuddles.js';
import { opaqueBoxWalls, splitTrackRibbon, StaticOcclusionCuller, SHADOW_TREE_LAYER, configureTreeShadowCulling } from './occlusionCulling.js';

const { rand } = TX;

export const SUN_DIR = new THREE.Vector3(...RACE_CONDITIONS.day.sunDirection).normalize();
export const HORIZON = new THREE.Color(RACE_CONDITIONS.day.horizon);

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
function ribbon(track, a, b, { ya = 0, yb = 0, cols = 1, uvAcross = 1, uvAlong = 4, color, worldUv = 0, skip = null, vertical = false, reverseUv = false } = {}) {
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
      else if (vertical) {
        // Banner dinding: U mengikuti panjang lintasan, V mengikuti tinggi.
        // Pemetaan horizontal akan mengambil satu kolom piksel banner saja dan
        // membuat seluruh pitwall terlihat seperti bidang warna polos.
        uv.push((reverseUv ? -1 : 1) * (i / N) * rep, (ya > yb ? 1 - f : f) * uvAcross);
      } else uv.push(f * uvAcross, (i / N) * rep);
      if (color) col.push(...color(k, d));
    }
    if (i < N) {
      const n = (i + 1) % N;
      if (skip && (skip(k) || skip(n))) continue;
      // Pita horizontal dengan lebar nol (mis. kerb yang menyusut) dihilangkan.
      // Panel vertikal boleh a === b: beda ketinggiannya tetap membentuk bidang.
      if (!vertical && Math.abs(db - da) < 0.04 && Math.abs(b(n) - a(n)) < 0.04) continue;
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

/** Jarak motif dari garis tepi, di luar cat merah dan di atas aspal. */
function batikBase(track, sd, k) {
  const pit = track.pit;
  const fromPit = pit && sd.dir === pit.side && pit.active[k] ? Math.abs(pit.out[k]) + 0.25 : 0;
  const fromKerb = HALF_WIDTH + sd.kerb[k]
    + (track.id === 'samudra' ? SAMUDRA_PAINT_WIDTH + SAMUDRA_BATIK_GAP : 0.45);
  return Math.max(fromKerb, fromPit);
}

/** Pita run-off bermotif batik yang melengkung mengikuti radius luar tikungan tanpa distorsi aspek. */
function batikRibbon(track, sd, style) {
  const { N, px, pz, tx, tz } = track;
  const D = sd.dir;
  const maxW = sd.batikMax;
  const tileLen = style === 1 ? 30 : 44; // detail T10 lebih rapat dari pita di tikungan terakhir
  const cols = 12;
  const width = (k) => sd.batikStyle[k] === style ? sd.batik[k] : 0;
  const pos = [];
  const uv = [];
  const index = [];
  let arc = 0;
  let prevMx = 0;
  let prevMz = 0;
  for (let i = 0; i <= N; i++) {
    const k = i % N;
    const baseD = batikBase(track, sd, k);
    const bw = width(k);
    const midD = D * (baseD + maxW * 0.5);
    const mx = px[k] - tz[k] * midD;
    const mz = pz[k] + tx[k] * midD;
    if (i > 0) {
      if (bw <= 0.01 && width((i - 1) % N) <= 0.01) arc = 0;
      else arc += Math.hypot(mx - prevMx, mz - prevMz);
    }
    prevMx = mx;
    prevMz = mz;
    const u = arc / tileLen;
    for (let c = 0; c <= cols; c++) {
      const f = c / cols;
      const localW = bw * f;
      const d = D * (baseD + localW);
      pos.push(px[k] - tz[k] * d, 0.015 - 0.002 * f, pz[k] + tx[k] * d);
      uv.push(u, Math.min(1, localW / maxW));
    }
    if (i < N) {
      const n = (i + 1) % N;
      if (bw < 0.03 && width(n) < 0.03) continue;
      const w = cols + 1;
      for (let c = 0; c < cols; c++) {
        const p = i * w + c;
        if (D >= 0) index.push(p, p + 1, p + w, p + 1, p + w + 1, p + w);
        else index.push(p, p + w, p + 1, p + 1, p + w, p + w + 1);
      }
    }
  }
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function makeSky(renderer, scene, condition = 'day') {
  const preset = RACE_CONDITIONS[condition];
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      sun: { value: new THREE.Vector3(...preset.sunDirection).normalize() },
      horizon: { value: new THREE.Color(preset.horizon) },
      zenith: { value: new THREE.Vector3(...preset.zenith) },
      weather: { value: condition === 'wet' ? 1 : condition === 'afternoon' ? 2 : 0 },
    },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `
      varying vec3 vD; uniform vec3 sun; uniform vec3 horizon; uniform vec3 zenith; uniform float weather;
      float h(vec3 p){ p=fract(p*.1031); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
      float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x), mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x), mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float fbm(vec3 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec3(7.7,13.1,5.3); a*=.5; } return s; }
      void main(){
        vec3 d = normalize(vD);
        // Tidak hitung noise untuk setengah kubus di bawah cakrawala. Gunakan
        // warna kabut yang sama persis supaya sambungannya tidak berupa band.
        if(d.y<=0.) { gl_FragColor = vec4(horizon,1.); return; }
        float y = d.y;
        float storm = step(.5, weather) * (1. - step(1.5, weather));
        float dusk = step(1.5, weather);
        vec3 c = mix(horizon, zenith, 1.-exp(-y*3.6));
        float sd = max(dot(d,sun),0.);
        vec3 glow = mix(vec3(1.,.72,.42), vec3(1.25,.46,.22), dusk);
        c += glow*pow(sd,10.)*.28*(1. - storm*.96 + dusk*.65)*smoothstep(0.,.09,d.y);
        // Noise 3D pada arah pandang: kontinu di keenam wajah cubemap.
        // Proyeksi 2D dari d.xz atau membagi dengan y membuat awan berbentuk
        // jari-jari vertikal dan sambungan ter-alias dekat horizon.
        vec3 p = d*vec3(3.8,5.8,3.8)+vec3(3.1,8.4,4.7);
        float cl = fbm(p);
        float w = n(d*vec3(2.4,4.,2.4)+vec3(4.2,-2.7,1.8));
        float m = smoothstep(.48 - storm*.1,.68 - storm*.12,cl)*(.86 + storm*.25) + smoothstep(.55,.76,w)*.16;
        m *= smoothstep(.07 - storm*.04,.23 - storm*.07,d.y);
        float lit = .82 + .35*pow(sd,3.) - .24*smoothstep(.6,.9,cl);
        // Wet Race: lapisan bawah badai lebih gelap daripada puncaknya.
        // Variasi dari noise yang sama mempertahankan bentuk awan tanpa
        // menyisakan gumpalan putih yang tampak seperti cuaca cerah.
        vec3 stormCloud = mix(vec3(.14,.165,.20), vec3(.33,.36,.40),
          smoothstep(.43,.70,cl + (w - .5)*.14));
        vec3 cloud = mix(vec3(1.02,1.,.98), stormCloud, storm);
        cloud = mix(cloud, vec3(1.12,.69,.51), dusk * smoothstep(.05,.38,sd));
        c = mix(c, cloud*lit, clamp(m,0.,.95));
        c += glow*(pow(sd,900.)*14. + pow(sd,90.)*.35)*(1. - storm*.99);
        gl_FragColor = vec4(c,1.);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), mat);
  const tmp = new THREE.Scene();
  tmp.add(sky);
  // Langit dipanggang sekali ke cubemap: gratis saat bermain & jadi sumber pantulan motor.
  const rt = new THREE.WebGLCubeRenderTarget(condition === 'day' ? 1024 : 512, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(0.1, 50, rt).update(renderer, tmp);
  scene.background = rt.texture;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(tmp, 0, 0.1, 50);
  scene.environment = env.texture;
  scene.environmentIntensity = preset.environment; // pantulan langit mengikuti kondisi
  pm.dispose();
  sky.geometry.dispose();
  mat.dispose();
  return [rt, env];
}

/**
 * Membangun seluruh dunia sirkuit. Tribun, pagar, pit, dan gantry ditempatkan otomatis
 * di atas ruas lurus yang terdeteksi, dengan pemeriksaan jarak supaya tidak menabrak lintasan.
 */
export function buildEnvironment(track, renderer, scene, mobile = false) {
  const root = new THREE.Group();
  scene.add(root);
  const occlusionWalls = [];
  const occlusionCandidates = [];
  const coarseShadowTrees = [];
  const { N, ds, length, sides, straights, bounds } = track;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const hw = (bounds.maxX - bounds.minX) / 2;
  const hh = (bounds.maxZ - bounds.minZ) / 2;
  let skyResources = makeSky(renderer, scene);
  TX.setSeed(1337);

  const fog = new THREE.FogExp2(HORIZON, RACE_CONDITIONS.day.fog);
  scene.fog = fog;

  const lit = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });
  const mesh = (g, m, receive = true) => {
    const o = new THREE.Mesh(g, m);
    o.receiveShadow = receive;
    o.matrixAutoUpdate = false;
    root.add(o);
    return o;
  };
  const arcDist = (a, b) => {
    const d = Math.abs(a - b) % length;
    return Math.min(d, length - d);
  };
  /** Titik (x,z) bebas dari lintasan, mengabaikan bagian lintasan dalam `skip` meter dari sC. */
  const clearAt = (x, z, sC, skip, clear) => {
    for (let j = 0; j < N; j += 3) {
      if (arcDist(j * ds, sC) < skip) continue;
      const dx = x - track.px[j];
      const dz = z - track.pz[j];
      if (dx * dx + dz * dz < clear * clear) return false;
    }
    return true;
  };

  // ---------------------------------------------------------------- Tanah & rumput
  const grass = TX.grassTexture();
  {
    const size = 3600;
    const seg = 120;
    const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2).translate(cx, -0.03, cz);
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
  // Grafit biru-abu: aspal balap lebih gelap daripada pit/runoff sehingga warna
  // motor dan rider tetap terbaca seperti pada foto lintasan siang hari.
  const roadMat = lit({ map: asphalt, bumpMap: bump, bumpScale: 0.6, vertexColors: true, roughness: 0.84, color: 0xa5afb9 });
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
  if (mobile) {
    // Aspal 4 km adalah satu mesh 58k segitiga yang selalu lolos frustum.
    // Sektor ~240 m menahan draw call sambil memungkinkan frustum bawaan
    // dan occluder statis melewatkan ruas yang benar-benar tak terlihat.
    for (const section of splitTrackRibbon(road, 15, Math.round(240 / ds))) {
      occlusionCandidates.push(mesh(section, roadMat));
    }
    road.dispose();
  } else mesh(road, roadMat);

  const paint = lit({ color: 0xe9e8e2, roughness: 0.62 });
  const pit = track.pit;
  const openPitMouth = (i) => !!(pit && pit.active[i % N] && Math.abs(pit.in[i % N]) < 7.2);
  for (const sd of sides) {
    const D = sd.dir;
    const edge = () => D * (HALF_WIDTH - 0.12);
    const inside = () => D * (HALF_WIDTH - 0.3);
    const isPitSide = pit && D === pit.side;
    mesh(ribbon(track, inside, edge, { ya: 0.012, yb: 0.012,
      skip: isPitSide ? openPitMouth : null }), paint);
    if (isPitSide) {
      // Di entry dan exit, garis tepi putus-putus membuka sambungan ke pitlane.
      mesh(ribbon(track, inside, edge, { ya: 0.012, yb: 0.012,
        skip: (i) => !openPitMouth(i) || i % 4 >= 2 }), paint);
    }
  }

  const kerbMat = lit({ map: TX.kerbTexture(), roughness: 0.6 });
  const runMat = lit({ map: asphalt, color: 0xb2b6bc, roughness: 0.92 });
  const gravelMat = lit({ map: TX.gravelTexture(), color: 0xffe5ba, bumpMap: bump, bumpScale: 0.9, roughness: 1 });
  const hasBatik = sides.some((sd) => sd.batikMax > 0);
  const batikMat = hasBatik
    ? [1, 2].map((style) => lit({ map: TX.batikRunoffTexture(style), bumpMap: bump,
      bumpScale: 0.35, roughness: 0.78, polygonOffset: true, polygonOffsetFactor: -1 }))
    : null;
  for (const sd of sides) {
    const D = sd.dir;
    const e1 = (i) => D * (HALF_WIDTH + sd.kerb[i]);
    const e2 = (i) => D * (HALF_WIDTH + sd.kerb[i] + sd.runoff[i]);
    const e3 = (i) => D * (HALF_WIDTH + sd.kerb[i] + sd.runoff[i] + sd.gravel[i]);
    mesh(ribbon(track, () => D * (HALF_WIDTH - 0.02), e1, { ya: 0.008, yb: 0.055, uvAlong: 3.2 }), kerbMat);
    const runoff = mesh(ribbon(track, e1, e2, { ya: 0.006, yb: 0.004, worldUv: 4 }), runMat);
    if (track.id === 'samudra') runoff.name = `Samudra asphalt run-off ${D < 0 ? 'left' : 'right'}`;
    if (pit && D === pit.side) {
      const gIn = (i) => (pit.active[i] ? D * Math.max(Math.abs(e2(i)), Math.abs(pit.out[i])) : e2(i));
      const gOut = (i) => (pit.active[i] ? D * (Math.abs(gIn(i)) + sd.gravel[i]) : e3(i));
      mesh(ribbon(track, gIn, gOut, { ya: 0.004, yb: 0.002, worldUv: 3 }), gravelMat);
    } else {
      mesh(ribbon(track, e2, e3, { ya: 0.004, yb: 0.002, worldUv: 3 }), gravelMat);
    }
    if (sd.batikMax > 0 && batikMat) {
      for (const style of [1, 2]) {
        const bg = batikRibbon(track, sd, style);
        if (!bg) continue;
        const motif = mesh(bg, batikMat[style - 1]);
        motif.name = `Samudra batik run-off ${D < 0 ? 'left' : 'right'}${style === 2 ? ' final' : ''}`;
      }
      const noBatik = (i) => sd.batik[i % N] < 0.04;
      const bBase = (i) => batikBase(track, sd, i % N);
      // Celah 25 cm sebelum motif tetap aspal (bukan strip hijau yang menimpa
      // cat merah). Garis putih tipis menandai batas luar motif.
      const bIn = (i) => D * (bBase(i) - 0.02 + sd.batik[i]);
      const bOut = (i) => D * (bBase(i) + 0.2 + sd.batik[i]);
      mesh(ribbon(track, bIn, bOut, { ya: 0.014, yb: 0.013, skip: noBatik }), paint);
    }
  }
  let pitRoadMat = null;
  if (pit) {
    const noPit = (i) => !pit.active[i % N];
    pitRoadMat = lit({ map: asphalt, bumpMap: bump, bumpScale: 0.45, roughness: 0.84, color: 0xbec1c6 });
    if (pit.side > 0) {
      // Sambungkan mulut Sentul ke muka pitwall tanpa celah rumput saat lajur
      // menjauh dari garis tepi; lembaran ini juga berada di bawah beton wall.
      const connector = mesh(ribbon(track, () => pit.side * (HALF_WIDTH - 0.02), (i) => pit.in[i],
        { ya: 0.006, yb: 0.006, worldUv: 4, skip: noPit }), runMat);
      connector.name = 'Sentul pit connector asphalt';
    }
    const pitRoad = mesh(ribbon(track, (i) => pit.out[i], (i) => pit.in[i],
      { ya: 0.01, yb: 0.01, worldUv: 3.5, skip: noPit }), pitRoadMat);
    pitRoad.name = 'Pitlane asphalt';
    // Garis marka luar/dalam di entry, pitlane, dan exit mengikuti sisi pit.
    mesh(ribbon(track, (i) => pit.out[i] - pit.side * 0.12, (i) => pit.out[i] - pit.side * 0.3,
      { ya: 0.014, yb: 0.014, skip: noPit }), paint);
    mesh(ribbon(track, (i) => pit.in[i] + pit.side * 0.3, (i) => pit.in[i] + pit.side * 0.12,
      { ya: 0.014, yb: 0.014, skip: (i) => noPit(i) || openPitMouth(i) }), paint);
    // Garis pemisah lajur kerja garasi vs lajur cepat di depan bangunan pit.
    const noGar = (i) => !pit.garages[i % N];
    mesh(ribbon(track, () => pit.side * 16.6, () => pit.side * 16.42,
      { ya: 0.014, yb: 0.014, skip: noGar }), paint);
    // Bahu aspal antara dinding pemisah dan tepi lintasan utama.
    const noWall = (i) => !pit.wall[i % N];
    mesh(ribbon(track, (i) => pit.wallIn[i], () => pit.side * (HALF_WIDTH - 0.12),
      { ya: 0.007, yb: 0.007, worldUv: 4, skip: noWall }), runMat);
  }

  // Samudra: run-off merah mengikuti KEDUA sisi sepanjang putaran, di luar
  // garis putih/kerb. Sektor tertentu mendapat pita track-limit hijau di bagian
  // terdalam; bagian merah tersisa tetap menyambung tanpa celah. Aspal di
  // bawahnya sudah diperlebar di track.js (permukaan dan grip tetap konsisten).
  // Cat tidak menutup mulut pitlane kiri ataupun motif batik. Pigmen merahnya
  // sama dengan garis motif (putih adalah dasarnya); tidak dikalikan aspal gelap.
  let redRunoffMat = null;
  let greenLimitMat = null;
  const limitGreen = 0x2fca6a;
  const dryRed = new THREE.Color(TX.BATIK_RED);
  const wetTint = new THREE.Color(0xd9d9d9);
  const wetRed = dryRed.clone().multiply(wetTint);
  if (track.id === 'samudra') {
    redRunoffMat = lit({ bumpMap: bump, bumpScale: 0.35, color: TX.BATIK_RED, roughness: 0.78 });
    greenLimitMat = lit({ bumpMap: bump, bumpScale: 0.12, color: limitGreen, roughness: 0.83 });
    for (const sd of sides) {
      const D = sd.dir;
      const width = (i) => {
        if (pit && D < 0 && pit.active[i]) {
          // Di depan pitwall hanya cat apron aspal yang memang ada; di mulut pit
          // marka berhenti bersama garis putih agar jalur masuk/keluar tetap jelas.
          if (!pit.wall[i]) return 0;
          return Math.min(SAMUDRA_PAINT_WIDTH, Math.max(0, Math.abs(pit.wallIn[i]) - HALF_WIDTH - sd.kerb[i] - 0.4));
        }
        return Math.min(SAMUDRA_PAINT_WIDTH, Math.max(0, sd.runoff[i] - 0.12));
      };
      const inner = (i) => D * (HALF_WIDTH + sd.kerb[i] + 0.06);
      const green = (i) => Math.min(Math.max(0, width(i) - 0.12), 0.95 * (sd.greenLimit?.[i] ?? 0));
      const middle = (i) => D * (HALF_WIDTH + sd.kerb[i] + 0.06 + green(i));
      const outer = (i) => D * (HALF_WIDTH + sd.kerb[i] + 0.06 + width(i));
      const red = mesh(ribbon(track, middle, outer, {
        ya: 0.021, yb: 0.019, worldUv: 3.5, skip: (i) => width(i) < 0.16,
      }), redRunoffMat);
      red.name = `Samudra red run-off ${D < 0 ? 'left' : 'right'}`;
      const limit = mesh(ribbon(track, inner, middle, {
        ya: 0.024, yb: 0.022, worldUv: 3.5, skip: (i) => green(i) < 0.06,
      }), greenLimitMat);
      limit.name = `Samudra green track limit ${D < 0 ? 'left' : 'right'}`;

      // Foto tiga tikungan terakhir: hamparan merah di sisi LUAR pita putih
      // melebar di apex, lalu meruncing di lurus. Batasi ke alas aspal aktual,
      // jangan sampai menimpa motif, gravel, pit entry, atau T1 yang polos.
      const flare = new Float32Array(N);
      const apexes = track.corners.slice(-3).filter((c) => c.dir * D < 0).map((c) => c.apex);
      for (let i = 0; i < N; i++) {
        if (sd.batikStyle[i] !== 2 || sd.batik[i] < 1) continue;
        const dist = Math.min(...apexes.map((apex) => Math.min((i - apex + N) % N, (apex - i + N) % N) * track.ds));
        const fade = 1 - THREE.MathUtils.smoothstep(dist, 22, 65);
        flare[i] = Math.min(8 * fade,
          Math.max(0, sd.runoff[i] - SAMUDRA_PAINT_WIDTH - SAMUDRA_BATIK_GAP - sd.batik[i] - 0.7));
      }
      const flareBase = (i) => batikBase(track, sd, i) + sd.batik[i] + 0.3;
      const patch = mesh(ribbon(track, (i) => D * flareBase(i), (i) => D * (flareBase(i) + flare[i]), {
        ya: 0.015, yb: 0.013, skip: (i) => flare[i] < 0.08,
      }), redRunoffMat);
      patch.name = `Samudra red batik flare ${D < 0 ? 'left' : 'right'}`;
    }
  }

  if (track.id === 'sentul') {
    // Sektor Sentul: pita hijau di aspal sisi luar tikungan, tanpa cat merah
    // Samudra. Lebar selalu dipotong pada runoff nyata dan berhenti sebelum pit.
    greenLimitMat = lit({ bumpMap: bump, bumpScale: 0.12, color: limitGreen, roughness: 0.83 });
    for (const sd of sides) {
      const D = sd.dir;
      const width = (i) => pit?.active[i] && pit.side === D ? 0
        : Math.min(1.65 * (sd.greenLimit?.[i] ?? 0), Math.max(0, sd.runoff[i] - 0.2));
      const green = mesh(ribbon(track,
        (i) => D * (HALF_WIDTH + sd.kerb[i] + 0.07),
        (i) => D * (HALF_WIDTH + sd.kerb[i] + 0.07 + width(i)),
        { ya: 0.024, yb: 0.022, worldUv: 3.5, skip: (i) => width(i) < 0.08 }), greenLimitMat);
      green.name = `Sentul green track limit ${D < 0 ? 'left' : 'right'}`;
    }
  }

  // Satu kamera cermin sungguhan untuk beberapa genangan di trek dan pitlane.
  // Selebihnya tetap aspal lembap; cat marka/grid di atas permukaan air tidak tertutup.
  const reflection = createWetReflection(puddleGeometry(track));
  root.add(reflection);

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
  const zones = []; // area terlarang untuk pohon: [x, z, radius]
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
        if (sd.runoff[mid] > 5 || sd.gravel[mid] > 6) row = b % 6 === 0 ? 5 : 7;
        else if (main && sd.dir > 0) row = (Math.floor(b / 3) * 2 + 1) % 7;
        else if (main || Math.floor(b / 12) % 3 !== 1) row = Math.floor(b / 2) % 7;
        else row = 8;
        const v1 = 1 - row / TX.BOARD_ROWS - 0.002;
        const v0 = 1 - (row + 1) / TX.BOARD_ROWS + 0.002;
        for (let i = i0; i < i1; i++) {
          if (!sd.visible[i % N] || !sd.visible[(i + 1) % N]) continue;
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
          const uvs =
            sd.dir < 0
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
      const hidden = (i) => !sd.visible[i % N];
      const top = mesh(ribbon(track, w, o, { ya: WALL_H, yb: WALL_H, uvAlong: 3, skip: hidden }), concrete);
      top.castShadow = true;
      const back = mesh(ribbon(track, o, (i) => D * (sd.wall[i] + 0.55), { ya: WALL_H, yb: -0.05, uvAlong: 3, skip: hidden }), concrete);
      back.castShadow = true;
    }
  }

  // Pagar kawat tinggi di atas tembok pada setiap ruas lurus.
  {
    const pos = [];
    const uv = [];
    const posts = [];
    for (const run of straights) {
      for (const side of [0, 1]) {
        const sd = sides[side];
        for (let q = 0; q < run.count; q++) {
          const i = run.i0 + q;
          if (!sd.visible[i % N] || !sd.visible[(i + 1) % N]) continue;
          const k = i % N;
          const n = (i + 1) % N;
          const a = sd.dir * (sd.wall[k] + 0.2);
          const b = sd.dir * (sd.wall[n] + 0.2);
          const A = pt(i, a, WALL_H);
          const B = pt(i + 1, b, WALL_H);
          const C = pt(i + 1, b, 3.7);
          const E = pt(i, a, 3.7);
          [A, B, C, A, C, E].forEach((v) => pos.push(...v));
          const u0 = i * 2;
          [[0, 0], [2, 0], [2, 2.6], [0, 0], [2, 2.6], [0, 2.6]].forEach(([u, v]) => uv.push(u0 + u, v));
          if (q % 3 === 0) posts.push(A);
        }
      }
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      mesh(g, new THREE.MeshBasicMaterial({ map: TX.fenceTexture(), transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }), false);
    }
    if (posts.length) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 2.9, 0.08), steel, posts.length);
      posts.forEach((p, i) => im.setMatrixAt(i, M4.makeTranslation(p[0], WALL_H + 1.45, p[2])));
      im.computeBoundingSphere();
      im.castShadow = true;
      root.add(im);
    }
  }

  // ---------------------------------------------------------------- Tribun
  const crowd = new THREE.MeshStandardMaterial({ map: TX.crowdTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 });
  const seat = lit({ color: 0x2c4f8c, roughness: 0.8 });
  const roofTop = lit({ color: 0xdfe2e4, roughness: 0.6 });
  const roofUnder = lit({ color: 0x27406f, roughness: 0.8 });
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

  const maxWallSpan = (side, s, halfSpan) => {
    const iMid = Math.floor((((s % length) + length) % length) / ds);
    const steps = Math.ceil(halfSpan / ds);
    let w = 0;
    for (let q = -steps; q <= steps; q++) w = Math.max(w, sides[side].wall[(iMid + q + N * 4) % N]);
    return w;
  };

  function grandstand(s, side, len, rows, banner, gap = 5) {
    const d = (side ? 1 : -1) * (maxWallSpan(side, s, len / 2 + 6) + gap);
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
    // Belakang tribun berupa tembok beton TANPA celah: bisa menghalangi aspal
    // atau pepohonan di belakangnya. Jangan jadikan kursi/atap sebagai occluder.
    const standBack = box(len, top + 1.6, 0.4, 0, (top + 1.6) / 2, depth + 0.3);
    batch.add(concrete, standBack, m);
    if (mobile) occlusionWalls.push(...opaqueBoxWalls(standBack, m));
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
  const trackTitle = track.name.replace('Sirkuit ', '').toUpperCase();
  const banA = lit({ map: rep(TX.bannerTexture(trackTitle, '#14161c', '#f4f2ec')), roughness: 0.6 });
  const banB = lit({ map: rep(TX.bannerTexture('RAJAWALI TYRES', '#143fae', '#ffd60a')), roughness: 0.6 });
  banB.name = 'RAJAWALI TYRES';
  const banC = lit({ map: rep(TX.bannerTexture('VOLTARA', '#ff3d14', '#ffffff')), roughness: 0.6 });
  const banners = [banA, banB, banC];
  // Khusus dinding pemisah pit dan trek; sponsor lain di tribun/gedung tetap utuh.
  const pitwallSponsor = lit({ map: TX.pitwallSponsorTexture(), roughness: 0.6 });
  pitwallSponsor.name = 'GPART.ID · @grandprixart.id';

  const inSpan = (span, s, pad = 0) => {
    if (!span) return false;
    const rel = (((s - (span.start - pad)) % length) + length) % length;
    return rel <= span.length + pad * 2;
  };
  const inPitRange = (s, pad = 0) => inSpan(track.pitlane, s, pad);
  const inPitSide = (s, side, pad = 0) => !!track.pitlane && track.pitlane.side === side && inPitRange(s, pad);
  const inMainStandSide = (s, side, pad = 0) =>
    !!track.mainGrandstand && track.mainGrandstand.side === side && inSpan(track.mainGrandstand, s, pad);

  // Deretan tribun utama sepanjang trek lurus (misal dari selepas tikungan terakhir hingga menjelang T1).
  if (track.mainGrandstand) {
    const mg = track.mainGrandstand;
    const count = mg.count ?? 6;
    const gapBetween = 10;
    const unitLen = (mg.length - (count - 1) * gapBetween) / count;
    const rows = mg.rows ?? 14;
    let builtStands = 0;
    for (let q = 0; q < count; q++) {
      const s = mg.start + q * (unitLen + gapBetween) + unitLen / 2;
      grandstand(s, mg.side, unitLen, rows, banners[q % banners.length], 5);
      builtStands++;
    }
    root.userData.mainGrandstand = { start: mg.start, end: mg.end, side: mg.side, built: builtStands };
  }

  // Tribun tambahan: satu per ruas lurus lain, di sisi yang muat tanpa menabrak lintasan.
  {
    let bi = 0;
    for (const run of straights) {
      if (run.len < 170) continue;
      const len = Math.min(84, run.len - 70);
      const rows = len > 60 ? 13 : 9;
      const depth = rows * 0.86 + 4;
      for (const side of [1, 0]) {
        if (inPitSide(run.mid, side, 30) || inMainStandSide(run.mid, side, 30)) continue;
        const sg = side ? 1 : -1;
        const wSpan = maxWallSpan(side, run.mid, len / 2 + 6);
        const c = track.pose(run.mid, sg * (wSpan + 5 + depth / 2));
        if (!clearAt(c.x, c.z, run.mid, len / 2 + 40, depth / 2 + 14)) continue;
        grandstand(run.mid, side, len, rows, banners[bi++ % banners.length], 5);
        break;
      }
    }
  }

  // ---------------------------------------------------------------- Gedung pit / pitlane
  {
    const pitRun = straights
      .filter((r) => arcDist(r.mid, 0) > 260 && r.len > 330)
      .sort((a, b) => b.len - a.len)[0];
    const L = 264;
    if (track.pitlane) {
      const cfg = track.pitlane;
      const count = cfg.buildings ?? 12;
      const depth = 12;
      const rowLen = cfg.length - 12;
      const unit = (rowLen - (count - 1) * 4) / count;
      const rowStart = cfg.start + 6;
      const apronSide = cfg.side ? 1 : -1;
      if (pit) {
        // Trotoar tipis tepat di muka garasi, di luar lajur pit (|d|=21,4..22,8).
        const apron = ribbon(
          track,
          () => pit.side * 22.8,
          (i) => pit.out[i],
          { ya: 0.012, yb: 0.012, worldUv: 4, skip: (i) => !pit.garages[i % N] },
        );
        mesh(apron, lit({ map: asphalt, color: 0x9aa0a8 }));
        // Tembok pitwall pemisah antara lintasan utama dan jalan pitlane.
        const noWall = (i) => !pit.wall[i % N];
        const pwTop = mesh(ribbon(track, (i) => pit.wallOut[i], (i) => pit.wallIn[i], { ya: 1.05, yb: 1.05, uvAlong: 3, skip: noWall }), concrete);
        pwTop.name = 'Pitwall top';
        pwTop.castShadow = true;
        // Logo GPART.ID hanya menghadap trek. Sisi dalam jalan pit memakai
        // beton polos yang sama dengan atap/ujung tembok pada semua sirkuit.
        // Satu panel sponsor ~5,4 m mengikuti aspek gambar.
        const pwTrackSide = mesh(ribbon(track, (i) => pit.wallIn[i], (i) => pit.wallIn[i], {
          ya: pit.side < 0 ? 1.05 : 0, yb: pit.side < 0 ? 0 : 1.05,
          uvAlong: 5.4, skip: noWall, vertical: true, reverseUv: pit.side > 0,
        }), pitwallSponsor);
        pwTrackSide.name = 'Pitwall track face';
        pwTrackSide.castShadow = true;
        const pwPitSide = mesh(ribbon(track, (i) => pit.wallOut[i], (i) => pit.wallOut[i], {
          ya: pit.side < 0 ? 0 : 1.05, yb: pit.side < 0 ? 1.05 : 0,
          uvAlong: 3, skip: noWall, vertical: true,
        }), concrete);
        pwPitSide.name = 'Pitwall pit face';
        pwPitSide.castShadow = true;
        // Tiang & pagar pengaman tipis di atas pitwall, serta bantalan ujung masuk dan keluar pitwall.
        const pwPosts = [];
        for (let i = 0; i < N; i += 2) {
          if (pit.wall[i]) pwPosts.push(pt(i, pit.wallCenter, 1.05));
        }
        if (pwPosts.length) {
          const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 1.45, 0.08), steel, pwPosts.length);
          pwPosts.forEach((p, idx) => im.setMatrixAt(idx, M4.makeTranslation(p[0], p[1] + 0.72, p[2])));
          im.computeBoundingSphere();
          im.castShadow = true;
          root.add(im);
        }
        const pwFencePos = [];
        const pwFenceUv = [];
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          if (!pit.wall[i] || !pit.wall[j]) continue;
          const A = pt(i, pit.wallCenter, 1.05);
          const B = pt(j, pit.wallCenter, 1.05);
          const C = pt(j, pit.wallCenter, 2.45);
          const E = pt(i, pit.wallCenter, 2.45);
          [A, B, C, A, C, E].forEach((v) => pwFencePos.push(...v));
          [[0, 0], [2, 0], [2, 1.4], [0, 0], [2, 1.4], [0, 1.4]].forEach(([u, v]) => pwFenceUv.push(i * 2 + u, v));
        }
        if (pwFencePos.length) {
          const fg = new THREE.BufferGeometry();
          fg.setAttribute('position', new THREE.Float32BufferAttribute(pwFencePos, 3));
          fg.setAttribute('uv', new THREE.Float32BufferAttribute(pwFenceUv, 2));
          fg.computeVertexNormals();
          mesh(fg, new THREE.MeshBasicMaterial({ map: TX.fenceTexture(), transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }), false);
        }
        for (const sEnd of [pit.sWall0, pit.sWall1]) {
          // Ujung pendek dinding beton polos, bukan potongan sponsor lama.
          batch.add(concrete, box(1.2, 1.15, 0.85, 0, 0.575, 0), frameAt(sEnd, pit.wallCenter));
        }
      } else {
        const gap = 8;
        const apron = ribbon(
          track,
          (i) => apronSide * (sides[cfg.side].wall[i] + 0.6),
          (i) => apronSide * (sides[cfg.side].wall[i] + gap - 1),
          { ya: 0.012, yb: 0.012, worldUv: 4, skip: (i) => !inPitRange(i * ds, 5) },
        );
        mesh(apron, lit({ map: asphalt, color: 0xa4a7ab }));
      }
      let built = 0;
      for (let q = 0; q < count; q++) {
        const s = rowStart + q * (unit + 4) + unit / 2;
        const half = unit / 2 + 3;
        const wSpan = maxWallSpan(cfg.side, s, half);
        const d = (cfg.side ? 1 : -1) * (pit ? Math.max(22.6, wSpan) : wSpan + 8);
        const m = frameAt(s, d);
        const c = new THREE.Vector3(0, 0, depth / 2).applyMatrix4(m);
        if (!clearAt(c.x, c.z, s, half + 8, depth / 2 + 8)) continue;
        const h = q % 4 === 0 ? 9 : 6.4;
        const garageWall = box(unit, h, depth, 0, h / 2, depth / 2);
        batch.add(concrete, garageWall, m);
        if (mobile) occlusionWalls.push(...opaqueBoxWalls(garageWall, m));
        batch.add(concrete, faceTrack(unit - 0.35, h - 0.25).translate(0, h / 2, 0.015), m);
        batch.add(dark, box(unit * 0.72, Math.min(4.3, h - 1.7), 0.16, 0, Math.min(4.3, h - 1.7) / 2, -0.12), m);
        batch.add(steel, box(unit * 0.76, 0.35, 0.18, 0, h - 1.25, -0.13), m);
        batch.add(roofTop, box(unit + 0.5, 0.35, depth + 1.2, 0, h + 0.18, depth / 2), m);
        batch.add(roofUnder, box(unit + 0.2, 0.12, depth + 0.8, 0, h - 0.04, depth / 2), m);
        const sign = faceTrack(unit * 0.78, 1.05).translate(0, h - 0.62, -0.15);
        batch.add(banners[q % banners.length], sign, m);
        zones.push([c.x, c.z, unit / 2 + 13]);
        built++;
      }
      root.userData.pitlane = { start: cfg.start, end: cfg.end, side: cfg.side, built };
    } else if (pitRun) {
      const s = pitRun.mid;
      const off = sides[1].wall[pitRun.midI] + 13;
      const c = track.pose(s, off + 6);
      if (clearAt(c.x, c.z, s, L / 2 + 40, 20)) {
        const pit = lit({ map: TX.pitTexture(), roughness: 0.5 });
        const m = frameAt(s, off);
        const g = faceTrack(L, 8.4).translate(0, 4.2, 0);
        const uv = g.attributes.uv;
        for (let q = 0; q < uv.count; q++) uv.setX(q, uv.getX(q) * 11);
        batch.add(pit, g, m);
        const pitBuilding = box(L, 8.4, 11.8, 0, 4.2, 6);
        batch.add(concrete, pitBuilding, m);
        if (mobile) occlusionWalls.push(...opaqueBoxWalls(pitBuilding, m));
        batch.add(roofTop, box(L + 4, 0.4, 16, 0, 8.7, 5), m);
        batch.add(dark, box(L + 4, 0.7, 0.2, 0, 8.7, -3.05), m);
        batch.add(roofTop, box(26, 5, 10, -40, 11.2, 6), m);
        batch.add(dark, box(26.2, 2.6, 0.2, -40, 11.6, 0.95), m);
        batch.add(roofTop, box(30, 0.4, 13, -40, 13.8, 5), m);
        batch.add(lit({ map: asphalt, color: 0xa4a7ab }), new THREE.PlaneGeometry(L + 90, 12.4).rotateX(-Math.PI / 2).translate(0, 0.0, -6.4), m);
        for (let q = -3; q <= 3; q++) {
          const p = track.pose(s + q * 40, off + 6);
          zones.push([p.x, p.z, 34]);
        }
      }
    }
  }

  // ---------------------------------------------------------------- Garis start/finish & grid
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
    // Grid start dibuat di trek lurus utama, di belakang garis start/finish (s negatif =
    // sebelum garis). Titik start Time Attack pembalap tetap di tikungan terakhir
    // (lihat startDistance) dan tidak lagi dibawa serta oleh tanda grid ini.
    for (let k = 0; k < GRID_BOXES; k++) {
      const { s, d } = gridBox(k);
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
    const cx2 = (wr - wl) / 2;
    batch.add(dark, box(w, 2.3, 0.7, cx2, 7.9, 0), m);
    batch.add(banner, new THREE.PlaneGeometry(w * 0.9, 1.9).translate(cx2, 7.9, 0.37), m);
    batch.add(banner, new THREE.PlaneGeometry(w * 0.9, 1.9).rotateY(Math.PI).translate(cx2, 7.9, -0.37), m);
    if (lights) {
      batch.add(dark, box(5.4, 1.1, 0.5, 0, 6.2, 0.2), m);
      for (let q = 0; q < 5; q++) batch.add(lampRed, new THREE.CylinderGeometry(0.3, 0.3, 0.1, 14).rotateX(Math.PI / 2).translate(-2 + q, 6.2, 0.48), m);
    }
  }
  const bannerStrip = (t, bg, fg) => lit({ map: TX.bannerTexture(t, bg, fg, 1024, 80), roughness: 0.6 });
  gantry(0, bannerStrip(trackTitle, '#14161c', '#f4f2ec'), true);
  {
    const far2 = straights.filter((r) => arcDist(r.mid, 0) > 400).sort((a, b) => b.len - a.len)[0];
    if (far2) gantry(far2.mid, bannerStrip('RAJAWALI TYRES', '#143fae', '#ffd60a'), false);
  }

  // ---------------------------------------------------------------- Papan jarak pengereman
  const markerMats = {};
  for (const c of track.corners) {
    let peak = 0;
    for (let q = 20; q < 130; q++) peak = Math.max(peak, track.lineSpeed[(c.start - q + N) % N]);
    if (peak - track.lineSpeed[c.apex] < 17) continue;
    const big = peak - track.lineSpeed[c.apex] > 30;
    for (const dist of big ? [200, 150, 100, 50] : [100, 50]) {
      const s = c.start * ds - dist + 8;
      const sw = ((s % length) + length) % length;
      const i = Math.floor(sw / ds) % N;
      let side = c.dir > 0 ? -1 : 1; // sisi luar
      if (pit && side === pit.side && pit.active[i]) {
        // Di area pitwall, papan sisi pit bisa berdiri tepat di celah sempit
        // yang dilewati motor. Pindahkan ke sisi seberang agar rider dan
        // kamera tidak memotong tiangnya; arah balap tetap bisa membacanya.
        side = -pit.side;
      }
      const d = side * (HALF_WIDTH + 2.6);
      const p = track.pose(s, d);
      const m = new THREE.Matrix4()
        .makeBasis(new THREE.Vector3(-p.tz, 0, p.tx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-p.tx, 0, -p.tz))
        .setPosition(p.x, 0, p.z);
      markerMats[dist] ||= lit({ map: TX.markerTexture(String(dist)), roughness: 0.6 });
      batch.add(markerMats[dist], new THREE.PlaneGeometry(1.25, 1.25).translate(0, 1.55, 0.04), m);
      batch.add(dark, box(1.3, 1.3, 0.05, 0, 1.55, 0), m);
      batch.add(steel, box(0.08, 1, 0.08, 0, 0.5, 0), m);
    }
  }

  // ---------------------------------------------------------------- Tiang lampu
  {
    let side = 0;
    for (let s = 60; s < length; s += 170) {
      side ^= 1;
      if (inPitSide(s, side, 25) || inMainStandSide(s, side, 25)) continue;
      const i = Math.floor(s / ds);
      const d = (side ? 1 : -1) * (sides[side].wall[i] + 2.6);
      const p = track.pose(s, d);
      if (!clearAt(p.x, p.z, s, 40, 4)) continue;
      const m = frameAt(s, d);
      batch.add(steel, new THREE.CylinderGeometry(0.12, 0.26, 24, 6).translate(0, 12, 0), m);
      batch.add(dark, box(3.4, 0.7, 0.4, 0, 24, 0), m);
    }
  }

  batch.build(root);
  far.build(root, { cast: false });

  // ---------------------------------------------------------------- Pohon (instanced)
  {
    const spots = [];
    const free = (x, z, clear) => {
      const margin = clear - 26; // jarak aman tambahan di luar dinding pembatas
      for (let j = 0; j < N; j += 3) {
        const dx = x - track.px[j];
        const dz = z - track.pz[j];
        const lat = -dx * track.tz[j] + dz * track.tx[j];
        const sd = lat >= 0 ? sides[1] : sides[0];
        const lim = Math.max(clear, Math.max(sd.wall[j], sd.collisionWall[j]) + margin);
        if (dx * dx + dz * dz < lim * lim) return false;
      }
      return !zones.some(([zx, zz, r]) => (x - zx) ** 2 + (z - zz) ** 2 < r * r);
    };
    const x0 = bounds.minX - 150;
    const z0 = bounds.minZ - 150;
    const wx = bounds.maxX - bounds.minX + 300;
    const wz = bounds.maxZ - bounds.minZ + 300;
    for (let q = 0; q < 6000 && spots.length < 620; q++) {
      const px = x0 + rand() * wx;
      const pz = z0 + rand() * wz;
      if (!free(px, pz, 48)) continue;
      const n = 2 + Math.floor(rand() * 6);
      for (let e = 0; e < n; e++) {
        const x = px + (rand() - 0.5) * 34;
        const z = pz + (rand() - 0.5) * 34;
        if (free(x, z, 42)) spots.push([x, z, false]);
      }
    }
    // sabuk hutan di sekeliling sirkuit (jarak jauh: model lebih sederhana)
    for (let q = 0; q < 520; q++) {
      const a = (q / 520) * Math.PI * 2;
      const r = 1 + rand() * 0.16;
      const fx = cx + Math.cos(a) * (hw + 290) * r;
      const fz = cz + Math.sin(a) * (hh + 290) * r;
      if (free(fx, fz, 48)) spots.push([fx, fz, true]);
    }
    const treeMap = createTreeTexture();
    const treeMaterial = (alphaTest) => new THREE.MeshStandardMaterial({
      map: treeMap, vertexColors: true, alphaTest,
      side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.35,
    });
    // Mipmap membuat daun tipis menghilang di kejauhan; ambang alpha LOD jauh lebih rendah.
    const nearMat = treeMaterial(0.45);
    const farMat = treeMaterial(0.23);
    const geometries = new Map();
    const shadowCells = new Map();
    // Sel utama tetap besar untuk hemat draw call; sel bayangan lebih kecil
    // hanya di tier mobile lambat, supaya shadow frustum tidak menggambar
    // semua pohon dari sebuah sel besar yang sekadar menyentuh peta bayangan.
    const shadowCell = 140;
    // Sel tetap di-cull; tiap varian hanya menambah instans, bukan mesh per pohon.
    const cells = new Map();
    for (const p of spots) {
      p.push(Math.floor(rand() * TREE_VARIANTS.length));
      const key = `${Math.floor(p[0] / 420)}:${Math.floor(p[1] / 420)}:${p[2] ? 'far' : 'near'}:${p[3]}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(p);
    }
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    for (const list of cells.values()) {
      const far3 = list[0][2];
      const variant = list[0][3];
      const geoKey = `${variant}:${far3 ? 'far' : 'near'}`;
      if (!geometries.has(geoKey)) geometries.set(geoKey, createTreeGeometry(variant, far3));
      const im = new THREE.InstancedMesh(geometries.get(geoKey), far3 ? farMat : nearMat, list.length);
      list.forEach(([x, z], i) => {
        const s = 1.1 + rand() * 1.1;
        q.setFromAxisAngle(up, rand() * 7);
        M4.compose(new THREE.Vector3(x, -0.1, z), q, new THREE.Vector3(s, s * (0.9 + rand() * 0.4), s));
        im.setMatrixAt(i, M4);
        const k = 0.85 + rand() * 0.27;
        im.setColorAt(i, c.setRGB(k * (0.96 + rand() * 0.08), k, k * (0.9 + rand() * 0.1)));
        if (mobile && !far3) {
          const key = `${Math.floor(x / shadowCell)}:${Math.floor(z / shadowCell)}:${variant}`;
          if (!shadowCells.has(key)) shadowCells.set(key, { variant, items: [] });
          shadowCells.get(key).items.push([M4.clone(), c.clone()]);
        }
      });
      im.computeBoundingSphere();
      im.castShadow = !far3;
      root.add(im);
      if (mobile && !far3) coarseShadowTrees.push(im);
      // Hanya pohon jauh tanpa bayangan; pohon dekat tetap menyumbang bayangan
      // yang mungkin terlihat di luar siluet gedung.
      if (mobile && far3) occlusionCandidates.push(im);
    }
    for (const { variant, items } of shadowCells.values()) {
      const im = new THREE.InstancedMesh(geometries.get(`${variant}:near`), nearMat, items.length);
      items.forEach(([matrix, color], i) => {
        im.setMatrixAt(i, matrix);
        im.setColorAt(i, color);
      });
      im.computeBoundingSphere();
      im.castShadow = true;
      im.layers.set(SHADOW_TREE_LAYER); // tidak masuk pass warna maupun refleksi
      root.add(im);
    }
  }

  // ---------------------------------------------------------------- Bukit di cakrawala
  const R0 = Math.max(hw, hh);
  for (const [radius, height, color, sd] of [
    [R0 * 1.9, 90, 0x5d7a5c, 1.3],
    [R0 * 2.7, 190, 0x7391a3, 4.1],
  ]) {
    const pos = [];
    const idx = [];
    const n = 160;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const h =
        height * (0.38 + 0.26 * Math.sin(a * 5 + sd) + 0.17 * Math.sin(a * 11 + sd * 2) + 0.1 * Math.sin(a * 23 + sd * 3) + 0.05 * Math.sin(a * 47));
      const x = cx + Math.cos(a) * radius;
      const z = cz + Math.sin(a) * radius;
      pos.push(x, -8, z, cx + Math.cos(a) * (radius + 120), Math.max(6, h), cz + Math.sin(a) * (radius + 120));
      if (i < n) {
        const p = i * 2;
        idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    mesh(g, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }), false).userData.noSight = true; // bukit di cakrawala
  }

  // Layer khusus kamera air: cermin sungguhan tetap menangkap pitwall, tribun,
  // gantry, dan motor tanpa merender rumput/aspal/pepohonan jutaan piksel lagi.
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o === reflection || o.userData.noSight) return;
    const g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const height = g.boundingBox.max.y - g.boundingBox.min.y;
    if (height > 0.4) o.layers.enable(REFLECTION_LAYER);
  });
  const occlusion = mobile ? new StaticOcclusionCuller(root, occlusionWalls, occlusionCandidates) : null;

  return {
    occlusion,
    /** Sel bayangan hanya dipakai ketika GPU mobile sudah turun ke tier 1/2.
     * Mesh utama tetap dikelompokkan besar agar draw call layar tidak bertambah. */
    setFineTreeShadows(shadowCamera, fine) {
      if (mobile) configureTreeShadowCulling(shadowCamera, coarseShadowTrees, fine);
    },
    startLamp: lampRed, // material lampu gantry start (dikendalikan Game saat Quick Race)
    root,
    reflection,
    background: scene.background,
    fog,
    condition: 'day',
    setCondition(value) {
      const next = normalizeCondition(value);
      if (next === this.condition) return;
      const preset = RACE_CONDITIONS[next];
      const previous = skyResources;
      skyResources = makeSky(renderer, scene, next);
      previous.forEach((d) => d.dispose());
      scene.fog = fog;
      fog.color.setHex(preset.horizon);
      fog.density = preset.fog;
      this.background = scene.background;
      this.condition = next;
      scene.environmentIntensity = preset.environment;
      const wet = next === 'wet';
      reflection.visible = wet;
      if (wet) reflection.forceUpdate = true;
      roadMat.color.setHex(wet ? 0x728392 : 0xa5afb9);
      roadMat.roughness = wet ? 0.3 : 0.84;
      roadMat.metalness = wet ? 0.11 : 0;
      roadMat.bumpScale = wet ? 0.14 : 0.6;
      runMat.color.setHex(wet ? 0x79858f : 0xb2b6bc);
      runMat.roughness = wet ? 0.42 : 0.92;
      if (redRunoffMat) {
        // Saat basah, merah batik dan merah polos menerima tint/roughness yang
        // sama; perubahan kondisi tidak memunculkan dua warna merah berbeda.
        redRunoffMat.color.copy(wet ? wetRed : dryRed);
        redRunoffMat.roughness = wet ? 0.46 : 0.78;
        redRunoffMat.bumpScale = wet ? 0.12 : 0.35;
        for (const mat of batikMat ?? []) {
          mat.color.setHex(wet ? 0xd9d9d9 : 0xffffff);
          mat.roughness = redRunoffMat.roughness;
          mat.bumpScale = redRunoffMat.bumpScale;
        }
      }
      if (greenLimitMat) {
        greenLimitMat.color.setHex(wet ? 0x259959 : limitGreen);
        greenLimitMat.roughness = wet ? 0.48 : 0.83;
      }
      if (pitRoadMat) {
        pitRoadMat.color.setHex(wet ? 0x798894 : 0xbec1c6);
        pitRoadMat.roughness = wet ? 0.33 : 0.84;
        pitRoadMat.bumpScale = wet ? 0.12 : 0.45;
      }
    },
    dispose() {
      skyResources.forEach((d) => d.dispose());
      reflection.getRenderTarget().dispose();
    },
  };
}
