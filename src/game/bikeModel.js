import * as THREE from 'three';
import { SURFACE } from './track.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { loadMotoGPAsset } from './motogpModels.js';
import { loadKalexAsset } from './kalexModel.js';
import { loadHondaAsset } from './hondaModel.js';
import { loadRiderAssets as loadRiderAssetModels } from './riderAssets.js';
import { sampleLeaningReposition } from './leaningAnimation.js';
import { RiderPaint, findRider } from './riders.js';
import { classPoseOffset, cornerExitTuckFactor, cornerSeatGap, cornerSeatTransfer, exitArmCounterRoll, legWavePhases, offTrackFootStep, seatButtDrop, seatHipCorrection, startRightFootLift, stepCornerHang, stepExitCounterRotation, stepLegWavePose, stepWheelieBalance, stepWheelieHead, stepWheelieRecovery, throttleTwist, uprightBrakeWeight, wheelieGripReach, wheelieStandingPose, wheelieStance } from './riderPose.js';
import { applyRiderVisibility } from './riderVisibility.js';
import { wheelieSteerCorrection } from './wheelieSteer.js';
import { stepVisualLean, stepVisualSteer } from './steerPresentation.js';
import { syncRollPose } from './bikeRollPose.js';
import { MENU_STAGE } from './menuStage.js';
import { selectHelmetContactHeight, softenTopSurface } from './topSurface.js';

/**
 * Motor pabrikan MotoGP / Kalex Moto2 / Honda Moto3 + rider dari glTF di "bahan 3d",
 * dengan fallback prosedural hanya di menu saat aset belum siap;
 * Time Attack dan Quick Race menunggu whenReady() sebelum membuka trek/grid.
 * Ruang lokal: +z depan, +y atas, sisi kanan motor = -x. Satuan meter.
 */

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const { lerp, clamp, damp } = THREE.MathUtils;

const REAR = { z: -0.7, y: 0.335, r: 0.335, w: 0.1 };
const FRONT = { z: 0.74, y: 0.3, r: 0.3, w: 0.062 };
const WHEELBASE = FRONT.z - REAR.z;
const TYRE_CROWN = 0.1;

const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/**
 * Pose tuck (menunduk penuh di trek lurus), ditambahkan di atas pose dasar sebanding pose.tuck.
 * Referensi: pembalap MotoGP di lintasan lurus, bokong mundur ke punuk jok, dada rebah
 * di atas tangki dan dagu helm menempel di tangki tepat di belakang windscreen.
 * Kontak dada/dagu dengan tangki dijaga oleh solver di riderAssets.js (tidak menembus).
 */
export const TUCK_POSE = {
  hipBack: 0.045, // m, pinggul mundur di jok
  hipLift: -0.008, // m, pinggul turun menekan jok saat tuck
  torsoPitch: 0.09, // rad, badan rebah ke depan dari pinggul
  spineFlex: 0.45, // lengkung tulang belakang tambahan
  headPitch: 0.5, // rad, helm menunduk, dagu turun ke tangki
  // Nilai di atas sengaja sedikit "terlalu dalam" (beberapa mm); solver kontak lalu
  // mengangkat dada & helm tepat di margin ini sehingga terlihat menempel tanpa menembus.
  contactMargin: 0.005, // m, celah minimum dada/helm ke permukaan motor
  seatSink: 0.035, // m, pinggul diturunkan lagi (tuck & rem) agar suit terlihat menekan jok
  seatClearance: 0.004, // m, celah bokong ke jok; jangan sampai menembus kulit jok
};

/** Pengereman: badan bangun tegap, punggung lurus, bahu bertumpu pada lengan yang lurus. */
export const BRAKE_POSE = {
  torsoPitch: 0.4, // rad, dada terangkat dari tangki, tetap sedikit membungkuk
  spineFlex: 0.6, // punggung masih sedikit melengkung saat mengerem
  headPitch: 0.2, // kepala ikut tegak mengikuti badan
  hipLift: 0.006, // bokong tetap menekan jok, tidak terangkat
  hipForward: 0.025, // sedikit maju ke tangki, bukan meluncur ke depan
};

/**
 * Peta tinggi permukaan atas motor aset (ruang lokal `body`) untuk kontak dada & helm
 * pembalap: grid 1 cm, nilai = y tertinggi bodi/kaca pada kolom tersebut. Dilatasi 1 sel
 * menjaga titik di antara sel; upper envelope pada tepi tangki mencegah hentakan
 * saat probe dada berpindah dari panel samping yang rendah ke bagian atas tangki.
 */
export function buildTopSurface(assetRoot, body, include = () => true) {
  const CELL = 0.01;
  const X0 = -0.42;
  const Z0 = -0.85;
  const NX = 84;
  const NZ = 190;
  const Y_MIN = 0.62; // bagian bawah motor tidak relevan untuk dada/helm
  const raw = new Float32Array(NX * NZ).fill(-Infinity);
  // updateMatrixWorld (bukan updateWorldMatrix) juga menyegarkan bindMatrixInverse
  // SkinnedMesh mode attached, sehingga getVertexPosition() konsisten dengan matrixWorld.
  body.updateWorldMatrix(true, false);
  body.updateMatrixWorld(true);
  const toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const matrix = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const cellOf = (x, z) => {
    const i = Math.floor((x - X0) / CELL);
    const k = Math.floor((z - Z0) / CELL);
    return i < 0 || k < 0 || i >= NX || k >= NZ ? -1 : k * NX + i;
  };
  assetRoot.traverse((mesh) => {
    if (!mesh.isMesh || !include(mesh)) return;
    matrix.multiplyMatrices(toBody, mesh.matrixWorld);
    const count = mesh.geometry.attributes.position.count;
    const p = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(matrix);
      p[i * 3] = v.x;
      p[i * 3 + 1] = v.y;
      p[i * 3 + 2] = v.z;
      const c = v.y > Y_MIN ? cellOf(v.x, v.z) : -1;
      if (c >= 0 && v.y > raw[c]) raw[c] = v.y;
    }
    const index = mesh.geometry.index;
    const n = index ? index.count : count;
    for (let t = 0; t < n; t += 3) {
      const a = (index ? index.getX(t) : t) * 3;
      const b = (index ? index.getX(t + 1) : t + 1) * 3;
      const c = (index ? index.getX(t + 2) : t + 2) * 3;
      if (Math.max(p[a + 1], p[b + 1], p[c + 1]) < Y_MIN) continue;
      const i0 = Math.max(0, Math.floor((Math.min(p[a], p[b], p[c]) - X0) / CELL));
      const i1 = Math.min(NX - 1, Math.floor((Math.max(p[a], p[b], p[c]) - X0) / CELL));
      const k0 = Math.max(0, Math.floor((Math.min(p[a + 2], p[b + 2], p[c + 2]) - Z0) / CELL));
      const k1 = Math.min(NZ - 1, Math.floor((Math.max(p[a + 2], p[b + 2], p[c + 2]) - Z0) / CELL));
      if (i0 > i1 || k0 > k1) continue;
      const area = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a]);
      if (Math.abs(area) < 1e-12) continue;
      for (let k = k0; k <= k1; k++) {
        const z = Z0 + (k + 0.5) * CELL;
        for (let i = i0; i <= i1; i++) {
          const x = X0 + (i + 0.5) * CELL;
          const w0 = ((p[b] - x) * (p[c + 2] - z) - (p[b + 2] - z) * (p[c] - x)) / area;
          const w1 = ((p[c] - x) * (p[a + 2] - z) - (p[c + 2] - z) * (p[a] - x)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const y = w0 * p[a + 1] + w1 * p[b + 1] + w2 * p[c + 1];
          if (y > raw[k * NX + i]) raw[k * NX + i] = y;
        }
      }
    }
  });
  const top = new Float32Array(NX * NZ).fill(-Infinity);
  for (let k = 0; k < NZ; k++)
    for (let i = 0; i < NX; i++) {
      let h = -Infinity;
      for (let dk = -1; dk <= 1; dk++)
        for (let di = -1; di <= 1; di++) {
          const kk = k + dk;
          const ii = i + di;
          if (kk >= 0 && ii >= 0 && kk < NZ && ii < NX) h = Math.max(h, raw[kk * NX + ii]);
        }
      top[k * NX + i] = h;
    }
  const soft = softenTopSurface(top, NX, NZ, CELL);
  /**
   * Interpolasi bilinear tinggi permukaan pada (x, z) ruang body. Upper envelope
   * meratakan tepi tangki untuk dada; peta asli tetap konservatif (dilatasi 1 sel)
   * untuk helm yang tidak boleh "menabrak" permukaan semu di luar kaca.
   */
  const sample = (grid, x, z) => {
    if (cellOf(x, z) < 0) return -Infinity;
    const gx = (x - X0) / CELL - 0.5;
    const gz = (z - Z0) / CELL - 0.5;
    const i = Math.max(0, Math.min(NX - 2, Math.floor(gx)));
    const k = Math.max(0, Math.min(NZ - 2, Math.floor(gz)));
    const fx = Math.max(0, Math.min(1, gx - i));
    const fz = Math.max(0, Math.min(1, gz - k));
    const h00 = grid[k * NX + i];
    const h10 = grid[k * NX + i + 1];
    const h01 = grid[(k + 1) * NX + i];
    const h11 = grid[(k + 1) * NX + i + 1];
    const highest = Math.max(h00, h10, h01, h11);
    if (highest === -Infinity) return -Infinity;
    const f = (h) => (h === -Infinity ? highest : h);
    return lerp(lerp(f(h00), f(h10), fx), lerp(f(h01), f(h11), fx), fz);
  };
  const heightAt = (x, z) => sample(soft, x, z);
  heightAt.rawHeight = (x, z) => sample(top, x, z);
  // Titik tertinggi motor: probe di atasnya pasti tidak bersentuhan (dilewati solver).
  heightAt.maxHeight = top.reduce((a, b) => Math.max(a, b), -Infinity);
  return heightAt;
}

/**
 * Permukaan loft dari penampang super-ellipse sepanjang sumbu z.
 * Stasiun: [z, yTengah, setengahLebar, tinggiAtas, tinggiBawah, eksponen?]
 */
function loft(st, { seg = 20, rows = 24, a0 = 0, a1 = Math.PI * 2, cap = true, exp = 2.3 } = {}) {
  const pos = [];
  const uv = [];
  const idx = [];
  const at = (f) => {
    const p = f * (st.length - 1);
    const i = Math.min(st.length - 2, Math.floor(p));
    const t = p - i;
    const g = (q, k) => st[clamp(q, 0, st.length - 1)][k] ?? exp;
    return [0, 1, 2, 3, 4, 5].map((k) => cr(g(i - 1, k), g(i, k), g(i + 1, k), g(i + 2, k), t));
  };
  for (let r = 0; r <= rows; r++) {
    const [z, y, hw, up, dn, n] = at(r / rows);
    for (let s = 0; s <= seg; s++) {
      const a = a0 + ((a1 - a0) * s) / seg;
      const c = Math.cos(a);
      const q = Math.sin(a);
      const e = 2 / n;
      pos.push(
        Math.sign(c) * Math.abs(c) ** e * Math.max(0.001, hw),
        y + Math.sign(q) * Math.abs(q) ** e * Math.max(0.001, q >= 0 ? up : dn),
        z,
      );
      uv.push(s / seg, r / rows);
    }
  }
  const w = seg + 1;
  const flip = st[0][0] > st[st.length - 1][0];
  for (let r = 0; r < rows; r++)
    for (let s = 0; s < seg; s++) {
      const p = r * w + s;
      if (flip) idx.push(p, p + w, p + 1, p + 1, p + w, p + w + 1);
      else idx.push(p, p + 1, p + w, p + 1, p + w + 1, p + w);
    }
  if (cap && a1 - a0 > 6) {
    for (const r of [0, rows]) {
      const [z, y] = at(r / rows);
      const c = pos.length / 3;
      pos.push(0, y, z);
      uv.push(0.5, r / rows);
      for (let s = 0; s < seg; s++) {
        const p = r * w + s;
        if ((r === 0) === flip) idx.push(c, p, p + 1);
        else idx.push(c, p + 1, p);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // sambung normal pada jahitan a=0 / a=2pi
  if (a1 - a0 > 6) {
    const n = g.attributes.normal;
    for (let r = 0; r <= rows; r++) {
      const p = r * w;
      const q = p + seg;
      const v = V(n.getX(p) + n.getX(q), n.getY(p) + n.getY(q), n.getZ(p) + n.getZ(q)).normalize();
      n.setXYZ(p, v.x, v.y, v.z);
      n.setXYZ(q, v.x, v.y, v.z);
    }
  }
  return g;
}

/** UV proyeksi samping ke atlas livery, dengan sisi kiri/kanan terpisah. */
function liveryUv(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const L = TX.LIVERY;
  for (let i = 0; i < p.count; i += 3) {
    const right = p.getX(i) + p.getX(i + 1) + p.getX(i + 2) < 0;
    for (let k = i; k < i + 3; k++) {
      const u = (p.getZ(k) - L.z0) / (L.z1 - L.z0);
      const v = clamp((p.getY(k) - L.y0) / (L.y1 - L.y0), 0.004, 0.996);
      uv.setXY(k, right ? u : 1 - u, right ? 0.5 + v * 0.5 : v * 0.5);
    }
  }
  return g;
}

/** Pipa dengan radius bervariasi melewati titik-titik. */
function tube(points, radius, { rows = 14, seg = 9, sx = 1 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, rows, 1, seg, false);
  const p = g.attributes.position;
  const c = V(0, 0, 0);
  for (let r = 0; r <= rows; r++) {
    curve.getPointAt(r / rows, c);
    const rad = typeof radius === 'function' ? radius(r / rows) : radius;
    for (let s = 0; s <= seg; s++) {
      const i = r * (seg + 1) + s;
      p.setXYZ(i, c.x + (p.getX(i) - c.x) * rad * sx, c.y + (p.getY(i) - c.y) * rad, c.z + (p.getZ(i) - c.z) * rad);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** Anggota badan sepanjang +y dari 0 sampai len. prof: [t, rx, rz, offsetZ?] */
function limb(len, prof, seg = 12, rows = 12) {
  const st = prof.map(([t, rx, rz, oz = 0]) => [t * len, oz, rx, rz, rz, 2.15]);
  // loft berjalan di z; putar supaya sumbunya menjadi y (z -> y, y -> -z)
  return loft(st, { seg, rows }).rotateX(-Math.PI / 2);
}

const merge = (list) =>
  mergeGeometries(
    list.map((g) => {
      const q = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
      return q;
    }),
  );
const mirror = (fn) => [fn(1), fn(-1)];

function wheelParts(cfg, front) {
  const { r, w } = cfg;
  const pts = [];
  const rimR = front ? 0.218 : 0.222;
  for (let i = 0; i <= 18; i++) {
    const a = -Math.PI / 2 + (i / 18) * Math.PI;
    const c = Math.cos(a);
    pts.push(new THREE.Vector2(rimR + (r - rimR) * c ** (front ? 0.62 : 0.7), Math.sin(a) * w));
  }
  const tyre = new THREE.LatheGeometry(pts, 48).rotateZ(Math.PI / 2);
  const rim = [];
  const bw = w * 0.86;
  rim.push(
    new THREE.LatheGeometry(
      [
        [rimR + 0.006, -bw],
        [rimR - 0.012, -bw],
        [rimR - 0.024, -bw * 0.6],
        [rimR - 0.03, 0],
        [rimR - 0.024, bw * 0.6],
        [rimR - 0.012, bw],
        [rimR + 0.006, bw],
      ].map(([a, b]) => new THREE.Vector2(a, b)),
      40,
    ).rotateZ(Math.PI / 2),
  );
  rim.push(new THREE.CylinderGeometry(0.042, 0.042, w * 1.5, 16).rotateZ(Math.PI / 2));
  const n = 5;
  for (let i = 0; i < n; i++) {
    for (const e of [-1, 1]) {
      const len = rimR - 0.05;
      rim.push(
        new THREE.BoxGeometry(0.022, len, 0.02)
          .translate(0, len / 2 + 0.034, 0)
          .rotateZ(0)
          .rotateX((i / n) * Math.PI * 2 + e * 0.13),
      );
    }
  }
  return { tyre, rim: merge(rim) };
}

function discGeometry(rOut, rIn, x) {
  const ring = new THREE.LatheGeometry(
    [
      [rIn, -0.0035],
      [rOut, -0.0035],
      [rOut, 0.0035],
      [rIn, 0.0035],
      [rIn, -0.0035],
    ].map(([a, b]) => new THREE.Vector2(a, b)),
    40,
  );
  return ring.rotateZ(Math.PI / 2).translate(x, 0, 0);
}

const assetTopSurfaces = new Map();

export class BikeModel {
  constructor(rider = findRider()) {
    this.paint = new RiderPaint();
    this.root = new THREE.Group(); // posisi dunia + yaw
    this.lean = new THREE.Group(); // rebah
    this.body = new THREE.Group(); // wheelie/stoppie
    this.chassis = new THREE.Group(); // massa berpegas
    this.root.add(this.lean);
    this.lean.add(this.body);
    this.body.add(this.chassis);
    this.rider = new THREE.Group();
    this.chassis.add(this.rider);

    // Alpha 0 = penanda "motor" untuk pass motion blur, supaya motor tetap tajam.
    const mat = (o, Type = THREE.MeshStandardMaterial) => {
      const m = new Type(o);
      m.blending = THREE.NoBlending;
      m.opacity = 0;
      return m;
    };
    this.M = {
      livery: mat({ map: TX.liveryTexture(), roughness: 0.28, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08 }, THREE.MeshPhysicalMaterial),
      carbon: mat({ color: 0x14161a, roughness: 0.42, metalness: 0.2 }),
      black: mat({ color: 0x0b0c0f, roughness: 0.75 }),
      alloy: mat({ color: 0xa9adb3, roughness: 0.34, metalness: 0.95 }),
      engine: mat({ color: 0x4a4d53, roughness: 0.5, metalness: 0.75 }),
      titan: mat({ color: 0xb39a86, roughness: 0.28, metalness: 1 }),
      gold: mat({ color: 0xd09a3a, roughness: 0.3, metalness: 0.95 }),
      tyre: mat({ color: 0x17181a, roughness: 0.9 }),
      stripe: mat({ color: 0xffd21c, roughness: 0.8 }),
      rim: mat({ color: 0xff3d14, roughness: 0.4, metalness: 0.4 }),
      disc: mat({ color: 0x3a3c40, roughness: 0.5, metalness: 0.7 }),
      suit: mat({ map: TX.suitBackTexture(), roughness: 0.48 }),
      white: mat({ color: 0xf4f2ec, roughness: 0.5 }),
      hot: mat({ color: 0xff3d14, roughness: 0.5 }),
      helmet: mat({ map: TX.helmetTexture(), roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05 }, THREE.MeshPhysicalMaterial),
      visor: mat({ color: 0x0c1420, roughness: 0.06, metalness: 0.9 }),
      rain: mat({ color: 0x300404, emissive: 0xff1200, emissiveIntensity: 0.6 }),
    };
    this.M.screen = new THREE.MeshPhysicalMaterial({
      color: 0x1b2530,
      transparent: true,
      opacity: 0.38,
      roughness: 0.05,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (const k of ['upperArm', 'foreArm', 'thigh', 'shin']) this.M[k] = mat({ map: TX.limbTexture(k), roughness: 0.55 });
    // Lengan yang terlihat di kamera helm ikut warna suit rider pilihan pemain.
    for (const k of ['upperArm', 'foreArm']) this.paint.attach(this.M[k], 'suit');

    this.buildWheels();
    this.buildChassis();
    this.buildRider();
    this.root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = o.material !== this.M.screen;
        o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });
    this.M.contact = new THREE.MeshBasicMaterial({
      map: TX.contactShadow(FRONT.z, REAR.z), transparent: true, depthWrite: false,
    });
    this.contact = this.add(this.root, new THREE.PlaneGeometry(1.28, 2.56).rotateX(-Math.PI / 2), this.M.contact);
    this.contact.position.y = 0.013;
    this.motorAsset = null;
    this.motorSockets = null;
    this.classId = null;
    this.riderId = null;
    this.smoothPlayerPose = false; // motor AI & pemakaian BikeModel mandiri tetap mengikuti fisika persis
    this.presentationState = null;
    this.assetVersion = 0;
    this.assetError = false;
    this.ready = Promise.resolve();
    // Hanya motor pemain di menu menyimpan instans yang pernah dilihat. Tekstur dan
    // geometri sudah shared; menjaga skeleton/material terpasang membuat pilihan
    // rider sebelumnya muncul tanpa kloning dan unggah ulang ke GPU.
    this.cacheVariants = false;
    this.cachedAssets = new Map();
    this.groundY = 0; // tinggi permukaan di bawah motor (diatur Game per frame)
    this.torsoRelief = 0; // rad, badan diangkat utuh dari pinggul bila dada mengenai tangki
    this.offFoot = { time: 0, grace: 0, side: -1, down: false }; // kaki kanan turun di rumput/gravel
    this.footClock = 0; // dtk, sudah berapa lama motor melaju sejak start (untuk jeda kaki kanan)
    this.seatOffset = 0; // koreksi vertikal pinggul hasil kontak bokong-jok
    // Kontak dada/helm pembalap dengan permukaan atas motor aset (lihat buildTopSurface).
    this.topSurface = null;
    this.bodyInverse = new THREE.Matrix4();
    this.surfaceProbe = {
      margin: TUCK_POSE.contactMargin,
      toLocal: this.bodyInverse, // dunia -> ruang peta (lokal body), diperbarui tiap update
      toWorld: this.body.matrixWorld, // ruang peta -> dunia
      /** Dada menggunakan upper envelope agar punggung tidak tersentak di tepi tangki. */
      height: (x, z) => (this.topSurface ? this.topSurface(x, z) : -Infinity),
      // Peta asli tanpa envelope dada, untuk menentukan jarak siku ke mesh tangki.
      rawHeight: (x, z) => (this.topSurface?.rawHeight ? this.topSurface.rawHeight(x, z) : -Infinity),
      /** Helm Arai Moto2/Moto3 dan Pedro/KTM memakai peta asli, bukan windscreen semu. */
      helmetHeight: (x, z) => {
        const height = selectHelmetContactHeight(this.classId, this.topSurface, this.riderId);
        return height ? height(x, z) : -Infinity;
      },
      maxHeight: -Infinity,
    };
    // Peta motor prosedural sebagai fallback, diganti peta kelas yang aktif saat siap.
    try {
      const riderRoot = this.rider;
      this.topSurface = buildTopSurface(this.body, this.body, (mesh) => {
        for (let o = mesh; o; o = o.parent) if (o === riderRoot) return false;
        return true;
      });
      this.surfaceProbe.maxHeight = this.topSurface.maxHeight;
    } catch (error) {
      this.topSurface = null;
      console.error('Gagal membangun permukaan kontak motor procedural.', error);
    }
    this.proceduralTopSurface = this.topSurface;
    this.assetRider = null;
    this.riderContacts = null;
    this.firstPerson = false;
    this.disposed = false;
    this.lastState = null;
    // Motor procedural disembunyikan setelah aset siap; pembalap tetap dipakai.
    this.legacyMotorObjects = [
      // chassis adalah induk pembalap, jadi tidak boleh ikut disembunyikan.
      ...this.body.children.filter((o) => o !== this.chassis),
      ...this.chassis.children.filter((o) => o !== this.rider),
    ];
    this.pose = { hang: 0, hangVelocity: 0, hangTarget: 0, hangLean: 0, exitHang: 0,
      exitPickup: 0, exitPickupVelocity: 0, exitPickupTarget: 0,
      exitCounter: 0, exitCounterVelocity: 0, exitCounterTarget: 0, exitRotationLean: 0,
      upperHang: 0, upperVelocity: 0, upperHangTarget: 0,
      kneeHang: 0, kneeVelocity: 0, kneeHangTarget: 0,
      balance: 0, balanceVelocity: 0, balanceTarget: 0,
      brace: 0, braceVelocity: 0, braceTarget: 0, lastWheelie: 0,
      tuck: 0, brake: 0, look: 0, visualSteer: 0,
      visualLean: undefined, visualLeanVelocity: 0, visualLeanTarget: undefined,
      legWave: 0, legSide: 0, offFoot: 0, stand: 0, standVelocity: 0,
      headPitch: undefined, headPitchVelocity: 0 };
    this.reposition = { hipLift: 0, hipForeAft: 0, leftKnee: 0, rightKnee: 0 };
    this.presenting = false;
    this.presentClock = 0;
    this.standScratch = {
      hip: new THREE.Vector3(),
      torso: new THREE.Vector3(),
      euler: new THREE.Euler(),
      torsoQ: new THREE.Quaternion(),
      headQ: new THREE.Quaternion(),
      arms: [0, 1].map(() => ({
        shoulder: new THREE.Vector3(),
        wrist: new THREE.Vector3(),
        hand: new THREE.Vector3(),
        pole: new THREE.Vector3(),
      })),
      legs: [0, 1].map(() => ({
        ankle: new THREE.Vector3(),
        pole: new THREE.Vector3(),
        bootQuaternion: new THREE.Quaternion(),
      })),
    };
    // Animasi kaki kiri menginjak tuas gigi (waktu sejak perpindahan terakhir).
    this.gearKickT = 0;
    this.gearKickDir = 1;
    this.kv = V(0, 0, 0);
    this.update(0, { lean: 0, steer: 0, throttle: 0, brake: 0, speed: 0, suspF: 0, suspR: 0, wheelie: 0, wheelF: 0, wheelR: 0, yawRate: 0, legWave: 0, legSide: 0 });
    this.setRider(rider);
  }

  async loadMotor(rider, version) {
    const { classId } = rider;
    try {
      const asset = await (classId === 'motogp'
        ? loadMotoGPAsset(rider.bike)
        : (classId === 'moto2' ? loadKalexAsset() : loadHondaAsset()));
      if (this.disposed || version !== this.assetVersion) {
        asset.dispose(); // class diganti saat permintaan lama masih berjalan
        return;
      }
      // Pembalap procedural tetap dipakai; motor diganti aset kelas yang aktif.
      this.chassis.visible = true;
      this.rider.visible = true;
      for (const object of this.legacyMotorObjects) object.visible = false;
      this.screen.visible = false;
      this.paint.attach(asset.liveryMaterial, 'livery');
      this.body.add(asset.root);
      // Aset dimuat asinkron: warisi layer tambahan dari motor induk (kamera refleksi).
      asset.root.traverse((o) => { o.layers.mask |= this.root.layers.mask; });
      this.motorAsset = asset;
      this.motorSockets = asset.sockets;
      asset.pose(0, 0, 0);
      try {
        // Peta kontak bergantung pada rangka/tangki tiap pabrikan, bukan hanya kelas.
        const surfaceKey = rider.bike ?? classId;
        if (!assetTopSurfaces.has(surfaceKey)) assetTopSurfaces.set(surfaceKey, buildTopSurface(asset.root, this.body, (mesh) => mesh.visible));
        this.topSurface = assetTopSurfaces.get(surfaceKey);
        this.surfaceProbe.maxHeight = this.topSurface.maxHeight;
      } catch (error) {
        this.topSurface = null; // hanya solver kontak tangki yang dimatikan
        console.error('Gagal membangun permukaan kontak motor.', error);
      }
      if (this.lastState) this.update(0, this.lastState);
    } catch (error) {
      if (version === this.assetVersion && !this.disposed)
        console.error(`Gagal memuat model ${classId}; menggunakan motor procedural di menu.`, error);
      throw error; // kedua mode tidak boleh dibuka dengan model pengganti
    }
  }

  async loadRiderAssets(rider, version) {
    let asset = null;
    try {
      asset = await loadRiderAssetModels(rider);
      if (this.disposed || version !== this.assetVersion) {
        asset.dispose();
        return;
      }
      for (const { material, kind } of asset.paintable) this.paint.attach(material, kind);
      this.chassis.add(asset.root);
      asset.root.traverse((o) => { o.layers.mask |= this.root.layers.mask; });
      this.assetRider = asset;
      this.setFirstPerson(this.firstPerson);
      if (this.lastState) this.update(0, this.lastState);
    } catch (error) {
      if (asset) {
        this.chassis.remove(asset.root);
        asset.dispose();
      }
      if (version === this.assetVersion && !this.disposed) {
        this.assetRider = null;
        this.setFirstPerson(this.firstPerson);
        console.error('Gagal memuat perlengkapan rider; menggunakan rider procedural di menu.', error);
      }
      throw error; // tolak readiness, agar grid tidak pernah menampilkan fallback
    }
  }

  add(parent, geo, material) {
    const m = new THREE.Mesh(geo, material);
    parent.add(m);
    return m;
  }

  buildWheels() {
    const { M } = this;
    // ---- roda belakang + lengan ayun (berputar di pivot)
    this.swing = new THREE.Group();
    this.swing.position.set(0, 0.46, -0.13);
    this.body.add(this.swing);
    const ax = REAR.z + 0.13;
    const ay = REAR.y - 0.46;
    this.wheelR = new THREE.Group();
    this.wheelR.position.set(0, ay, ax);
    this.swing.add(this.wheelR);
    const r = wheelParts(REAR, false);
    this.tyreR = this.add(this.wheelR, r.tyre, M.tyre);
    this.add(this.wheelR, r.rim, M.rim);
    this.add(this.wheelR, merge(mirror((s) => new THREE.TorusGeometry(0.262, 0.004, 5, 44, 4.6).rotateY(Math.PI / 2).translate(s * 0.0965, 0, 0))), M.stripe);
    this.add(this.wheelR, discGeometry(0.11, 0.06, -0.075), M.disc);
    // rantai & sproket di kiri
    this.add(this.wheelR, new THREE.TorusGeometry(0.1, 0.009, 5, 28).rotateY(Math.PI / 2).translate(0.125, 0, 0), M.gold);

    const arm = mirror((s) =>
      tube([V(s * 0.09, 0, 0), V(s * 0.135, 0.035, -0.2), V(s * 0.145, ay * 0.5 + 0.02, -0.4), V(s * 0.142, ay, ax)], (t) => 0.05 - 0.018 * t, { sx: 0.55 }),
    );
    this.add(this.swing, merge(arm), M.carbon);
    this.add(this.swing, merge(mirror((s) => new THREE.CylinderGeometry(0.026, 0.026, 0.03, 12).rotateZ(Math.PI / 2).translate(s * 0.165, ay, ax))), M.alloy);
    this.add(
      this.swing,
      merge([
        new THREE.BoxGeometry(0.012, 0.014, 0.5).rotateX(-0.2).translate(0.125, ay * 0.5 + 0.105, ax * 0.5),
        new THREE.BoxGeometry(0.012, 0.014, 0.5).rotateX(-0.2).translate(0.125, ay * 0.5 - 0.09, ax * 0.5),
      ]),
      M.gold,
    );
    this.add(this.swing, new THREE.BoxGeometry(0.05, 0.05, 0.085).translate(-0.095, ay + 0.03, ax + 0.11), M.gold);

    // ---- roda depan, garpu, spatbor (berputar dengan setir)
    this.steer = new THREE.Group();
    this.steer.position.set(0, 0, 0.6);
    this.body.add(this.steer);
    this.wheelF = new THREE.Group();
    this.wheelF.position.set(0, FRONT.y, FRONT.z - 0.6);
    this.steer.add(this.wheelF);
    const f = wheelParts(FRONT, true);
    this.tyreF = this.add(this.wheelF, f.tyre, M.tyre);
    this.add(this.wheelF, f.rim, M.rim);
    this.add(this.wheelF, merge(mirror((s) => new THREE.TorusGeometry(0.25, 0.004, 5, 44, 4.6).rotateY(Math.PI / 2).translate(s * 0.0595, 0, 0))), M.stripe);
    this.add(this.wheelF, merge(mirror((s) => discGeometry(0.17, 0.115, s * 0.076))), M.disc);
    this.add(this.wheelF, merge(mirror((s) => discGeometry(0.115, 0.045, s * 0.072))), M.gold);
    const z = FRONT.z - 0.6;
    const low = [];
    for (const s of [1, -1]) {
      low.push(tube([V(s * 0.108, FRONT.y - 0.01, z), V(s * 0.108, 0.46, z - 0.075), V(s * 0.108, 0.6, z - 0.14)], 0.021, { rows: 4 }));
      low.push(new THREE.BoxGeometry(0.036, 0.13, 0.07).rotateX(-0.45).translate(s * 0.1, FRONT.y + 0.06, z - 0.15));
    }
    this.add(this.steer, merge(low), M.gold);
    // spatbor depan
    const fg = [];
    {
      const pos = [];
      const uv = [];
      const idx = [];
      const R = 24;
      for (let i = 0; i <= R; i++) {
        const a = lerp(0.35, 2.55, i / R);
        for (let k = 0; k <= 8; k++) {
          const q = (k / 8 - 0.5) * Math.PI;
          const rr = 0.255 + 0.07 * Math.cos(q) ** 0.6;
          pos.push(Math.sin(q) * 0.078, FRONT.y + Math.sin(a) * rr, z + Math.cos(a) * rr);
          uv.push(k / 8, i / R);
          if (i < R && k < 8) {
            const p = i * 9 + k;
            idx.push(p, p + 9, p + 1, p + 1, p + 9, p + 10);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      fg.push(g);
    }
    M.fender = M.carbon.clone();
    M.fender.side = THREE.DoubleSide;
    this.add(this.steer, fg[0], M.fender);
  }

  buildChassis() {
    const { M, chassis } = this;
    // ---- fairing utama
    const cowl = loft(
      [
        [1.02, 0.8, 0.03, 0.02, 0.03],
        [0.95, 0.8, 0.125, 0.075, 0.09],
        [0.82, 0.805, 0.19, 0.12, 0.17],
        [0.66, 0.8, 0.225, 0.15, 0.2],
        [0.54, 0.77, 0.24, 0.165, 0.28],
        [0.43, 0.72, 0.245, 0.17, 0.46],
        [0.28, 0.67, 0.24, 0.18, 0.47],
        [0.08, 0.6, 0.225, 0.19, 0.42],
        [-0.1, 0.52, 0.2, 0.17, 0.34],
        [-0.2, 0.45, 0.16, 0.1, 0.25],
      ],
      { seg: 28, rows: 40, exp: 2.5 },
    );
    const tank = loft(
      [
        [0.46, 0.84, 0.11, 0.05, 0.08],
        [0.34, 0.86, 0.165, 0.12, 0.1],
        [0.18, 0.86, 0.185, 0.145, 0.12],
        [0.02, 0.84, 0.17, 0.125, 0.12],
        [-0.14, 0.81, 0.115, 0.06, 0.1],
        [-0.26, 0.8, 0.105, 0.03, 0.08],
      ],
      { seg: 22, rows: 22 },
    );
    const tail = loft(
      [
        [-0.2, 0.79, 0.11, 0.03, 0.07],
        [-0.36, 0.82, 0.145, 0.035, 0.08],
        [-0.56, 0.865, 0.15, 0.045, 0.085],
        [-0.68, 0.91, 0.14, 0.095, 0.08],
        [-0.84, 0.955, 0.105, 0.075, 0.055],
        [-0.98, 0.985, 0.065, 0.035, 0.03],
        [-1.04, 0.995, 0.03, 0.012, 0.012],
      ],
      { seg: 22, rows: 28 },
    );
    this.add(chassis, liveryUv(merge([cowl, tank, tail])), M.livery);
    // jok
    this.add(chassis, loft([[-0.2, 0.822, 0.09, 0.012, 0.02], [-0.36, 0.848, 0.125, 0.018, 0.02], [-0.55, 0.9, 0.125, 0.02, 0.02]], { seg: 14, rows: 8, exp: 3 }), M.black);
    // kaca depan
    this.screen = this.add(
      chassis,
      loft(
        [
          [0.9, 0.86, 0.1, 0.03, 0.01],
          [0.74, 0.9, 0.165, 0.09, 0.01],
          [0.56, 0.92, 0.185, 0.17, 0.01],
          [0.42, 0.93, 0.18, 0.215, 0.01],
        ],
        { seg: 18, rows: 14, a1: Math.PI, cap: false, exp: 2.1 },
      ),
      M.screen,
    );
    // sayap aero
    const wing = [];
    for (const s of [1, -1]) {
      wing.push(new THREE.BoxGeometry(0.15, 0.01, 0.13).rotateX(0.14).translate(s * 0.275, 0.79, 0.76));
      wing.push(new THREE.BoxGeometry(0.13, 0.01, 0.12).rotateX(0.14).translate(s * 0.28, 0.665, 0.7));
      wing.push(new THREE.BoxGeometry(0.01, 0.15, 0.15).translate(s * 0.348, 0.727, 0.74));
    }
    wing.push(new THREE.SphereGeometry(1, 20, 12).scale(0.078, 0.03, 0.05).translate(0, 0.8, 0.985)); // saluran udara ram-air
    this.add(chassis, merge(wing), M.carbon);

    // ---- rangka aluminium
    this.add(
      chassis,
      merge(mirror((s) => tube([V(s * 0.05, 0.84, 0.46), V(s * 0.19, 0.76, 0.26), V(s * 0.2, 0.66, 0.02), V(s * 0.155, 0.48, -0.15)], (t) => 0.05 - 0.008 * t, { sx: 0.5 }))),
      M.alloy,
    );
    // ---- mesin V4, kopling, gearbox
    const eng = [
      new THREE.BoxGeometry(0.3, 0.24, 0.36).translate(0, 0.44, -0.02),
      new THREE.BoxGeometry(0.24, 0.2, 0.17).rotateX(-0.55).translate(0, 0.62, 0.1),
      new THREE.BoxGeometry(0.24, 0.2, 0.17).rotateX(0.6).translate(0, 0.62, -0.13),
      new THREE.CylinderGeometry(0.088, 0.095, 0.05, 22).rotateZ(Math.PI / 2).translate(-0.17, 0.43, -0.1),
      new THREE.CylinderGeometry(0.06, 0.066, 0.05, 18).rotateZ(Math.PI / 2).translate(-0.17, 0.4, 0.09),
      new THREE.CylinderGeometry(0.072, 0.078, 0.05, 18).rotateZ(Math.PI / 2).translate(0.17, 0.42, 0.06),
    ];
    for (let i = 0; i < 5; i++) eng.push(new THREE.BoxGeometry(0.27, 0.008, 0.2).rotateX(-0.55).translate(0, 0.55 + i * 0.03, 0.06 + i * 0.019));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      eng.push(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 6).rotateZ(Math.PI / 2).translate(-0.198, 0.43 + Math.cos(a) * 0.075, -0.1 + Math.sin(a) * 0.075));
    }
    this.add(chassis, merge(eng), M.engine);
    this.add(chassis, new THREE.CylinderGeometry(0.052, 0.052, 0.012, 20).rotateZ(Math.PI / 2).translate(-0.2, 0.43, -0.1), M.gold);
    // ---- knalpot: satu kanan bawah, dua di bawah buntut
    const ex = [
      tube([V(-0.06, 0.34, 0.12), V(-0.13, 0.24, -0.05), V(-0.17, 0.3, -0.28), V(-0.185, 0.42, -0.5), V(-0.19, 0.47, -0.66)], (t) => 0.026 + 0.022 * t, { rows: 20, seg: 12 }),
      tube([V(0, 0.66, -0.18), V(0, 0.7, -0.36), V(0.0, 0.8, -0.62), V(0.05, 0.875, -0.86), V(0.05, 0.89, -0.93)], (t) => 0.024 + 0.014 * t, { rows: 18, seg: 12 }),
      tube([V(0, 0.66, -0.18), V(0, 0.7, -0.36), V(0.0, 0.8, -0.62), V(-0.05, 0.875, -0.86), V(-0.05, 0.89, -0.93)], (t) => 0.024 + 0.014 * t, { rows: 18, seg: 12 }),
    ];
    this.add(chassis, merge(ex), M.titan);
    this.add(
      chassis,
      merge([
        new THREE.CircleGeometry(0.041, 16).rotateY(Math.PI).rotateX(0.32).translate(-0.19, 0.4715, -0.664),
        new THREE.CircleGeometry(0.033, 16).rotateY(Math.PI).translate(0.05, 0.89, -0.9335),
        new THREE.CircleGeometry(0.033, 16).rotateY(Math.PI).translate(-0.05, 0.89, -0.9335),
      ]),
      M.black,
    );
    this.add(chassis, new THREE.BoxGeometry(0.05, 0.022, 0.014).translate(0, 0.985, -1.035), M.rain);
    // ---- suspensi belakang
    const coil = [];
    for (let i = 0; i < 6; i++) coil.push(new THREE.TorusGeometry(0.036, 0.007, 6, 16).rotateX(Math.PI / 2).translate(0, 0.52 + i * 0.026, -0.27));
    this.add(chassis, merge(coil), M.gold);
    this.add(chassis, new THREE.CylinderGeometry(0.018, 0.018, 0.24, 10).translate(0, 0.58, -0.27), M.alloy);
    // pelindung ban belakang
    this.add(chassis, new THREE.BoxGeometry(0.17, 0.01, 0.2).rotateX(0.35).translate(0, 0.715, -0.5), M.carbon);
    // ---- pijakan kaki
    const pegs = [];
    for (const s of [1, -1]) {
      pegs.push(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 8).rotateZ(Math.PI / 2).translate(s * 0.225, 0.42, -0.36));
      pegs.push(new THREE.BoxGeometry(0.012, 0.16, 0.09).rotateX(0.3).translate(s * 0.18, 0.47, -0.32));
    }
    this.add(chassis, merge(pegs), M.alloy);

    // ---- stang + garpu atas (ikut setir, tetapi ikut massa berpegas)
    this.bars = new THREE.Group();
    this.bars.position.set(0, 0, 0.47);
    chassis.add(this.bars);
    const top = [];
    const grip = [];
    for (const s of [1, -1]) {
      top.push(tube([V(s * 0.108, 0.56, 0.115), V(s * 0.108, 0.74, 0.04), V(s * 0.108, 0.93, -0.035)], 0.028, { rows: 4 }));
      top.push(tube([V(s * 0.12, 0.885, -0.02), V(s * 0.21, 0.88, -0.03), V(s * 0.31, 0.865, -0.07)], 0.012, { rows: 5 }));
      top.push(tube([V(s * 0.17, 0.875, 0.03), V(s * 0.24, 0.87, 0.035), V(s * 0.31, 0.86, 0.0)], 0.006, { rows: 5, seg: 5 }));
      grip.push(tube([V(s * 0.2, 0.88, -0.03), V(s * 0.31, 0.865, -0.07)], 0.0175, { rows: 2 }));
    }
    top.push(new THREE.BoxGeometry(0.28, 0.025, 0.09).translate(0, 0.925, -0.02));
    this.add(this.bars, merge(top), M.alloy);
    this.add(this.bars, merge(grip), M.black);
    this.grip = [V(0.265, 0.873, -0.052), V(-0.265, 0.873, -0.052)];
  }

  buildRider() {
    const { M, rider } = this;
    this.U = 0.285;
    this.F = 0.275;
    this.T = 0.43;
    this.S = 0.44;
    // ---- badan (pivot di pinggul, tulang belakang = +y, punggung = -z)
    this.torso = new THREE.Group();
    rider.add(this.torso);
    const spine = 0.56;
    const tg = limb(
      spine,
      [
        [-0.2, 0.05, 0.05, 0.0],
        [-0.1, 0.145, 0.11, 0.0],
        [0.04, 0.172, 0.128, 0.0],
        [0.25, 0.152, 0.112, 0.008],
        [0.5, 0.172, 0.122, 0.018],
        [0.74, 0.2, 0.13, 0.024],
        [0.9, 0.185, 0.108, 0.018],
        [1.0, 0.1, 0.075, 0.0],
        [1.05, 0.065, 0.06, 0.0],
      ],
      24,
      26,
    );
    {
      const p = tg.attributes.position;
      const uv = tg.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, clamp(0.5 - p.getX(i) / 0.42, 0.01, 0.99), clamp((p.getY(i) + 0.1) / 0.68, 0.01, 0.99));
    }
    // dilihat dari belakang, sisi kanan pembalap (-x) ada di kanan layar -> u naik ke -x
    this.add(this.torso, tg, M.suit);
    // punuk aerodinamis
    const hump = loft(
      [
        [0.24, 0, 0.03, 0.005, 0.01],
        [0.34, 0, 0.07, 0.045, 0.01],
        [0.46, 0, 0.085, 0.085, 0.01],
        [0.55, 0, 0.075, 0.095, 0.01],
        [0.62, 0, 0.045, 0.06, 0.01],
      ],
      { seg: 14, rows: 12 },
    ).rotateX(-Math.PI / 2).translate(0, 0, -0.095);
    this.hump = this.add(this.torso, hump, M.white);
    // bahu
    this.add(this.torso, merge(mirror((s) => new THREE.SphereGeometry(0.078, 14, 10).scale(1, 1.05, 0.98).translate(s * 0.178, 0.45, 0.0))), M.hot);
    this.shoulder = [V(0.19, 0.45, 0.0), V(-0.19, 0.45, 0.0)];
    this.hip = [V(0.1, -0.01, 0.02), V(-0.1, -0.01, 0.02)];
    this.neck = V(0, 0.6, 0.0);

    // ---- helm
    this.head = new THREE.Group();
    rider.add(this.head);
    const hg = new THREE.SphereGeometry(1, 32, 22);
    {
      const p = hg.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i);
        let y = p.getY(i);
        let z = p.getZ(i);
        // dagu maju, belakang memanjang aerodinamis
        if (z > 0 && y < 0) z *= 1 + 0.16 * -y;
        if (z < 0) z *= 1.1 + 0.12 * Math.max(0, y);
        if (y < -0.7) y = -0.7 + (y + 0.7) * 0.3;
        p.setXYZ(i, x * 0.128, y * 0.146, z * 0.15);
      }
      hg.computeVertexNormals();
    }
    this.add(this.head, hg, M.helmet);
    // visor: potongan bola dengan ujung membulat
    const vg = new THREE.PlaneGeometry(1, 1, 28, 8);
    {
      const p = vg.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) * 2;
        const phi = u * 1.32;
        const th = 0.02 + p.getY(i) * 0.74 * Math.sqrt(Math.max(0, 1 - Math.abs(u) ** 3.4)) + 0.06 * Math.abs(u);
        p.setXYZ(i, Math.sin(phi) * Math.cos(th) * 0.1315, Math.sin(th) * 0.15, Math.cos(phi) * Math.cos(th) * 0.157);
      }
      vg.computeVertexNormals();
    }
    this.add(this.head, vg, M.visor);
    this.add(this.head, new THREE.BoxGeometry(0.13, 0.012, 0.07).rotateX(0.18).translate(0, 0.085, -0.155), M.black);

    // ---- anggota badan
    const L = (g, m) => mirror(() => this.add(rider, g, m));
    this.upper = L(limb(this.U, [[-0.06, 0.03, 0.03], [0.02, 0.064, 0.066], [0.35, 0.062, 0.066], [0.8, 0.05, 0.052], [1.02, 0.05, 0.05], [1.1, 0.02, 0.02]]), M.upperArm);
    this.fore = L(limb(this.F, [[-0.08, 0.02, 0.02], [0, 0.05, 0.05], [0.25, 0.054, 0.052], [0.75, 0.041, 0.041], [0.95, 0.042, 0.04]]), M.foreArm);
    const hand = merge([
      new THREE.SphereGeometry(1, 12, 9).scale(0.05, 0.04, 0.05),
      new THREE.BoxGeometry(0.085, 0.034, 0.045).translate(0, -0.008, 0.034),
      new THREE.CylinderGeometry(0.044, 0.048, 0.06, 12).rotateX(Math.PI / 2 - 0.5).translate(0, 0.02, -0.055),
    ]);
    this.hands = L(hand, M.white);
    this.thigh = L(limb(this.T, [[-0.1, 0.04, 0.04], [0.0, 0.088, 0.092], [0.3, 0.09, 0.093], [0.75, 0.067, 0.07], [0.98, 0.06, 0.066], [1.08, 0.02, 0.02]]), M.thigh);
    this.shin = L(limb(this.S, [[-0.1, 0.02, 0.02], [0, 0.062, 0.064], [0.22, 0.064, 0.068], [0.65, 0.05, 0.053], [0.97, 0.046, 0.05]]), M.shin);
    this.knee = L(new THREE.SphereGeometry(0.066, 12, 9), M.black);
    const boot = merge([
      loft([[-0.075, 0.0, 0.036, 0.05, 0.035], [-0.02, 0.0, 0.044, 0.07, 0.035], [0.05, -0.01, 0.045, 0.045, 0.03], [0.13, -0.015, 0.046, 0.032, 0.022], [0.185, -0.018, 0.03, 0.02, 0.016]], { seg: 14, rows: 14 }),
      new THREE.CylinderGeometry(0.052, 0.046, 0.1, 14).translate(0, 0.07, -0.03),
    ]);
    this.boots = L(boot, M.white);
  }

  /** IK dua tulang; mengembalikan posisi sendi tengah. */
  solve(a, b, l1, l2, pole, out) {
    const d = V(0, 0, 0).subVectors(b, a);
    const len = Math.min(d.length(), (l1 + l2) * 0.999);
    d.normalize();
    const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    return out.copy(a).addScaledVector(d, x).addScaledVector(p, h);
  }

  aim(mesh, from, to) {
    mesh.position.copy(from);
    mesh.quaternion.setFromUnitVectors(UP, TMP.subVectors(to, from).normalize());
  }

  /** Tiap rider MotoGP punya motor dan atlas sendiri, walau kelasnya sama. */
  setRider(rider) {
    if (this.classId === rider.classId && this.riderId === rider.id && !this.assetError) return this.ready;
    this.paint.set(rider);
    const oldId = this.riderId;
    const oldClass = this.classId;
    this.classId = rider.classId;
    this.riderId = rider.id;
    const version = ++this.assetVersion;
    if (this.cacheVariants && oldId && this.motorAsset && this.assetRider && this.topSurface) {
      this.motorAsset.root.removeFromParent();
      this.assetRider.root.removeFromParent();
      this.cachedAssets.set(`${oldClass}:${oldId}`, {
        motor: this.motorAsset, sockets: this.motorSockets, rider: this.assetRider, surface: this.topSurface,
      });
    } else {
      this.motorAsset?.root.removeFromParent();
      this.motorAsset?.dispose();
      this.assetRider?.root.removeFromParent();
      this.assetRider?.dispose();
    }
    this.motorAsset = this.motorSockets = this.assetRider = null;
    this.assetError = false;
    for (const object of this.legacyMotorObjects) object.visible = true;
    this.topSurface = this.proceduralTopSurface;
    this.surfaceProbe.maxHeight = this.topSurface?.maxHeight ?? -Infinity;
    this.seatOffset = this.torsoRelief = 0;

    const key = `${rider.classId}:${rider.id}`;
    const cached = this.cachedAssets.get(key);
    if (cached) {
      this.cachedAssets.delete(key);
      this.motorAsset = cached.motor;
      this.motorSockets = cached.sockets;
      this.assetRider = cached.rider;
      this.topSurface = cached.surface;
      this.surfaceProbe.maxHeight = cached.surface.maxHeight;
      this.body.add(cached.motor.root);
      this.chassis.add(cached.rider.root);
      for (const object of this.legacyMotorObjects) object.visible = false;
      this.screen.visible = false;
      this.setFirstPerson(this.firstPerson);
      this.ready = Promise.resolve();
      if (this.lastState && !this.presenting) this.update(0, this.lastState);
      return this.ready;
    }

    this.setFirstPerson(this.firstPerson);
    this.ready = Promise.all([this.loadMotor(rider, version), this.loadRiderAssets(rider, version)])
      .then(() => {
        if (version !== this.assetVersion || this.disposed) throw new Error('Pilihan rider sudah berubah');
        if (!this.motorAsset || !this.assetRider || !this.topSurface)
          throw new Error(`Model motor/rider ${rider.name} belum lengkap`);
      });
    // Menu boleh tetap hidup dengan fallback saat koneksi gagal, tetapi caller
    // readiness akan menerima penolakan dan menahan grid sampai pengguna retry.
    this.ready.catch(() => { if (version === this.assetVersion) this.assetError = true; });
    return this.ready;
  }

  /** Janji kesiapan lengkap motor, permukaan kontak, suit, helm, visor, dan boots. */
  whenReady() {
    return this.ready;
  }

  setFirstPerson(on) {
    this.firstPerson = on;
    applyRiderVisibility(this, on);
  }

  /**
   * Turunkan poros rebah sampai titik terendah ban yang TERLIHAT menyentuh tanah.
   * Ban aset memakai titik ruang bone (lihat bikeAssetLoader.js); ban prosedural
   * hanya dipakai bila aset kelas belum dimuat. groundY = tinggi permukaan di bawah motor
   * (rumput sedikit lebih rendah daripada aspal).
   */
  alignGroundContact(wheelie = 0, balance = true) {
    // y dunia terendah dari sekumpulan titik lokal pada satu matriks dunia.
    const lowestOf = (points, e) => {
      let minY = Infinity;
      for (let i = 0; i < points.length; i += 3) {
        const y = e[1] * points[i] + e[5] * points[i + 1] + e[9] * points[i + 2] + e[13];
        if (y < minY) minY = y;
      }
      return minY;
    };
    const asset = this.motorAsset?.tyreContacts;
    const lowest = (side) => {
      if (asset?.[side].length)
        return asset[side].reduce((m, c) => Math.min(m, lowestOf(c.points, c.bone.matrixWorld.elements)), Infinity);
      const mesh = side === 'front' ? this.tyreF : this.tyreR;
      return mesh ? lowestOf(mesh.geometry.attributes.position.array, mesh.matrixWorld.elements) : Infinity;
    };

    this.root.updateWorldMatrix(true, true);
    if (balance && Math.abs(wheelie) <= 0.015) {
      // Pitch bodi sangat halus menyeimbangkan kedua ban agar sama-sama menapak.
      const gap = lowest('front') - lowest('rear');
      const cosLean = Math.max(0.35, Math.abs(Math.cos(this.lean.rotation.z)));
      this.body.rotation.x += clamp(gap / ((FRONT.z - REAR.z) * cosLean), -0.045, 0.045);
      this.root.updateWorldMatrix(true, true);
    }
    const minY =
      wheelie > 0.015 ? lowest('rear') : wheelie < -0.015 ? lowest('front') : Math.min(lowest('front'), lowest('rear'));
    if (Number.isFinite(minY)) {
      this.lean.position.y -= minY - this.groundY + 0.004; // 4 mm kompresi ban
      this.root.updateWorldMatrix(true, true);
    }
  }

  /**
   * Panggung menu: motor diparkir menyamping di atas paddock stand dengan moncong
   * sedikit menghadap kamera agar nomor fairing terlihat, rider berdiri tegap
   * menghadap lurus ke kamera dengan tangan bersedekap dan kedua kaki lurus
   * sejajar menapak rata. Bukan pose balap.
   */
  present(dt, clock = this.presentClock) {
    this.presentClock = clock;
    const breathe = Math.sin(clock * 1.45);
    const shift = Math.sin(clock * 0.38);
    const look = Math.sin(clock * 0.27 + 0.6);
    const { rider: spot, bike } = MENU_STAGE;

    this.lean.rotation.set(0, 0, 0);
    this.lean.position.set(0, 0.1, 0);
    this.body.position.set(0, -0.1, 0);
    this.body.rotation.set(0, 0, 0);
    this.chassis.position.set(0, 0, 0);
    this.chassis.rotation.set(0, 0, 0);
    this.contact.visible = false;
    this.rider.visible = false;

    if (this.motorAsset) {
      // Aset: +x = moncong. yaw π membalik arah motor sehingga moncong ke kiri (-x).
      this.motorAsset.root.position.set(bike.x, 0, bike.z);
      this.motorAsset.root.rotation.y = bike.yaw;
      this.motorAsset.pose(0, 0, -0.28); // roda diam, setang sedikit dibelokkan ke arah kamera
      this.alignGroundContact(0, false);
      this.placePaddockStand();
    } else {
      // Motor prosedural tidak bisa diparkir menyamping: sembunyikan sampai aset siap.
      for (const object of this.legacyMotorObjects) object.visible = false;
      if (this.paddockStand) this.paddockStand.visible = false;
    }
    if (!this.assetRider) return;

    const { hip, torso, euler, torsoQ, headQ, arms, legs } = this.standScratch;
    const rx = spot.x + shift * 0.004;
    const rz = spot.z;
    // Pose berdiri menghadap lurus ke kamera seperti foto referensi: badan tegak,
    // tangan bersedekap di dada, kedua kaki lurus sejajar menapak rata.
    // Yaw dasar dari MENU_STAGE.rider.yaw mengoreksi sudut kamera panggung.
    const bodyYaw = (spot.yaw ?? 0) + shift * 0.012;
    const cy = Math.cos(bodyYaw);
    const sy = Math.sin(bodyYaw);
    const toStage = (lx, ly, lz, out) => out.set(rx + lx * cy + lz * sy, ly, rz - lx * sy + lz * cy);
    const dirStage = (lx, ly, lz, out) => out.set(lx * cy + lz * sy, ly, -lx * sy + lz * cy);

    const hipY = 0.94 + breathe * 0.0025;
    hip.set(rx, hipY, rz);
    toStage(0, hipY + 0.04, 0.02, torso);
    euler.set(-0.02 - breathe * 0.005, bodyYaw, 0.008, 'YXZ');
    torsoQ.setFromEuler(euler);
    // Kepala mengikuti putaran badan ke kamera, dengan gerak hidup yang halus.
    euler.set(-0.02, bodyYaw + look * 0.06, 0.01, 'YXZ');
    headQ.setFromEuler(euler);

    // ---- tangan bersedekap rapat di tengah dada: pergelangan menyilang dekat sumbu
    // tengah, telapak tangan kanan menumpang di atas tangan kiri, siku sedikit lebar.
    const chestY = hipY + 0.26 + breathe * 0.004;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1; // +x lokal = kiri rider
      const over = i === 1; // tangan kanan menumpang di atas tangan kiri
      const arm = arms[i];
      toStage(-side * (over ? 0.055 : 0.045), chestY + (over ? 0.045 : -0.012), over ? 0.215 : 0.195, arm.wrist);
      toStage(-side * 0.135, chestY + (over ? 0.07 : 0.018), over ? 0.172 : 0.15, arm.hand);
      arm.shoulder.copy(arm.wrist);
      dirStage(side * 1.12, -0.68, 0.05, arm.pole);
    }

    // ---- kaki sedikit terbuka selebar bahu, lurus menapak rata dengan ujung
    // sepatu menghadap lurus ke depan (sedikit keluar seperti foto referensi).
    const leftLeg = legs[0];
    toStage(0.165, 0.088, 0.045, leftLeg.ankle);
    dirStage(0.08, 0.05, 1, leftLeg.pole);
    euler.set(0.02, 0.12, 0, 'YXZ');
    leftLeg.bootQuaternion.setFromEuler(euler);

    const rightLeg = legs[1];
    toStage(-0.165, 0.088, 0.045, rightLeg.ankle);
    dirStage(-0.08, 0.05, 1, rightLeg.pole);
    euler.set(0.02, -0.12, 0, 'YXZ');
    rightLeg.bootQuaternion.setFromEuler(euler);

    this.assetRider.pose({
      torsoPosition: torso,
      torsoQuaternion: torsoQ,
      hipPosition: hip,
      arms,
      legs,
      lengths: { upper: this.U, lower: this.F, thigh: this.T, calf: this.S },
      headQuaternion: headQ,
      spineFlex: -0.45,
      armStretch: 0,
      hang: 0,
      gearKick: null,
      surface: null,
    });
  }

  /** Paddock stand belakang: motor balap tidak punya standar samping. */
  placePaddockStand() {
    const bone = this.motorAsset?.tyreContacts?.rear?.[0]?.bone;
    if (!bone) return;
    const axle = this.root.worldToLocal(bone.getWorldPosition(TMP2));
    if (!this.paddockStand || Math.abs(this.paddockStand.userData.axleY - axle.y) > 0.01) {
      this.disposePaddockStand();
      this.paddockStand = buildPaddockStand(axle.y);
      this.root.add(this.paddockStand);
    }
    this.paddockStand.visible = true;
    this.paddockStand.position.set(axle.x, 0, axle.z);
    this.paddockStand.rotation.y = this.motorAsset.root.rotation.y;
  }

  disposePaddockStand() {
    if (!this.paddockStand) return;
    this.paddockStand.removeFromParent();
    this.paddockStand.traverse((o) => o.geometry?.dispose());
    this.paddockStand.userData.material.dispose();
    this.paddockStand = null;
  }

  /** Kembalikan motor ke sumbu sasis sebelum pose balap dipakai lagi. */
  endPresent() {
    this.presenting = false;
    if (this.motorAsset) {
      this.motorAsset.root.position.set(0, 0, 0);
      this.motorAsset.root.rotation.y = -Math.PI / 2;
    } else {
      for (const object of this.legacyMotorObjects) object.visible = true;
    }
    if (this.paddockStand) this.paddockStand.visible = false;
    this.body.rotation.set(0, 0, 0);
    this.lean.rotation.set(0, 0, 0);
    this.chassis.position.set(0, 0, 0);
    this.chassis.rotation.set(0, 0, 0);
    this.contact.visible = true;
    this.setFirstPerson(this.firstPerson); // mengembalikan visibilitas rider setelah panggung menu
  }

  /** Sesi baru tidak boleh mewarisi pose exit, momentum chicane, atau kaki dari balapan/replay lama. */
  resetAnimation() {
    Object.assign(this.pose, {
      hang: 0, hangVelocity: 0, hangTarget: 0, hangLean: 0, exitHang: 0,
      exitPickup: 0, exitPickupVelocity: 0, exitPickupTarget: 0,
      exitCounter: 0, exitCounterVelocity: 0, exitCounterTarget: 0, exitRotationLean: 0,
      upperHang: 0, upperVelocity: 0, upperHangTarget: 0,
      kneeHang: 0, kneeVelocity: 0, kneeHangTarget: 0,
      balance: 0, balanceVelocity: 0, balanceTarget: 0,
      brace: 0, braceVelocity: 0, braceTarget: 0, lastWheelie: 0,
      tuck: 0, brake: 0, look: 0, visualSteer: 0,
      visualLean: undefined, visualLeanVelocity: 0, visualLeanTarget: undefined,
      legWave: 0, legSide: 0, offFoot: 0,
      stand: 0, standVelocity: 0, headPitch: undefined, headPitchVelocity: 0,
    });
    this.footClock = this.gearKickT = this.seatOffset = this.torsoRelief = 0;
    this.offFoot = { time: 0, grace: 0, side: -1, down: false };
    this.assetRider?.resetContact();
  }

  /** Pemicu animasi menginjak gigi pada boots kiri. dir: +1 naik gigi, -1 turun gigi. */
  gearShift(dir) {
    this.gearKickT = 0.0001;
    this.gearKickDir = dir >= 0 ? 1 : -1;
  }

  /** Pose roll & beban ringan dari fisika yang sama; tanpa IK atau unggah aset.
   * Dipakai juga pada frame ketika pose rider AI jauh sengaja di-skip untuk
   * performa: body, rider, dan suspensi tetap bergerak di setiap refresh. */
  syncRoll(s, dt = 0) {
    if (this.smoothPlayerPose && dt > 0) {
      // Pemain yang bukan fokus Quick Race replay juga bisa terkena LOD.
      // Redam lean setiap refresh seperti saat IK penuh, bukan gonta-ganti
      // antara sudut fisika mentah dan sudut presentasi di frame yang dilewati.
      stepVisualLean(this.pose, s.lean, dt);
      this.presentationState = { ...s, lean: this.pose.visualLean };
      syncRollPose(this, this.presentationState, WHEELBASE, TYRE_CROWN);
    } else syncRollPose(this, s, WHEELBASE, TYRE_CROWN);
  }

  /** @param s keadaan motor hasil interpolasi fisika atau sampel replay */
  update(dt, s, snapPose = false) {
    this.lastState = s;
    if (this.presenting) {
      this.present(dt, this.presentClock + Math.max(0, dt));
      return;
    }
    const { pose } = this;
    // Pada ketukan cepat, sudut setang saja tidak cukup: seluruh motor/rider
    // masih berayun mengikuti lean mentah dan kamera mengejar sudut berbeda.
    // Untuk pemain saja, gunakan lean presentasi yang sama di semua socket dan
    // kamera. Jangan mutasi state fisika/rekaman yang diterima dari Game.
    if (this.smoothPlayerPose) {
      stepVisualLean(pose, s.lean, dt, snapPose);
      s = { ...s, lean: pose.visualLean };
    }
    this.presentationState = s;
    if (snapPose) {
      // Cut/seek replay tidak boleh mewarisi kick, transisi badan, atau animasi
      // kaki dari detik/lap lain; saat seek ke tengah lomba kedua kaki sudah naik.
      this.gearKickT = 0;
      if (Number.isFinite(s.t)) this.footClock = s.speed > 0.15 ? Math.min(10, s.t) : 0;
      // Trim jok/dada dan fase kaki tidak disimpan di sampel replay. Pada cut,
      // jangan biarkan hasil frame lain menggeser pinggul, tulang belakang, atau
      // boot; solver kontak akan menghitung pose baru dari socket aset saat ini.
      this.seatOffset = this.torsoRelief = 0;
      this.offFoot = { time: 0, grace: 0, side: -1, down: false };
      pose.offFoot = 0;
      this.assetRider?.resetContact();
    }
    // Envelope tekanan tuas: cepat menekan (0,09 dtk) lalu melepas (0,21 dtk).
    const KICK_TOTAL = 0.3;
    if (this.gearKickT > 0) {
      this.gearKickT += dt;
      if (this.gearKickT > KICK_TOTAL) this.gearKickT = 0;
    }
    const gearKick = this.gearKickT > 0
      ? {
          amount: this.gearKickT < 0.09
            ? this.gearKickT / 0.09
            : 1 - (this.gearKickT - 0.09) / (KICK_TOTAL - 0.09),
          dir: this.gearKickDir,
        }
      : null;
    // ---- roda & suspensi
    this.wheelF.rotation.x = s.wheelF % (Math.PI * 2);
    this.wheelR.rotation.x = s.wheelR % (Math.PI * 2);
    this.syncRoll(s);
    // pivot lengan ayun ikut turun, as roda tetap di tanah
    const drop = s.suspR * 0.8 + s.suspF * 0.2;
    this.swing.position.y = 0.46 - drop;
    this.swing.rotation.x = -Math.asin(clamp(drop / 0.58, -0.3, 0.3));

    // ---- rebah di atas profil bulat ban
    // Pada update penuh, alignGroundContact() menurunkan poros rebah sampai
    // profil ban yang tampak menapak; di antara update, syncRoll menjaga y ini.
    this.lean.position.y = TYRE_CROWN;
    this.lean.position.z = 0;
    this.body.position.y = -TYRE_CROWN;
    const w = s.wheelie;
    this.body.rotation.x = -w;
    const pz = w >= 0 ? REAR.z : FRONT.z;
    this.body.position.y -= pz * Math.sin(w); // tumpuan di roda yang tetap menapak
    this.body.position.z = pz - pz * Math.cos(w);

    const slow = 1 - clamp(s.speed / 14, 0, 1);
    // Roda depan sedikit mengarah ke dalam tikungan (counter-steer + geometri kemudi).
    // Ketukan pendek tidak membuat setang/grip berkedut tiap tombol dilepas.
    // Pegas visual ini tidak mengubah lean/yaw/input FISIKA; pose rebah visual
    // di atas ikut teredam bersama rider/kamera. Seek replay langsung snap.
    pose.visualSteer = stepVisualSteer(pose.visualSteer, s.steer, dt, snapPose);
    // Wheelie: koreksi keseimbangan kecil hanya pada tampilan. Sudut yang sama
    // menggerakkan setang, garpu/roda depan, dan grip aset sebelum IK tangan.
    const correction = wheelieSteerCorrection(s.wheelie, s.lean, s.steer, s.yawRate);
    const st = -pose.visualSteer * (0.05 + 0.2 * slow) - s.lean * 0.045 + correction;
    this.steer.rotation.y = st;
    this.bars.rotation.y = st;
    // Fisika menyediakan bukaan gas juga saat kopling ditahan di grid (rev tanpa
    // bergerak). Putar grip kanan bersama pergelangan tangan, tanpa menunggu speed.
    const gasTwist = throttleTwist(s.throttle);
    this.motorAsset?.pose(s.wheelF, s.wheelR, st, gasTwist);
    this.alignGroundContact(w);
    this.contact.material.opacity = clamp(1 - 1.7 * Math.abs(w), 0.15, 1);

    // Titik duduk, footpeg, dan grip motor aktif (diubah ke ruang chassis).
    this.chassis.updateWorldMatrix(true, false);
    const chassisInverse = this.chassis.matrixWorld.clone().invert();
    let sockets = null;
    if (this.motorSockets) {
      this.motorAsset.root.updateWorldMatrix(true, true);
      const readSocket = (key) => {
        const object = this.motorSockets[key];
        return object ? object.getWorldPosition(V(0, 0, 0)).applyMatrix4(chassisInverse) : null;
      };
      sockets = {
        rider: readSocket('rider'),
        leftFoot: readSocket('leftFoot'),
        rightFoot: readSocket('rightFoot'),
        leftGrip: readSocket('leftGrip'),
        rightGrip: readSocket('rightGrip'),
      };
    }

    // ---- pose pembalap: hang-off ala MotoGP
    // Badan bergeser jauh ke sisi dalam, kepala turun ke dekat stang bagian dalam,
    // siku dalam turun ke arah aspal dan lutut dalam keluar melewati fairing.
    const leanN = clamp(s.lean / 1.05, -1, 1);
    stepCornerHang(pose, s.lean, s.throttle, s.brake, dt, snapPose, s);
    stepExitCounterRotation(pose, s, dt, snapPose);
    // Sudut dari fisika/rekaman sudah teredam: berdiri mengikuti roda depan,
    // bukan tombol mentah. Kedua boot tetap bertumpu pada footpeg lewat IK.
    // Kelima motor MotoGP punya tinggi/maju clip-on berbeda; yang lebih jauh
    // memerlukan pinggul sedikit lebih rendah agar IK tetap mencapai kedua grip.
    const gripReach = this.classId === 'motogp'
      ? wheelieGripReach(sockets?.rider, sockets?.leftGrip, sockets?.rightGrip)
      : 0;
    const stand = stepWheelieRecovery(pose, s.wheelie, dt, snapPose);
    stepWheelieBalance(pose, s, correction, dt, snapPose);
    const wheeliePose = wheelieStandingPose(s.wheelie, gripReach, stand, st);
    // Di chicane motor bisa tegak sebelum badan kembali ke tengah: tunda tuck
    // lurus penuh. Khusus exit bergas, dada/helm tetap rendah saat pinggul masih
    // hang-off; lantai posturnya dihitung oleh cornerExitTuckFactor di bawah.
    const straight = 1 - Math.max(Math.abs(leanN), Math.abs(pose.hang) * 0.82,
      Math.abs(pose.upperHang) * 0.75);
    // Tuck dimulai begitu motor melaju (sejak ~11 km/jam, penuh di ~47 km/jam) agar tangan
    // cepat menutup sejak gas dibuka; bangun saat gas dilepas tetap lebih santai.
    // Rumput/gravel: setelah jeda, satu kaki turun; rider tidak tuck selama kaki di bawah.
    if (dt > 0) {
      const offTrack = s.surface === SURFACE.GRASS || s.surface === SURFACE.GRAVEL;
      this.offFoot = offTrackFootStep(this.offFoot, offTrack, dt);
      // Sedikit lebih cepat dari transisi pose biasa supaya kaki segera turun.
      pose.offFoot = damp(pose.offFoot, this.offFoot.down ? 1 : 0, 6.5, dt);
    }
    const tuckT = s.throttle * clamp((s.speed - 3) / 10, 0, 1)
      * cornerExitTuckFactor(leanN, pose.hang, pose.upperHang, pose.exitHang, s.brake)
      * (this.offFoot.down ? 0 : 1) * (1 - stand);
    // brakeT hanya envelope POSTUR tegak, bukan rem fisika. Di apex lanjutkan
    // lean/hang-off bahkan ketika rem penuh; jangan bangunkan dada, helm, dan
    // pinggul sampai motor dan bahu selesai mendekati lintasan lurus.
    const brakeT = s.brake * clamp(s.speed / 20, 0, 1) * uprightBrakeWeight(straight);
    // Kepala menatap arah kemudi berikutnya SEBELUM motor penuh rebah, namun
    // tetap tersambung ke bahu yang sudah mulai bergeser (bukan tombol mentah).
    const lookTarget = pose.upperHang * 0.65 + pose.visualSteer * 0.18
      + clamp(s.yawRate ?? 0, -0.5, 0.5) * 0.1;
    if (snapPose) {
      pose.tuck = tuckT;
      pose.brake = brakeT;
      pose.look = lookTarget;
    } else if (dt > 0) {
      // Begitu tuas rem ditarik, tuck dilepas lebih cepat dan badan langsung
      // bangun tegap (transisi tuck-in -> braking seperti pembalap asli).
      pose.tuck = damp(pose.tuck, tuckT, tuckT > pose.tuck ? 9 : brakeT > 0.08 ? 8.5 : 5, dt);
      pose.brake = damp(pose.brake, brakeT, 7.5, dt);
      pose.look = damp(pose.look, lookTarget, 8, dt);
    }
    // Kaki lama pulang ke footpeg sebelum kaki sisi lawan lepas pada chicane.
    stepLegWavePose(pose, s.legWave, s.legSide, dt, snapPose);
    const { hang, upperHang, kneeHang, tuck, brake, look, balance, brace } = pose;
    const ah = Math.abs(hang);
    // Pelvis Y/Z dan pole target lutut memakai key sumber yang SAMA dengan
    // lapisan rotasi torso (bukan timeline buatan). Saat beralih sisi pinggul
    // naik dari jok; ketika sudah lurus/seek, key tengah kembali duduk. Paha
    // masih di-IK ke footpeg, hanya arah tekuk lutut mengikuti kurva sumber.
    // Z sumber dibalik dan dibobot 15% seperti residu X di lapisan suit: pose
    // procedural tetap menentukan jangkauan grip dan letak jok motor aktif.
    const leaningClip = this.assetRider?.leaningClip;
    const reference = leaningClip
      ? sampleLeaningReposition(leaningClip, hang, kneeHang, this.reposition) : null;
    const hipLift = reference
      ? leaningClip.seatRise * reference.hipLift * cornerSeatTransfer(pose.hangVelocity, stand, s.steer) : 0;
    const kneeSide = reference ? reference.rightKnee - reference.leftKnee : kneeHang;

    const torso = this.torso;
    // Posisi pinggul: geser jauh keluar jok ke sisi dalam tikungan (hang-off MotoGP),
    // dengan jarak aman di atas jok/tangki agar perut & dada tidak menembus bodi motor.
    const seatBase = sockets?.rider ?? V(0, 0.955, -0.3057);
    // Badan membungkuk dalam sejak start (dada mendekati tangki), rebah penuh di atas tangki
    // saat tuck, lalu bangun tegap saat mengerem. Pitch dipakai juga oleh solver kontak jok.
    const pitchBase = 1.08 + 0.08 * THREE.MathUtils.smoothstep(s.speed, 0, 14);
    const classPitch = classPoseOffset(this.classId, tuck, brake);
    // Bangun dari jok/berdiri di footpeg sambil maju di atas tangki. IK tetap
    // mengunci grip dan boot asli untuk tiap kelas saat roda naik dan mendarat.
    const { torsoPitch: wheelieTorsoPitch, hipForward: wheelieHipForward, hipLift: wheelieHipLift } = wheelieStance(this.classId);
    const torsoPitch = pitchBase + tuck * TUCK_POSE.torsoPitch + classPitch.torsoPitch - brake * BRAKE_POSE.torsoPitch
      + ah * 0.03 + stand * wheelieTorsoPitch - this.torsoRelief * (1 - brake);
    // Saat tuck, pinggul mundur ke belakang jok (mendekati punuk jok) seperti referensi MotoGP.
    const exitPosture = clamp(Math.abs(pose.exitHang) / 0.42, 0, 1);
    const hipTarget = V(
      // Tahan setengah bokong di sisi dalam ketika motor lebih dulu tegak,
      // tanpa memindahkan socket jok/footpeg maupun pinggul ke arah luar.
      seatBase.x - hang * (0.14 + 0.035 * exitPosture) - pose.exitPickup * 0.008
        - pose.exitCounter * 0.04 + balance * 0.04,
      seatBase.y + 0.058 + brake * BRAKE_POSE.hipLift - ah * 0.02 + tuck * TUCK_POSE.hipLift
        + stand * wheelieHipLift - wheeliePose.hipLiftCompensation + hipLift,
      seatBase.z - 0.06 - ah * 0.01 - tuck * TUCK_POSE.hipBack + brake * BRAKE_POSE.hipForward
        + stand * wheelieHipForward + brace - (reference?.hipForeAft ?? 0) * 0.15,
    );
    // Kontak bokong-jok diselesaikan dua lapis supaya tidak mengambang:
    // 1) Feed-forward analitik: tinggi permukaan jok pada peta motor aktif tepat di
    //    bawah pinggul (x,z) dipakai menempatkan pinggul agar titik terendah
    //    bokong menyisakan `seatClearance` di atas jok, memakai model offset
    //    bokong seatButtDrop/seatHipCorrection (riderPose.js). Tanpa lag,
    //    berlaku untuk semua pose (tuck, braking, hang-off) sejak frame pertama.
    // 2) Trim integral kecil dari celah vertex panggul terukur (seatContact)
    //    untuk menyerap selisih mesh aset vs model numerik di atas.
    // Solver jok tidak boleh menghapus lift yang memang ditunjukkan klip.
    // Pada rig baru, seatSink prosedural 3,5 cm dapat menaruh vertex panggul
    // jauh DI BAWAH jok saat kembali tuck di lintasan lurus. Bantalan jok boleh
    // tertekan beberapa mm, bukan sampai menelan bokong; fallback prosedural
    // tetap memakai sink lamanya. Lift sementara tetap di atas target ini.
    const seatGap = cornerSeatGap(TUCK_POSE.seatClearance,
      TUCK_POSE.seatSink * Math.max(tuck, brake), hang, pose.hangVelocity,
      hipLift, Boolean(leaningClip));
    // Saat berdiri panggul memang tidak menyentuh jok. Jangan biarkan solver jok
    // menariknya turun atau menyimpan trim negatif hingga wheelie berikutnya.
    const seatBlend = 1 - THREE.MathUtils.smoothstep(stand, 0.05, 0.4);
    if (dt > 0 && stand > 0.05) this.seatOffset = damp(this.seatOffset, 0, 7 * stand, dt);
    if (this.topSurface) {
      this.bodyInverse.copy(this.body.matrixWorld).invert();
      const hipLocal = hipTarget
        .clone()
        .applyMatrix4(this.chassis.matrixWorld)
        .applyMatrix4(this.bodyInverse);
      // Titik kontak bokong sedikit di belakang pusat pinggul.
      const seatY = this.topSurface(hipLocal.x, hipLocal.z - 0.02);
      if (Number.isFinite(seatY)) {
        hipTarget.y += seatHipCorrection(hipLocal.y, seatY, seatButtDrop(torsoPitch), seatGap) * seatBlend;
      }
      if (this.assetRider && seatBlend > 0.95) {
        const { clear } = this.assetRider.seatContact(this.surfaceProbe);
        if (Number.isFinite(clear) && dt > 0) {
          this.seatOffset = clamp(this.seatOffset + clamp(seatGap - clear, -0.03, 0.03) * 0.35, -0.09, 0.09);
        }
      }
    }
    hipTarget.y += this.seatOffset;
    torso.position.copy(hipTarget);
    torso.rotation.order = 'YXZ';
    // Pickup motor memindah pinggul sedikit lebih ke dalam, lalu bahu berputar
    // melawan pinggul saat keluar tikungan. Saat bahu luar tertinggal di sisi
    // dalam motor, dada pulih lebih cepat HANYA selama pickup agar lengan luar
    // tidak mendatar menyilang tangki. Pinggul, socket grip, dan IK tak digeser.
    const armCounter = exitArmCounterRoll(pose.exitPickup, pose.exitCounter);
    torso.rotation.set(
      torsoPitch + brace * 0.4,
      upperHang * 0.016 + balance * 0.05 - pose.exitCounter * 0.72,
      hang * (0.1 + 0.018 * exitPosture) + upperHang * (0.08 + 0.018 * exitPosture)
        - pose.exitCounter * 0.38 - armCounter - balance * 0.22,
    );
    torso.updateMatrix();

    const n = V(0, 0, 0).copy(this.neck).applyMatrix4(torso.matrix);
    // Kepala mengikuti ujung leher (tidak melayang lepas dari kerah suit) dan
    // melihat ke apex dengan counter-roll mendekati garis cakrawala (sesuai foto referensi 2).
    this.head.position.copy(n).add(TMP2.set(0, 0.04, 0.02));
    this.head.rotation.order = 'YXZ';
    // Saat landing, kepala tidak langsung mengangguk lalu balik lagi ketika
    // tuck mengejar pinggul. Damping pitch membuat helm/visor pulang mulus,
    // sementara posisi tetap terkunci pada leher dan kontak tangki tetap aman.
    const headTarget = 0.3 + tuck * TUCK_POSE.headPitch + classPitch.headPitch
      + Math.max(ah, Math.abs(upperHang) * 0.8) * 0.04
      - brake * BRAKE_POSE.headPitch + straight * 0.11 + stand * 0.45;
    this.head.rotation.set(
      stepWheelieHead(pose, headTarget, dt, snapPose),
      clamp(-upperHang * 0.4 - hang * 0.08 - pose.visualSteer * 0.1 - look * 0.08
        + pose.exitCounter * 0.6, -0.66, 0.66),
      -upperHang * 0.46 + balance * 0.18 + pose.exitCounter * 0.38,
    );

    const cb = Math.cos(st);
    const sb = Math.sin(st);
    // Start berurutan: kaki kiri naik lebih dulu, kaki kanan menyusul setelah jeda.
    // Jam jeda baru berjalan setelah kaki kiri benar-benar terangkat (bukan sekadar
    // motor bergerak), lalu meluruh saat motor berhenti. Dengan begitu jeda kiri ->
    // kanan tetap terbaca berapa pun pelan/kencangnya start.
    const liftNow = THREE.MathUtils.smoothstep(s.speed, 0.15, 3.2); // 0 = turun, 1 = di pijakan
    if (dt > 0) {
      this.footClock = liftNow > 0.35
        ? Math.min(10, this.footClock + dt)
        : Math.max(0, this.footClock - dt * 2.5);
    }
    const rightLift = startRightFootLift(this.footClock);
    const assetArms = [];
    const assetLegs = [];
    // Punggung yang terbuka menjauhkan bahu dari stang. Sedikit rentangkan
    // ruas lengan (masih dalam proporsi rider) supaya telapak tidak lepas grip.
    const upperArmLength = this.U + wheeliePose.armExtension;
    const lowerArmLength = this.F + wheeliePose.armExtension;
    // Sumbu dari grip kiri ke kanan ikut belok bersama setang aset. Fallback
    // prosedural memakai sumbu yang sama di ruang chassis saat aset belum siap.
    const gasAxis = sockets?.leftGrip && sockets?.rightGrip
      ? sockets.rightGrip.clone().sub(sockets.leftGrip).normalize()
      : V(-Math.cos(st), 0, Math.sin(st));
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1; // +x kiri, -x kanan
      const innerArm = Math.max(0, -side * upperHang);
      const outerArm = Math.max(0, side * upperHang);
      const innerLeg = Math.max(0, -side * kneeSide);
      const outerLeg = Math.max(0, side * kneeSide);
      // tangan
      const g = this.grip[i];
      const handSocket = i === 0 ? sockets?.leftGrip : sockets?.rightGrip;
      const hand = handSocket
        ? handSocket.clone()
        : V(g.x * cb + g.z * sb, g.y + 0.012, 0.47 - g.x * sb + g.z * cb);
      // Fallback tanpa rig aset: saat wheelie bahu sedikit terbuka ke samping
      // dan ke belakang dada, sementara solver siku tetap mengejar grip yang sama.
      const sh = V(0, 0, 0).copy(this.shoulder[i])
        .add(V(side * 0.015 * stand, 0, -0.012 * stand))
        .applyMatrix4(torso.matrix);
      // Saat mengerem pergelangan menekan stang lebih ke depan dan bahu tidak
      // ditarik mendekat: lengan menahan beban hampir lurus penuh.
      const wrist = V(hand.x + side * 0.004, hand.y + 0.022, hand.z - 0.05 + brake * 0.025);
      if (i === 1) {
        // Putar pergelangan mengelilingi pusat grip, bukan menggeser telapak
        // sepanjang stang. Target jari tetap di socket sehingga IK menggulung
        // tangan kanan ke arah gas dan tetap menggenggam saat dibuka/dilepas.
        wrist.sub(hand).applyAxisAngle(gasAxis, gasTwist).add(hand);
      }
      const reach = TMP.subVectors(wrist, sh).length();
      // Saat mengerem lengan boleh mencapai stang hampir penuh: jangkauan lebih jauh
      // berarti siku lebih lurus, sesuai posisi menahan beban pengereman.
      const max = (upperArmLength + lowerArmLength) * (0.985 + 0.015 * brake * (1 - tuck));
      if (reach > max) sh.lerp(wrist, 1 - max / reach);
      // Siku luar tetap dekat bahu/tangki (tidak mengembang ke samping), siku dalam
      // turun rendah ke arah aspal. Saat lurus & tuck, kedua siku sengaja dirapatkan.
      // Saat mengerem pole siku ditarik masuk mendekati garis bahu-stang: tekukan
      // siku menyusut dan lengan tampak lurus menopang badan yang tegap.
      const armPole = V(
        side * (0.72 - tuck * 0.6 + innerArm * 1.15 - outerArm * 0.08) * (1 - 0.45 * brake),
        -0.34 - tuck * 0.1 - outerArm * 0.12 - innerArm * 0.9 + brake * 0.22,
        -0.22 + tuck * 0.17 + outerArm * 0.28 + brake * 0.14,
      );
      const el = this.solve(sh, wrist, upperArmLength, lowerArmLength, armPole, V(0, 0, 0));
      assetArms[i] = { shoulder: sh.clone(), wrist: wrist.clone(), hand: hand.clone(), pole: armPole.clone() };
      this.upper[i].scale.y = upperArmLength / this.U;
      this.fore[i].scale.y = lowerArmLength / this.F;
      this.aim(this.upper[i], sh, el);
      this.aim(this.fore[i], el, wrist);
      this.hands[i].position.copy(hand);
      this.hands[i].rotation.set(0.25, -side * 0.32 + st, side * 0.05);
      if (i === 1) this.hands[i].quaternion.premultiply(GAS_Q.setFromAxisAngle(gasAxis, gasTwist));
      // kaki
      const hp = V(0, 0, 0).copy(this.hip[i]).applyMatrix4(torso.matrix);
      // legSide: +1 = kaki kanan (sisi -x), -1 = kaki kiri (sisi +x)
      // Dua fase berurutan: lutut dibuka lebih dulu (kaki masih di pijakan), baru
      // kaki dilepas dan menggantung. Urutan dibalik otomatis saat sinyal hilang.
      const waveRaw = pose.legWave * (side === -pose.legSide ? 1 : 0);
      const { open, dangle } = legWavePhases(waveRaw);

      // Saat idle/start, kedua kaki turun dari footpeg. Begitu motor melaju, kaki kiri
      // (i = 0, sisi +x) langsung naik ke posisi balap. Kaki kanan mulai menyusul
      // setelah jeda start, melayang 0,3 dtk di tengah sebelum menapak footpeg.
      const idle = 1 - liftNow * (i === 0 ? 1 : rightLift);
      // Basis balap dari socket footpeg motor bila tersedia, agar sepatu aset
      // benar-benar menapak footpeg motor aset.
      const footSocket = i === 0 ? sockets?.leftFoot : sockets?.rightFoot;
      const ankleRide = footSocket ? footSocket.clone() : V(side * 0.225, 0.505, -0.4);
      // Tumit sedikit lebih rendah duduk di footpeg asli, bukan mengambang di atasnya.
      ankleRide.y -= 0.035;
      const ankle = ankleRide.clone().lerp(V(side * 0.255, 0.08, -0.405), idle);
      // Paha/lutut mempersiapkan tikungan baru secara kontinu; di tengah chicane
      // kedua kaki kembali ke peg dahulu, lalu lutut sisi dalam baru membuka.
      let pole = V(
        side * (0.28 + innerLeg * 1.2 + outerLeg * 0.45),
        0.14 + idle * 0.24 - innerLeg * 0.26 + outerLeg * 0.18,
        0.95 - innerLeg * 0.3 + stand * 0.14,
      );
      const off = side === this.offFoot.side ? pose.offFoot : 0;
      if (off > 0.001) {
        // Kaki keluar dari pijakan dan turun dekat aspal; lintasannya melengkung ke
        // samping supaya boot tidak menembus fairing.
        ankle.lerp(V(side * 0.42, 0.11, -0.22), off * (1 - idle));
        ankle.x += side * 0.08 * Math.sin(Math.PI * off);
        pole = pole.lerp(V(side * 0.75, 0.3, 0.9), off);
      }
      if (idle < 0.5) {
        if (open > 0.001) {
          // Fase 1: paha mengayun keluar dari tangki, lutut terbuka penuh ke
          // samping dan ujung boot memutar keluar di atas pijakan, tapi telapak
          // masih bertumpu (belum menggantung) — persis gerakan awal leg wave.
          pole = pole.lerp(V(side * 1.35, 0.2, 1.3), open);
          ankle.x += side * 0.05 * open;
          ankle.z += 0.015 * open;
        }
        if (dangle > 0.001) {
          // Fase 2: telapak lepas lalu kaki menggantung bebas di bawah-belakang
          // pijakan (seperti referensi MotoGP), bukan menendang keluar.
          ankle.lerp(ankleRide.clone().add(V(side * 0.19, -0.3, -0.1)), dangle);
          pole = pole.lerp(V(side * 0.55, 0.05, 0.55), dangle);
        }
      }

      const boot = this.boots[i];
      const thigh = this.thigh[i];
      const shin = this.shin[i];
      const knee = this.knee[i];
      // Pitch positif mengarahkan ujung boot ke bawah (tidak menengadah ke atas).
      // Tanda pitch sama untuk kedua kaki: sumbu lokal tulang foot kanan terbalik,
      // sehingga tanda berlawanan justru membuat boot kanan menengadah.
      // Selama fase membuka lutut, ujung boot ikut memutar keluar (bertumpu pada
      // bola kaki di pijakan); putaran ini memudar begitu kaki mulai menggantung.
      const qRide = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0.45, side * (0.08 + 0.3 * open * (1 - dangle)), 0),
      );
      let kn = V(0, 0, 0);

      const placeLeg = () => {
        kn = this.solve(hp, ankle, this.T, this.S, pole, kn);
        this.aim(thigh, hp, kn);
        this.aim(shin, kn, ankle);
        knee.position.copy(kn);
        boot.position.set(ankle.x, ankle.y - 0.03, ankle.z + 0.035);
        if (i === 0 && gearKick) {
          // Rider cadangan: ujung boot kiri ikut menekan turun saat perpindahan gigi.
          boot.quaternion.multiply(KICK_Q.setFromAxisAngle(AXIS_X, gearKick.amount * 0.3));
        }
        if (dangle > 0.001) {
          // Ujung sepatu menggantung ke depan-bawah dan sedikit KELUAR. Yaw positif
          // memutar ujung (+z) ke +x, jadi dikalikan `side` selalu menjauhi motor.
          const qWave = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, side * 0.35, 0, 'YXZ'));
          boot.quaternion.copy(qRide).slerp(qWave, dangle);
        } else {
          boot.quaternion.copy(qRide);
        }
        this.root.updateWorldMatrix(true, true);
      };

      const bootMinY = () => {
        const arr = boot.geometry.attributes.position.array;
        const e = boot.matrixWorld.elements;
        let min = Infinity;
        for (let k = 0; k < arr.length; k += 3) {
          const y = e[1] * arr[k] + e[5] * arr[k + 1] + e[9] * arr[k + 2] + e[13];
          if (y < min) min = y;
        }
        return min;
      };
      const kneeMinY = () => {
        const v = knee.getWorldPosition(TMP2);
        return v.y - 0.066;
      };

      // Ground clearance memakai vertex sepatu yang sebenarnya (bukan perkiraan 7 cm),
      // sehingga tidak ada bagian sepatu yang masih menembus aspal pada sudut rebah apa pun.
      placeLeg();
      for (let pass = 0; pass < 3; pass++) {
        const soleY = bootMinY();
        const sliderY = kneeMinY();
        const vertical = Math.max(0.2, this.lean.matrixWorld.elements[5]);
        if (soleY < 0.004) {
          ankle.y += (0.004 - soleY) / vertical;
        } else if (sliderY < 0.008) {
          kn.y += (0.008 - sliderY) / vertical;
          this.aim(thigh, hp, kn);
          this.aim(shin, kn, ankle);
          knee.position.copy(kn);
          this.root.updateWorldMatrix(true, true);
          continue;
        } else break;
        placeLeg();
      }
      assetLegs[i] = { ankle: ankle.clone(), pole: pole.clone(), bootQuaternion: boot.quaternion.clone() };
    }

    this.riderContacts = null;
    if (this.assetRider && assetArms[0] && assetArms[1] && assetLegs[0] && assetLegs[1]) {
      // Matriks world body sudah mutakhir (alignGroundContact + pembacaan socket di atas).
      this.bodyInverse.copy(this.body.matrixWorld).invert();
      const assetPose = this.assetRider.pose({
        torsoPosition: torso.position.clone(),
        torsoQuaternion: torso.quaternion.clone(),
        hipPosition: hipTarget.clone(),
        arms: assetArms,
        legs: assetLegs,
        lengths: { upper: upperArmLength, lower: lowerArmLength, thigh: this.T, calf: this.S },
        headPosition: this.head.position.clone(),
        headQuaternion: this.head.quaternion.clone(),
        // Tegakkan punggung atas saat roda depan naik: buka dada dari pangkal
        // tulang belakang, bukan sekadar menarik bahu dari grip. Faktor stand
        // mengikuti sudut wheelie yang sudah smooth dan nol saat mendarat/replay.
        spineFlex: 1 + tuck * TUCK_POSE.spineFlex - brake * BRAKE_POSE.spineFlex - wheeliePose.spineExtension,
        shoulderOpen: wheeliePose.shoulderOpen,
        // Biarkan clavicle tetap terbuka sambil IK meluruskan lengan ke stang.
        armStretch: Math.max(brake, stand * 0.55),
        hang: upperHang - balance * 0.12,
        hipHang: hang,
        // Baurkan kurva braking/accelerating hanya ketika sesuai postur;
        // wheelie berdiri tetap memakai IK dan kurva leaning dasar.
        tuck: tuck * (1 - stand),
        brake: brake * (1 - stand),
        exitPickup: pose.exitPickup,
        exitCounter: pose.exitCounter,
        gearKick,
        surface: this.topSurface ? this.surfaceProbe : null,
        dt: snapPose ? 0 : dt,
      });
      if (assetPose?.headPosition) this.head.position.copy(assetPose.headPosition);
      // Dada yang terlalu dekat tangki dulu diangkat solver hanya di tulang pinggang
      // (punggung tampak patah). Sebagian besar koreksi itu kini dipindahkan ke
      // putaran seluruh badan dari pinggul, menyisakan lengkung kecil yang halus.
      if (dt > 0 && assetPose?.clearance) {
        this.torsoRelief = clamp(this.torsoRelief + (assetPose.clearance.chestLift - 0.03) * 0.15 * Math.min(2, dt * 60), 0, 0.6);
      }
      this.riderContacts = assetPose?.contacts ?? null;
      // Celah dada/helm ke permukaan motor (m) + koreksi solver; berguna untuk debug/tes.
      this.riderClearance = assetPose?.clearance ?? null;
    }
  }

  clearCachedAssets() {
    for (const { motor, rider } of this.cachedAssets.values()) {
      motor.dispose();
      rider.dispose();
    }
    this.cachedAssets.clear();
  }

  dispose() {
    this.disposed = true;
    this.root.traverse((o) => {
      if (o.geometry && !o.userData.motorAsset && !o.userData.riderAsset) o.geometry.dispose();
    });
    this.disposePaddockStand();
    this.motorAsset?.dispose();
    this.assetRider?.dispose();
    this.clearCachedAssets();
    this.paint.dispose();
    for (const m of Object.values(this.M)) {
      m.map?.dispose();
      m.dispose();
    }
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const KICK_Q = new THREE.Quaternion();
const GAS_Q = new THREE.Quaternion();
const TMP = new THREE.Vector3();
const TMP2 = new THREE.Vector3();

/**
 * Paddock stand belakang sederhana. Ruang lokal: +x = moncong motor, poros roda
 * belakang di (0, axleY, 0); lengan turun ke roda kecil di lantai lalu ke gagang.
 */
function buildPaddockStand(axleY) {
  const material = new THREE.MeshStandardMaterial({ color: 0x353b47, roughness: 0.42, metalness: 0.8 });
  const group = new THREE.Group();
  group.name = 'PaddockStand';
  group.userData = { axleY, material };
  const tube = (a, b, radius = 0.015) => {
    const span = V(0, 0, 0).subVectors(b, a);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, span.length(), 10), material);
    mesh.position.copy(a).addScaledVector(span, 0.5);
    mesh.quaternion.setFromUnitVectors(UP, span.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const half = 0.205;
  const pivotX = -0.3;
  const pivotY = 0.05;
  for (const side of [-1, 1]) {
    tube(V(0, axleY - 0.02, side * half), V(pivotX, pivotY, side * half));
    tube(V(pivotX, pivotY, side * half), V(-0.62, 0.17, side * 0.11));
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16).rotateX(Math.PI / 2), material);
    wheel.position.set(pivotX, 0.045, side * (half + 0.03));
    wheel.castShadow = true;
    group.add(wheel);
  }
  tube(V(pivotX, pivotY, -half), V(pivotX, pivotY, half));
  tube(V(-0.62, 0.17, -0.11), V(-0.62, 0.17, 0.11), 0.018);
  return group;
}
