// Model motor utama: Ducati (bahan 3d/motor/ducati/ducati.gltf, dimuat dari public/models/ducati.gltf)
// sebagai skinned mesh glTF. Motor prosedural di bawah ini dipertahankan sebagai
// cadangan: selama file buffer `chassis104.bin` belum tersedia (gltf memuatnya
// eksternal), atau di luar browser (tes Node), motor prosedural yang dipakai.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { WHEEL_R_FRONT, WHEEL_R_REAR } from './physics';
import { makeProceduralNoiseMaps, makeRoughnessTexture, cloneNoiseTexture } from './noiseMaps';

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();

function sgnpow(v: number, p: number) {
  return Math.sign(v) * Math.pow(Math.abs(v), p);
}

interface Section {
  z: number;
  y: number;
  w: number;
  ht: number;
  hb: number;
  e?: number;
}

/** Lofting: deretan penampang superellipse yang disambung menjadi bodi halus. */
function loft(sections: Section[], radial = 22): THREE.BufferGeometry {
  const rings = sections.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const z0 = sections[0].z;
  const z1 = sections[rings - 1].z;
  const W = radial + 1;
  for (let k = 0; k < rings; k++) {
    const s = sections[k];
    const e = s.e ?? 2.6;
    for (let j = 0; j <= radial; j++) {
      const a = -Math.PI / 2 + (j / radial) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      pos.push(s.w * sgnpow(c, 2 / e), s.y + (sn >= 0 ? s.ht : s.hb) * sgnpow(sn, 2 / e), s.z);
      uv.push((s.z - z0) / (z1 - z0), j / radial); // x kanvas = sepanjang motor, y = sekeliling
    }
  }
  for (let k = 0; k < rings - 1; k++) {
    for (let j = 0; j < radial; j++) {
      const A = k * W + j;
      const B = A + 1;
      const C = A + W;
      const D = C + 1;
      idx.push(A, B, C, B, D, C);
    }
  }
  const cap = (k: number, flip: boolean) => {
    const s = sections[k];
    const base = pos.length / 3;
    const vv = (s.z - z0) / (z1 - z0);
    pos.push(0, s.y, s.z);
    uv.push(0.5, vv);
    for (let j = 0; j <= radial; j++) {
      const o = (k * W + j) * 3;
      pos.push(pos[o], pos[o + 1], pos[o + 2]);
      uv.push(uv[(k * W + j) * 2], vv);
    }
    for (let j = 0; j < radial; j++) {
      if (flip) idx.push(base, base + 2 + j, base + 1 + j);
      else idx.push(base, base + 1 + j, base + 2 + j);
    }
  };
  cap(0, true);
  cap(rings - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // satukan normal di sambungan (seam) supaya tidak ada garis bayangan
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let k = 0; k < rings; k++) {
    const a = k * W;
    const b = k * W + radial;
    const x = nrm.getX(a) + nrm.getX(b);
    const y = nrm.getY(a) + nrm.getY(b);
    const z = nrm.getZ(a) + nrm.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nrm.setXYZ(a, x / l, y / l, z / l);
    nrm.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

function tube(a: THREE.Vector3, b: THREE.Vector3, r1: number, r2: number, mat: THREE.Material, radial = 10): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, len, radial), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(Y_AXIS, d.normalize());
  return m;
}

function box(w: number, h: number, l: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
  m.position.set(x, y, z);
  return m;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function fairingTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b2fbe';
  g.fillRect(0, 0, W, H);
  for (const y0 of [128, 384]) {
    g.fillStyle = '#f3f4f6';
    g.beginPath();
    g.moveTo(0, y0 + 36);
    g.lineTo(W, y0 - 14);
    g.lineTo(W, y0 + 30);
    g.lineTo(0, y0 + 80);
    g.closePath();
    g.fill();
    g.fillStyle = '#e10600';
    g.beginPath();
    g.moveTo(0, y0 + 86);
    g.lineTo(W, y0 + 36);
    g.lineTo(W, y0 + 54);
    g.lineTo(0, y0 + 104);
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#07185e';
  g.fillRect(0, 230, W, 52);
  g.fillStyle = '#0a0c10';
  g.fillRect(0, 0, W, 34);
  g.fillRect(0, H - 34, W, 34);
  const drawNum = (y: number, flip: boolean) => {
    g.save();
    g.translate(500, y);
    if (flip) g.scale(-1, -1);
    g.scale(3.3, 1); // kompensasi regangan tekstur (1 px sepanjang ≈ 1 mm, sekeliling ≈ 3,5 mm)
    g.fillStyle = '#f3f4f6';
    g.beginPath();
    g.arc(0, 0, 40, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0a0c10';
    g.font = 'italic 900 50px Arial, Helvetica, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('20', -2, 4);
    g.restore();
  };
  drawNum(128, true);
  drawNum(384, false);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 4;
  return t;
}

export interface BikeVisualState {
  x: number;
  z: number;
  yaw: number;
  lean: number; // lean visual (+ = kanan)
  pitch: number;
  heave: number;
  steerAngle: number;
  brake: number;
  throttle: number;
  brakeHeat: number;
  wheelAngleF: number;
  wheelAngleR: number;
}

/**
 * Subsurface scattering tiruan: diffuse dengan wrap lighting (terminator lembut,
 * cahaya seolah menembus ke sisi bayangan permukaan) + backscatter hangat saat
 * permukaan disinari dari belakang. Diterapkan via onBeforeCompile pada baris
 * irradiance di RE_Direct_Physical (dipakai MeshStandardMaterial & Physical).
 */
function addSubsurfaceScattering(
  mat: THREE.MeshStandardMaterial,
  wrap: number,
  scatter: [number, number, number],
  strength: number,
): THREE.MeshStandardMaterial {
  const w = wrap.toFixed(3);
  const invW = (1 / (1 + wrap)).toFixed(3);
  const s0 = scatter[0].toFixed(2);
  const s1 = scatter[1].toFixed(2);
  const s2 = scatter[2].toFixed(2);
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'vec3 irradiance = dotNL * directLight.color;',
      [
        `float wrapDotNL = clamp( ( dotNL + ${w} ) * ${invW}, 0.0, 1.0 );`,
        'vec3 irradiance = wrapDotNL * directLight.color;',
        'float backScatter = pow( clamp( dot( geometryViewDir, -directLight.direction ), 0.0, 1.0 ), 3.0 );',
        `irradiance += directLight.color * vec3( ${s0}, ${s1}, ${s2} ) * backScatter * ${strength.toFixed(2)};`,
      ].join('\n\t'),
    );
  };
  return mat;
}

export class BikeModel {
  readonly root = new THREE.Group();
  private readonly leanGroup = new THREE.Group();
  private readonly chassis = new THREE.Group();
  private readonly frontSpin = new THREE.Group();
  private readonly rearSpin = new THREE.Group();
  private readonly steerPivot = new THREE.Group();
  private readonly rider = new THREE.Group();
  private readonly discMat: THREE.MeshStandardMaterial;
  private readonly tailLight: THREE.MeshStandardMaterial;

  // bone model Ducati (glTF): diisi setelah load berhasil; null = pakai motor prosedural
  private frontWheelBone: THREE.Object3D | null = null;
  private rearWheelBone: THREE.Object3D | null = null;
  private steerBone: THREE.Object3D | null = null;
  private readonly frontWheelBind = new THREE.Quaternion();
  private readonly rearWheelBind = new THREE.Quaternion();
  private readonly steerBind = new THREE.Quaternion();
  private gloveL: THREE.Mesh | null = null;
  private gloveR: THREE.Mesh | null = null;
  private bootL: THREE.Mesh | null = null;
  private bootR: THREE.Mesh | null = null;

  // pembalap
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly limbs: {
    upperArmL: THREE.Mesh;
    upperArmR: THREE.Mesh;
    foreArmL: THREE.Mesh;
    foreArmR: THREE.Mesh;
    thighL: THREE.Mesh;
    thighR: THREE.Mesh;
    shinL: THREE.Mesh;
    shinR: THREE.Mesh;
    elbowL: THREE.Mesh;
    elbowR: THREE.Mesh;
    kneeL: THREE.Mesh;
    kneeR: THREE.Mesh;
  };
  private readonly shoulderL = V(0.19, 0.155, 0.44);
  private readonly shoulderR = V(-0.19, 0.155, 0.44);
  private readonly hipL = V(0.1, -0.02, 0.02);
  private readonly hipR = V(-0.1, -0.02, 0.02);
  private readonly handL = V(0.3, 0.99, 0.37);
  private readonly handR = V(-0.3, 0.99, 0.37);
  private readonly footL = V(0.19, 0.47, -0.3);
  private readonly footR = V(-0.19, 0.47, -0.3);
  private readonly pelvis = V(0, 0.955, -0.36);
  private readonly sL = new THREE.Vector3();
  private readonly sR = new THREE.Vector3();
  private readonly hL = new THREE.Vector3();
  private readonly hR = new THREE.Vector3();
  private readonly eL = new THREE.Vector3();
  private readonly eR = new THREE.Vector3();
  private readonly kL = new THREE.Vector3();
  private readonly kR = new THREE.Vector3();
  private bodyShift = 0;

  constructor() {
    const paint = (color: number) =>
      new THREE.MeshPhysicalMaterial({ color, metalness: 0.25, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 });
    const mats = {
      fairing: new THREE.MeshPhysicalMaterial({
        map: fairingTexture(),
        metalness: 0.2,
        roughness: 0.3,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
      }),
      blue: paint(0x0b2fbe),
      white: paint(0xf1f3f6),
      red: paint(0xe10600),
      carbon: new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.42, metalness: 0.45 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.6, metalness: 0.3 }),
      metal: new THREE.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.28, metalness: 1 }),
      engine: new THREE.MeshStandardMaterial({ color: 0x3a3d43, roughness: 0.5, metalness: 0.85 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xc8a03c, roughness: 0.25, metalness: 1 }),
      exhaust: new THREE.MeshStandardMaterial({ color: 0x9a8b78, roughness: 0.32, metalness: 1 }),
      tire: new THREE.MeshStandardMaterial({ color: 0x0e0e0f, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }),
      rim: new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.4, metalness: 0.7, side: THREE.DoubleSide }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x9fb4c8,
        transparent: true,
        opacity: 0.38,
        roughness: 0.04,
        metalness: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      suit: new THREE.MeshStandardMaterial({ color: 0xe9ecf0, roughness: 0.62, metalness: 0.05 }),
      suitBlue: new THREE.MeshStandardMaterial({ color: 0x0b2fbe, roughness: 0.6, metalness: 0.05 }),
      boot: new THREE.MeshStandardMaterial({ color: 0xd4141a, roughness: 0.5, metalness: 0.05 }),
      glove: new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.6 }),
      helmet: new THREE.MeshPhysicalMaterial({ color: 0x0b2fbe, roughness: 0.2, metalness: 0.2, clearcoat: 1 }),
      visor: new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.08, metalness: 0.9 }),
    };
    // subsurface scattering tiruan: cat motor & material pembalap
    addSubsurfaceScattering(mats.fairing, 0.3, [0.85, 0.3, 0.18], 0.18);
    addSubsurfaceScattering(mats.blue, 0.3, [0.4, 0.45, 0.9], 0.12);
    addSubsurfaceScattering(mats.white, 0.3, [0.9, 0.85, 0.75], 0.12);
    addSubsurfaceScattering(mats.red, 0.3, [0.9, 0.25, 0.15], 0.18);
    addSubsurfaceScattering(mats.suit, 0.5, [0.85, 0.5, 0.4], 0.25);
    addSubsurfaceScattering(mats.suitBlue, 0.5, [0.45, 0.5, 0.9], 0.18);
    addSubsurfaceScattering(mats.boot, 0.45, [0.85, 0.35, 0.25], 0.2);
    addSubsurfaceScattering(mats.glove, 0.45, [0.7, 0.45, 0.35], 0.18);
    this.discMat = new THREE.MeshStandardMaterial({
      color: 0x4a4d52,
      roughness: 0.4,
      metalness: 0.9,
      emissive: 0xff3a05,
      emissiveIntensity: 0,
    });
    this.tailLight = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff1010, emissiveIntensity: 1.2 });

    this.root.add(this.leanGroup);
    this.leanGroup.add(this.chassis);

    // ================= RODA =================
    const makeWheel = (radius: number, width: number, discR: number, discX: number[]) => {
      const g = new THREE.Group();
      const hw = width / 2;
      const rimR = 0.215;
      const t = radius - rimR;
      const prof = [
        [rimR, -hw * 0.8],
        [rimR + t * 0.35, -hw],
        [rimR + t * 0.72, -hw * 0.95],
        [radius - 0.008, -hw * 0.6],
        [radius, -hw * 0.2],
        [radius, hw * 0.2],
        [radius - 0.008, hw * 0.6],
        [rimR + t * 0.72, hw * 0.95],
        [rimR + t * 0.35, hw],
        [rimR, hw * 0.8],
      ].map(([r, y]) => new THREE.Vector2(r, y));
      g.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 40).rotateZ(Math.PI / 2), mats.tire));
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, width * 0.78, 28, 1, true).rotateZ(Math.PI / 2), mats.rim));
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, width * 0.95, 12).rotateZ(Math.PI / 2), mats.metal));
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.04, rimR - 0.03, 0.032), mats.rim);
        const r = (rimR + 0.05) / 2;
        sp.position.set(0, Math.cos(a) * r, Math.sin(a) * r);
        sp.rotation.x = a;
        g.add(sp);
      }
      for (const sx of [-1, 1]) {
        const lip = new THREE.Mesh(new THREE.TorusGeometry(rimR - 0.004, 0.009, 6, 32).rotateY(Math.PI / 2), mats.red);
        lip.position.x = sx * width * 0.39;
        g.add(lip);
      }
      for (const dx of discX) {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(discR, discR, 0.006, 30).rotateZ(Math.PI / 2), this.discMat);
        disc.position.x = dx;
        g.add(disc);
        const carrier = new THREE.Mesh(new THREE.CylinderGeometry(discR * 0.55, discR * 0.55, 0.012, 18).rotateZ(Math.PI / 2), mats.gold);
        carrier.position.x = dx;
        g.add(carrier);
      }
      return g;
    };

    // roda belakang (tetap di tanah, di bawah leanGroup)
    this.rearSpin.position.set(0, WHEEL_R_REAR, -0.72);
    this.rearSpin.add(makeWheel(WHEEL_R_REAR, 0.2, 0.11, [-0.115]));
    this.leanGroup.add(this.rearSpin);

    // swingarm + shock belakang
    for (const sx of [-1, 1]) {
      this.leanGroup.add(tube(V(sx * 0.115, 0.37, -0.1), V(sx * 0.125, WHEEL_R_REAR, -0.72), 0.036, 0.03, mats.engine, 8));
    }
    this.leanGroup.add(tube(V(0, 0.63, -0.17), V(0, 0.37, -0.4), 0.035, 0.035, mats.gold, 10));
    this.leanGroup.add(tube(V(0.13, 0.33, -0.72), V(-0.13, 0.33, -0.72), 0.018, 0.018, mats.metal, 8));
    // hugger belakang
    const hug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.35, 0.19, 16, 1, true, (25 * Math.PI) / 180, (95 * Math.PI) / 180).rotateZ(Math.PI / 2),
      mats.carbon,
    );
    hug.material.side = THREE.DoubleSide;
    hug.position.set(0, WHEEL_R_REAR, -0.72);
    this.leanGroup.add(hug);

    // ================= GARPU DEPAN + RODA DEPAN (berputar saat steer) =================
    const HEAD = V(0, 0.99, 0.44);
    const RAKE = Math.atan2(0.29, 0.69);
    const steerGroup = new THREE.Group();
    steerGroup.position.copy(HEAD);
    steerGroup.rotation.x = -RAKE;
    steerGroup.add(this.steerPivot);
    const content = new THREE.Group();
    content.rotation.x = RAKE;
    content.position.copy(HEAD).negate();
    this.steerPivot.add(content);
    this.leanGroup.add(steerGroup);

    this.frontSpin.position.set(0, WHEEL_R_FRONT, 0.73);
    this.frontSpin.add(makeWheel(WHEEL_R_FRONT, 0.125, 0.16, [0.078, -0.078]));
    content.add(this.frontSpin);
    for (const sx of [-1, 1]) {
      content.add(tube(V(sx * 0.108, 0.3, 0.73), V(sx * 0.108, 0.62, 0.595), 0.03, 0.028, mats.dark, 10));
      content.add(tube(V(sx * 0.108, 0.6, 0.603), V(sx * 0.108, 0.99, 0.44), 0.024, 0.024, mats.gold, 10));
      // kaliper rem
      content.add(box(0.03, 0.07, 0.09, mats.metal, sx * 0.092, 0.34, 0.6));
      // stang clip-on + grip + tuas
      content.add(tube(V(sx * 0.1, 0.985, 0.45), V(sx * 0.33, 0.985, 0.36), 0.016, 0.016, mats.metal, 8));
      content.add(tube(V(sx * 0.24, 0.988, 0.397), V(sx * 0.345, 0.988, 0.352), 0.021, 0.021, mats.dark, 8));
      content.add(tube(V(sx * 0.2, 0.99, 0.43), V(sx * 0.33, 0.985, 0.425), 0.006, 0.005, mats.metal, 6));
    }
    content.add(tube(V(-0.12, 0.3, 0.73), V(0.12, 0.3, 0.73), 0.016, 0.016, mats.metal, 8));
    content.add(box(0.27, 0.035, 0.09, mats.dark, 0, 0.975, 0.45));
    content.add(box(0.25, 0.03, 0.07, mats.dark, 0, 0.86, 0.5));
    // spakbor depan
    const fender = new THREE.Mesh(
      new THREE.CylinderGeometry(0.33, 0.33, 0.15, 18, 1, true, (35 * Math.PI) / 180, (135 * Math.PI) / 180).rotateZ(Math.PI / 2),
      mats.blue,
    );
    fender.material.side = THREE.DoubleSide;
    fender.position.set(0, WHEEL_R_FRONT, 0.73);
    content.add(fender);

    // ================= BODI (chassis) =================
    const ch = this.chassis;
    // fairing utama
    ch.add(
      new THREE.Mesh(
        loft([
          { z: -0.05, y: 0.62, w: 0.17, ht: 0.24, hb: 0.28, e: 2.8 },
          { z: 0.1, y: 0.6, w: 0.25, ht: 0.29, hb: 0.33, e: 2.8 },
          { z: 0.3, y: 0.6, w: 0.265, ht: 0.31, hb: 0.34, e: 2.8 },
          { z: 0.42, y: 0.66, w: 0.26, ht: 0.26, hb: 0.22, e: 2.8 },
          { z: 0.52, y: 0.75, w: 0.24, ht: 0.18, hb: 0.11, e: 2.6 },
          { z: 0.7, y: 0.77, w: 0.2, ht: 0.14, hb: 0.12, e: 2.5 },
          { z: 0.88, y: 0.78, w: 0.14, ht: 0.09, hb: 0.1, e: 2.3 },
          { z: 1.0, y: 0.77, w: 0.06, ht: 0.04, hb: 0.05, e: 2.1 },
          { z: 1.04, y: 0.76, w: 0.015, ht: 0.012, hb: 0.015, e: 2 },
        ]),
        mats.fairing,
      ),
    );
    // tangki + jok + buntut
    ch.add(
      new THREE.Mesh(
        loft([
          { z: -1.1, y: 0.965, w: 0.02, ht: 0.015, hb: 0.015, e: 2 },
          { z: -1.0, y: 0.96, w: 0.07, ht: 0.035, hb: 0.035, e: 2.4 },
          { z: -0.8, y: 0.93, w: 0.12, ht: 0.05, hb: 0.06, e: 2.6 },
          { z: -0.6, y: 0.875, w: 0.145, ht: 0.055, hb: 0.07, e: 2.8 },
          { z: -0.45, y: 0.835, w: 0.15, ht: 0.045, hb: 0.06, e: 3 },
          { z: -0.25, y: 0.84, w: 0.155, ht: 0.05, hb: 0.08, e: 3 },
          { z: -0.1, y: 0.9, w: 0.2, ht: 0.085, hb: 0.13, e: 2.8 },
          { z: 0.1, y: 0.93, w: 0.215, ht: 0.1, hb: 0.15, e: 2.8 },
          { z: 0.3, y: 0.93, w: 0.18, ht: 0.085, hb: 0.12, e: 2.6 },
          { z: 0.42, y: 0.92, w: 0.1, ht: 0.04, hb: 0.06, e: 2.4 },
        ]),
        mats.blue,
      ),
    );
    // aksen putih di tangki & buntut
    ch.add(box(0.02, 0.05, 0.34, mats.white, 0.2, 0.94, 0.1));
    ch.add(box(0.02, 0.05, 0.34, mats.white, -0.2, 0.94, 0.1));
    ch.add(box(0.235, 0.012, 0.3, mats.red, 0, 0.955, -0.85));
    // jok
    ch.add(box(0.25, 0.03, 0.3, mats.dark, 0, 0.882, -0.36));
    // belly pan
    ch.add(
      new THREE.Mesh(
        loft([
          { z: -0.34, y: 0.27, w: 0.07, ht: 0.03, hb: 0.03 },
          { z: -0.15, y: 0.245, w: 0.16, ht: 0.06, hb: 0.05 },
          { z: 0.2, y: 0.245, w: 0.19, ht: 0.06, hb: 0.05 },
          { z: 0.4, y: 0.275, w: 0.11, ht: 0.04, hb: 0.04 },
        ]),
        mats.carbon,
      ),
    );
    // mesin
    ch.add(box(0.33, 0.32, 0.46, mats.engine, 0, 0.45, 0.02));
    ch.add(box(0.22, 0.09, 0.32, mats.dark, 0, 0.27, 0.02));
    ch.add(box(0.3, 0.28, 0.03, mats.dark, 0, 0.5, 0.37));
    for (let k = 0; k < 4; k++) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 10), mats.metal);
      cyl.position.set(0, 0.64, -0.04 + k * 0.1);
      cyl.rotation.x = 0.35;
      ch.add(cyl);
    }
    const clutch = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 18).rotateZ(Math.PI / 2), mats.engine);
    clutch.position.set(-0.175, 0.43, -0.1);
    ch.add(clutch);
    const alt = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 18).rotateZ(Math.PI / 2), mats.engine);
    alt.position.set(0.175, 0.45, 0.06);
    ch.add(alt);
    // knalpot (sisi kanan)
    ch.add(tube(V(-0.12, 0.34, -0.02), V(-0.185, 0.36, -0.32), 0.03, 0.035, mats.exhaust, 10));
    ch.add(tube(V(-0.185, 0.36, -0.32), V(-0.2, 0.47, -0.74), 0.058, 0.05, mats.exhaust, 12));
    ch.add(tube(V(-0.2, 0.47, -0.735), V(-0.2, 0.475, -0.75), 0.04, 0.04, mats.dark, 12));
    // winglet aero
    for (const sx of [-1, 1]) {
      const w = box(0.11, 0.012, 0.17, mats.carbon, sx * 0.255, 0.74, 0.72);
      w.rotation.z = -sx * 0.25;
      ch.add(w);
      ch.add(box(0.012, 0.06, 0.15, mats.carbon, sx * 0.3, 0.715, 0.72));
    }
    // windshield
    {
      const pos: number[] = [];
      const idx: number[] = [];
      const nu = 10;
      const nv = 8;
      for (let j = 0; j <= nv; j++) {
        const v = j / nv;
        for (let i = 0; i <= nu; i++) {
          const u = (i / nu) * 2 - 1;
          const w = 0.115 + 0.075 * v;
          pos.push(w * u, 0.885 + 0.25 * v - 0.06 * u * u, 0.94 - 0.46 * v - 0.06 * u * u);
        }
      }
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const a = j * (nu + 1) + i;
          idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const ws = new THREE.Mesh(g, mats.glass);
      ws.renderOrder = 2;
      ch.add(ws);
    }
    // lampu belakang
    ch.add(box(0.05, 0.025, 0.02, this.tailLight, 0, 0.955, -1.09));

    // ================= PEMBALAP =================
    this.chassis.add(this.rider);
    const torso = this.torso;
    torso.position.copy(this.pelvis);
    this.rider.add(torso);
    const spine = tube(V(0, 0, 0), V(0, 0.165, 0.46), 0.135, 0.15, mats.suit, 14);
    spine.scale.set(1.2, 1, 1);
    torso.add(spine);
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), mats.suitBlue);
    hips.scale.set(1.15, 0.85, 1.1);
    torso.add(hips);
    const hump = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), mats.suitBlue);
    hump.scale.set(0.95, 0.6, 1.7);
    hump.position.set(0, 0.2, 0.28);
    hump.rotation.x = -0.35;
    torso.add(hump);
    for (const sx of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), mats.suitBlue);
      sh.position.set(sx * 0.19, 0.155, 0.44);
      torso.add(sh);
    }
    // kepala
    this.head.position.set(0, 0.25, 0.66);
    torso.add(this.head);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 14), mats.helmet);
    helmet.scale.set(1, 1.04, 1.18);
    this.head.add(helmet);
    const visor = new THREE.Mesh(
      new THREE.SphereGeometry(0.139, 16, 8, Math.PI / 2 - 0.95, 1.9, 1.0, 0.62),
      mats.visor,
    );
    visor.scale.set(1, 1.04, 1.18);
    this.head.add(visor);
    const stripe = new THREE.Mesh(new THREE.SphereGeometry(0.137, 12, 10, Math.PI / 2 - 0.16, 0.32, 0.1, 1.5), mats.white);
    stripe.scale.set(1, 1.04, 1.18);
    this.head.add(stripe);

    const limb = (r1: number, r2: number, mat: THREE.Material) =>
      new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, 1, 10), mat);
    const joint = (r: number, mat: THREE.Material) => new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
    const L = this.limbs = {
      upperArmL: limb(0.05, 0.055, mats.suitBlue),
      upperArmR: limb(0.05, 0.055, mats.suitBlue),
      foreArmL: limb(0.038, 0.048, mats.suit),
      foreArmR: limb(0.038, 0.048, mats.suit),
      thighL: limb(0.062, 0.085, mats.suitBlue),
      thighR: limb(0.062, 0.085, mats.suitBlue),
      shinL: limb(0.046, 0.06, mats.boot),
      shinR: limb(0.046, 0.06, mats.boot),
      elbowL: joint(0.052, mats.suitBlue),
      elbowR: joint(0.052, mats.suitBlue),
      kneeL: joint(0.068, mats.suitBlue),
      kneeR: joint(0.068, mats.suitBlue),
    };
    for (const m of Object.values(L)) this.rider.add(m);
    for (const [p, sx] of [
      [this.handL, 1],
      [this.handR, -1],
    ] as [THREE.Vector3, number][]) {
      const glove = joint(0.048, mats.glove);
      glove.position.copy(p);
      this.rider.add(glove);
      const boot = box(0.09, 0.085, 0.27, mats.boot, p.x * sx, p.y - 0.02, p.z + 0.07);
      this.rider.add(boot);
      // disimpan agar bisa digeser mengikuti posisi tangan model Ducati setelah glTF dimuat
      if (sx > 0) {
        this.gloveL = glove;
        this.bootL = boot;
      } else {
        this.gloveR = glove;
        this.bootR = boot;
      }
      // footpeg
      this.chassis.add(tube(V(sx * 0.13, 0.44, -0.3), V(sx * 0.24, 0.44, -0.3), 0.014, 0.014, mats.metal, 6));
    }

    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
      }
    });
    // tandai semua mesh motor prosedural (bukan pembalap) agar bisa disembunyikan
    // saat model Ducati berhasil dimuat
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      let p: THREE.Object3D | null = m;
      while (p && p !== this.rider && p !== this.root) p = p.parent;
      if (p !== this.rider) m.userData.proceduralBike = true;
    });
    this.loadDucati();
  }

  /** Muat model Ducati dari public/models/ducati.gltf (fallback dev: bahan 3d/motor/ducati/). */
  private loadDucati() {
    // di luar browser (mis. scripts/test-build.ts) lewati: tidak ada fetch/URL relatif
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const proto = window.location?.protocol;
    if (proto !== 'http:' && proto !== 'https:') return;
    const base = import.meta.env?.BASE_URL ?? '/';
    const urls = [`${base}models/ducati.gltf`, `${base}bahan%203d/motor/ducati/ducati.gltf`];
    const loader = new GLTFLoader();
    let attempt = 0;
    const tryLoad = () => {
      if (attempt >= urls.length) {
        console.warn(
          '[BikeModel] Model Ducati di public/models/ducati.gltf gagal dimuat — ' +
            'pastikan public/models/chassis104.bin (buffer eksternal glTF) ikut tersedia. ' +
            'Motor prosedural tetap dipakai.',
        );
        return;
      }
      const url = urls[attempt++];
      try {
        loader.load(
          url,
          (gltf) => {
            if (!this.setupDucati(gltf.scene)) tryLoad();
          },
          undefined,
          () => tryLoad(),
        );
      } catch {
        tryLoad();
      }
    };
    tryLoad();
  }

  /** Pasang model glTF Ducati: orientasi, material, bone roda/setir, dan posisi pembalap. */
  private setupDucati(sceneRoot: THREE.Object3D): boolean {
    // validasi isi buffer: jika .bin tidak ada/salah, beberapa server membalas HTML/404
    // dan loader bisa menghasilkan geometri kosong — tolak dan pakai motor prosedural
    sceneRoot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(sceneRoot);
    const size = box.getSize(new THREE.Vector3());
    if (!Number.isFinite(size.x + size.y + size.z) || size.x < 0.5 || size.y < 0.3 || size.z < 0.1) {
      console.warn('[BikeModel] Data model Ducati tidak valid (chassis104.bin kosong/salah) — motor prosedural tetap dipakai.');
      return false;
    }
    this.applyDucatiMaterials(sceneRoot);
    sceneRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false; // skinned mesh: bounding sphere dari bind pose bisa meleset
    });

    // glTF: depan = +X, samping = +Z. Game: depan = +Z, kiri motor = +X.
    // Rotasi -90° terhadap sumbu Y memetakan keduanya (X glTF → Z game, Z glTF → -X game).
    const holder = new THREE.Group();
    holder.rotation.y = -Math.PI / 2;
    holder.add(sceneRoot);
    this.chassis.add(holder);

    // bone roda & setir (nama dari hierarki tulang model): simpan quaternion bind-pose-nya
    const bind = (name: string, field: THREE.Object3D | null, quat: THREE.Quaternion) => {
      const bone = sceneRoot.getObjectByName(name);
      if (bone) quat.copy(bone.quaternion);
      return bone ?? field;
    };
    this.frontWheelBone = bind('BONE_F_VIS_WHEEL', this.frontWheelBone, this.frontWheelBind);
    this.rearWheelBone = bind('BONE_B_VIS_WHEEL', this.rearWheelBone, this.rearWheelBind);
    this.steerBone = bind('BONE_HANDLE', this.steerBone, this.steerBind);

    // sembunyikan motor prosedural (pembalap tetap tampil)
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.proceduralBike) m.visible = false;
    });

    // sesuaikan titik pegang kaki/tangan pembalap ke soket model Ducati
    // (SOCKET_L/R_HANDLE_POSE ≈ (±0,29; 0,95; 0,28), SOCKET_L/R_FOOT ≈ (±0,22; 0,56; -0,32)
    // dalam koordinat game, SOCKET_RIDER di z ≈ -0,31)
    const newHandL = new THREE.Vector3(0.29, 0.95, 0.28);
    const newHandR = new THREE.Vector3(-0.29, 0.95, 0.28);
    const dL = newHandL.clone().sub(this.handL);
    const dR = newHandR.clone().sub(this.handR);
    this.handL.copy(newHandL);
    this.handR.copy(newHandR);
    this.footL.set(0.22, 0.565, -0.325);
    this.footR.set(-0.23, 0.565, -0.325);
    this.pelvis.set(0, 0.955, -0.33);
    if (this.gloveL) this.gloveL.position.copy(this.handL);
    if (this.gloveR) this.gloveR.position.copy(this.handR);
    if (this.bootL) this.bootL.position.add(dL);
    if (this.bootR) this.bootR.position.add(dR);
    return true;
  }

  /**
   * Material hasil export UE Viewer masih berupa warna placeholder per-slot
   * (ban putih, kaca hijau, dsb) karena teksturnya tidak ikut terekspor.
   * Ganti berdasarkan nama material glTF dengan PBR realistis.
   */
  private applyDucatiMaterials(root: THREE.Object3D) {
    const paint = (color: number, roughness = 0.32) =>
      new THREE.MeshPhysicalMaterial({ color, metalness: 0.25, roughness, clearcoat: 1, clearcoatRoughness: 0.08 });
    // texture diffuse utama livery (atlas 4096² dari export model); dilewati di luar
    // browser sehingga tes Node tetap memakai warna flat
    let liveryMap: THREE.Texture | null = null;
    try {
      if (typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
        const base = import.meta.env?.BASE_URL ?? '/';
        const tex = new THREE.TextureLoader().load(`${base}models/textures/livery001_d.png`);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.flipY = false; // konvensi UV glTF
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = 8;
        liveryMap = tex;
      }
    } catch {
      liveryMap = null;
    }
    const std = (color: number, roughness: number, metalness: number) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness });
    // detail permukaan prosedural: roughness map khusus kelas material (nilai absolut
    // di dalam texture, material.roughness = 1) + normal map dari noise tileable
    const noiseMaps = makeProceduralNoiseMaps();
    const roughLivery = makeRoughnessTexture(0.34, 0.1, 41);
    const roughTyre = makeRoughnessTexture(0.92, 0.07, 42);
    const roughCarbon = makeRoughnessTexture(0.52, 0.12, 43);
    const roughMetal = makeRoughnessTexture(0.38, 0.15, 44);
    const detail = <T extends THREE.MeshStandardMaterial>(
      mat: T,
      repeat: number,
      normalScale: number,
      rough: THREE.DataTexture,
    ): T => {
      mat.roughness = 1;
      mat.roughnessMap = cloneNoiseTexture(rough, repeat, repeat);
      mat.normalMap = cloneNoiseTexture(noiseMaps.normal, repeat, repeat);
      mat.normalScale.set(normalScale, normalScale);
      return mat;
    };
    const rules: { test: string; mat: THREE.Material }[] = [
      { test: 'innerglass', mat: std(0x0a0d12, 0.18, 0.2) },
      {
        test: 'glass',
        mat: new THREE.MeshPhysicalMaterial({
          color: 0x8fa8b8,
          transparent: true,
          opacity: 0.32,
          roughness: 0.06,
          metalness: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      },
      { test: 'tyre', mat: detail(std(0x111111, 0.95, 0), 28, 0.55, roughTyre) },
      {
        test: 'livery',
        // dengan texture: warna murni dari atlas; tanpa texture: merah Ducati flat
        mat: detail(
          addSubsurfaceScattering(
            liveryMap
              ? new THREE.MeshPhysicalMaterial({ map: liveryMap, metalness: 0.2, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 })
              : paint(0xc8000a),
            0.3,
            [0.88, 0.28, 0.16],
            0.18,
          ),
          24,
          0.18,
          roughLivery,
        ),
      },
      { test: 'cockpit', mat: detail(std(0x17181c, 0.55, 0.3), 16, 0.3, roughCarbon) },
      {
        test: 'light',
        mat: new THREE.MeshStandardMaterial({ color: 0xf5f7ff, roughness: 0.25, emissive: 0xffffff, emissiveIntensity: 0.35 }),
      },
      { test: 'brake', mat: detail(std(0x9aa0a8, 0.35, 1), 16, 0.35, roughMetal) },
      { test: 'rim', mat: detail(std(0x15161a, 0.35, 0.75), 16, 0.3, roughMetal) },
      { test: 'chain', mat: detail(std(0x555a60, 0.4, 1), 16, 0.35, roughMetal) },
      { test: 'gauge', mat: std(0x05070a, 0.12, 0.3) },
      { test: 'mechanic', mat: detail(std(0x0a0a0b, 0.6, 0.5), 16, 0.35, roughCarbon) }, // texture mechanics belum ada: sementara full hitam
    ];
    const fallback = detail(std(0x8a8f98, 0.5, 0.4), 16, 0.3, roughMetal);
    const replace = (m: THREE.Material): THREE.Material => {
      const name = m.name.toLowerCase();
      for (const r of rules) if (name.includes(r.test)) return r.mat;
      return fallback;
    };
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(replace) : replace(mesh.material);
    });
  }

  setRiderVisible(v: boolean) {
    this.rider.visible = v;
  }

  private place(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    _d.copy(b).sub(a);
    const len = _d.length() || 1e-4;
    mesh.position.copy(a).addScaledVector(_d, 0.5);
    mesh.quaternion.setFromUnitVectors(Y_AXIS, _d.divideScalar(len));
    mesh.scale.set(1, len, 1);
  }

  /** IK dua tulang: cari posisi sendi tengah. */
  private ik(root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3) {
    _v.copy(target).sub(root);
    const d = Math.min(_v.length(), l1 + l2 - 0.002);
    _v.normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    _p.copy(pole).addScaledVector(_v, -pole.dot(_v)).normalize();
    out.copy(root).addScaledVector(_v, a).addScaledVector(_p, h);
  }

  update(dt: number, s: BikeVisualState) {
    this.root.position.set(s.x, 0, s.z);
    this.root.rotation.y = s.yaw;
    this.leanGroup.rotation.z = s.lean;
    this.chassis.rotation.x = s.pitch;
    this.chassis.position.y = s.heave;
    this.frontSpin.rotation.x = s.wheelAngleF;
    this.rearSpin.rotation.x = s.wheelAngleR;
    this.steerPivot.rotation.y = s.steerAngle;
    // model Ducati: putar bone roda (poros = sumbu Z lokal bone, tanda negatif agar
    // bagian atas ban bergerak ke depan +X glTF) dan belokkan BONE_HANDLE pada
    // sumbu garpu (sumbu Y lokal bone) mengikuti sudut setir
    if (this.frontWheelBone) {
      _q.setFromAxisAngle(Z_AXIS, -s.wheelAngleF);
      this.frontWheelBone.quaternion.copy(this.frontWheelBind).multiply(_q);
    }
    if (this.rearWheelBone) {
      _q.setFromAxisAngle(Z_AXIS, -s.wheelAngleR);
      this.rearWheelBone.quaternion.copy(this.rearWheelBind).multiply(_q);
    }
    if (this.steerBone) {
      _q.setFromAxisAngle(Y_AXIS, s.steerAngle);
      this.steerBone.quaternion.copy(this.steerBind).multiply(_q);
    }
    this.discMat.emissiveIntensity = s.brakeHeat * 3;
    this.tailLight.emissiveIntensity = 1.0 + s.brake * 3;

    // pembalap: bergeser ke dalam tikungan, badan lebih tegak dari motor, kepala tetap rata
    const lean = s.lean;
    const k = 1 - Math.exp(-dt * 9);
    this.bodyShift += (-lean * 0.13 - this.bodyShift) * k;
    const t = this.torso;
    t.position.set(this.pelvis.x + this.bodyShift, this.pelvis.y - Math.abs(lean) * 0.012, this.pelvis.z);
    t.rotation.set(-s.brake * 0.1 + s.throttle * 0.03, -lean * 0.1, -lean * 0.28);
    t.updateMatrix();
    this.head.rotation.set(s.brake * 0.06, -lean * 0.28, -lean * 0.45);
    this.sL.copy(this.shoulderL).applyMatrix4(t.matrix);
    this.sR.copy(this.shoulderR).applyMatrix4(t.matrix);
    this.hL.copy(this.hipL).applyMatrix4(t.matrix);
    this.hR.copy(this.hipR).applyMatrix4(t.matrix);
    const L = this.limbs;
    // siku turun ke bawah; lutut menempel di tangki, lutut dalam membuka saat menikung
    const inL = Math.max(0, -lean);
    const inR = Math.max(0, lean);
    this.ik(this.sL, this.handL, 0.3, 0.29, _d.set(0.35, -1.0, -0.3), this.eL);
    this.ik(this.sR, this.handR, 0.3, 0.29, _d.set(-0.35, -1.0, -0.3), this.eR);
    this.ik(this.hL, this.footL, 0.43, 0.43, _d.set(0.35 + inL * 0.9, 0.35, 1.0), this.kL);
    this.ik(this.hR, this.footR, 0.43, 0.43, _d.set(-0.35 - inR * 0.9, 0.35, 1.0), this.kR);
    this.place(L.upperArmL, this.sL, this.eL);
    this.place(L.upperArmR, this.sR, this.eR);
    this.place(L.foreArmL, this.eL, this.handL);
    this.place(L.foreArmR, this.eR, this.handR);
    this.place(L.thighL, this.hL, this.kL);
    this.place(L.thighR, this.hR, this.kR);
    this.place(L.shinL, this.kL, this.footL);
    this.place(L.shinR, this.kR, this.footR);
    L.elbowL.position.copy(this.eL);
    L.elbowR.position.copy(this.eR);
    L.kneeL.position.copy(this.kL);
    L.kneeR.position.copy(this.kR);
  }
}
