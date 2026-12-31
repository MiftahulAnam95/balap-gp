import * as THREE from 'three';
import { SURFACE } from './track.js';
import { puddleDepthAt } from './wetPuddles.js';

/**
 * Partikel ban di rumput & gravel: kerikil, helai rumput, gumpalan tanah, dan debu.
 * Dipancarkan per roda dari keadaan motor (posisi, arah, kecepatan, selip, rem), jadi
 * bekerja sama persis di balapan, replay (termasuk 0,5x/2x dan pause), dan mode foto.
 */

const { clamp, smoothstep } = THREE.MathUtils;
const rand = (a, b) => a + Math.random() * (b - a);

/** Tinggi permukaan visual: hamparan rumput 3 cm di bawah aspal (lihat environment.js). */
export const surfaceHeight = (surface) => (surface === SURFACE.GRASS ? -0.03 : 0);
const isLoose = (surface) => surface === SURFACE.GRASS || surface === SURFACE.GRAVEL;

// Laju partikel per detik pada intensitas 1.
const RATES = {
  [SURFACE.GRAVEL]: { rear: { stone: 320, dust: 55 }, front: { stone: 110, dust: 18 } },
  [SURFACE.GRASS]: { rear: { blade: 340, clod: 100, dust: 26 }, front: { blade: 110, clod: 28, dust: 8 } },
};
const palette = (...hex) => hex.map((h) => new THREE.Color(h));
const COLORS = {
  // Sedikit lebih kontras daripada tekstur tanahnya supaya terbaca saat melayang.
  stone: palette(0xb8935e, 0x8f7350, 0xe3cb9e, 0x6f6252, 0xa89c88, 0xefe2c4),
  blade: palette(0x7fa03a, 0x9cbc48, 0x55702a, 0xb4b85c, 0x6f9234, 0xc0ac60),
  clod: palette(0x5a4330, 0x6e5238, 0x3f3026, 0x7f6040),
  // Debu selalu lebih terang daripada gravel/rumput di bawahnya.
  dustGravel: palette(0xe6d6b6, 0xdcc8a2, 0xefe4cc),
  dustGrass: palette(0xb3a27c, 0xa0946c, 0xc2b28c),
  droplets: palette(0xa8b9c1, 0xc0ccd0, 0x98adb8),
  waterMist: palette(0xaab7bd, 0xc8d1d3, 0x9faeb5),
};
const pick = (list) => list[(Math.random() * list.length) | 0];

/** Batu/gumpalan low-poly tak beraturan (radius ~1). */
function chunkGeometry(detailSeed, radiusJitter) {
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    // Deterministik per posisi agar vertex yang berimpit tetap menyatu.
    const h = Math.sin(p.getX(i) * 12.9 + p.getY(i) * 78.2 + p.getZ(i) * 37.7 + detailSeed) * 43758.5;
    const k = 1 + (h - Math.floor(h) - 0.5) * radiusJitter;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Helai rumput: pita meruncing dan sedikit melengkung, panjang 1 (sumbu y). */
function bladeGeometry() {
  const geometry = new THREE.PlaneGeometry(1, 1, 1, 3);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5;
    p.setXYZ(i, p.getX(i) * (1 - t * 0.85), p.getY(i), 0.22 * t * t);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// Kolom data per serpihan.
const [PX, PY, PZ, VX, VY, VZ, RX, RY, RZ, WX, WY, WZ, SX, SY, SZ, AGE, LIFE, FLOOR, CR, CG, CB] = Array.from({ length: 21 }, (_, i) => i);
const FIELDS = 21;

/** Kolam serpihan padat (InstancedMesh): gravitasi, hambatan udara, pantulan, lalu diam. */
class Debris {
  constructor(geometry, material, max, { drag, bounce, flutter = 0, layFlat = false, expireOnImpact = false }) {
    this.max = max;
    this.drag = drag;
    this.bounce = bounce;
    this.flutter = flutter;
    this.layFlat = layFlat;
    this.expireOnImpact = expireOnImpact;
    this.count = 0;
    this.next = 0;
    this.data = new Float32Array(max * FIELDS);
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, COLORS.stone[0]); // alokasikan atribut warna sebelum shader dikompilasi
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  spawn(values) {
    // Kolam penuh: timpa secara bergilir.
    const index = this.count < this.max ? this.count++ : (this.next = (this.next + 1) % this.max);
    this.data.set(values, index * FIELDS);
  }

  update(dt, matrix, position, quaternion, euler, scale) {
    const d = this.data;
    const damping = Math.exp(-this.drag * dt);
    const colors = this.mesh.instanceColor.array;
    for (let i = 0; i < this.count; ) {
      const o = i * FIELDS;
      d[o + AGE] += dt;
      if (d[o + AGE] >= d[o + LIFE]) {
        this.count--;
        if (i < this.count) d.copyWithin(o, this.count * FIELDS, (this.count + 1) * FIELDS);
        continue;
      }
      if (dt > 0) {
        d[o + VY] -= 9.81 * dt;
        if (this.flutter && d[o + PY] > d[o + FLOOR] + 0.03) {
          d[o + VX] += (Math.random() - 0.5) * this.flutter * dt;
          d[o + VZ] += (Math.random() - 0.5) * this.flutter * dt;
        }
        d[o + VX] *= damping;
        d[o + VY] *= damping;
        d[o + VZ] *= damping;
        d[o + PX] += d[o + VX] * dt;
        d[o + PY] += d[o + VY] * dt;
        d[o + PZ] += d[o + VZ] * dt;
        d[o + RX] += d[o + WX] * dt;
        d[o + RY] += d[o + WY] * dt;
        d[o + RZ] += d[o + WZ] * dt;
        const floor = d[o + FLOOR] + (this.layFlat ? 0.006 : d[o + SY] * 0.6);
        if (d[o + PY] < floor) {
          if (this.expireOnImpact) {
            this.count--;
            if (i < this.count) d.copyWithin(o, this.count * FIELDS, (this.count + 1) * FIELDS);
            continue; // air tidak menetap sebagai batu biru di atas aspal
          }
          d[o + PY] = floor;
          if (this.bounce && d[o + VY] < -0.8) {
            d[o + VY] *= -this.bounce;
            d[o + VX] *= 0.55;
            d[o + VZ] *= 0.55;
            d[o + WX] *= 0.6;
            d[o + WZ] *= 0.6;
          } else {
            d[o + VX] = d[o + VY] = d[o + VZ] = d[o + WX] = d[o + WY] = d[o + WZ] = 0;
            if (this.layFlat) {
              d[o + RX] = -Math.PI / 2;
              d[o + RY] = 0;
            }
          }
        }
      }
      // Mengecil di 25% akhir umur supaya tidak hilang mendadak.
      const fade = clamp((1 - d[o + AGE] / d[o + LIFE]) * 4, 0, 1);
      position.set(d[o + PX], d[o + PY], d[o + PZ]);
      quaternion.setFromEuler(euler.set(d[o + RX], d[o + RY], d[o + RZ]));
      scale.set(d[o + SX] * fade, d[o + SY] * fade, d[o + SZ] * fade);
      this.mesh.setMatrixAt(i, matrix.compose(position, quaternion, scale));
      colors[i * 3] = d[o + CR];
      colors[i * 3 + 1] = d[o + CG];
      colors[i * 3 + 2] = d[o + CB];
      i++;
    }
    if (this.count || this.mesh.count) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
    this.mesh.count = this.count;
  }
}

// Air bukan gravel berwarna biru: tiap tetes adalah filament semi-transparan
// yang menghadap kamera, memanjang searah kecepatan aktual dan hilang saat
// menyentuh aspal. Satu draw call dipakai untuk semua motor (termasuk lawan).
const WATER_VERTEX = /* glsl */ `
  attribute vec3 offset;
  attribute vec3 velocity;
  attribute vec4 params; // lebar, panjang, alpha, cadangan
  attribute vec3 tint;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vAlpha;
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = viewMatrix * vec4(offset, 1.0);
    vec2 motion = (viewMatrix * vec4(velocity, 0.0)).xy;
    vec2 along = length(motion) > 0.02 ? normalize(motion) : vec2(0.0, 1.0);
    // Basis (across, along) harus CCW: kalau terbalik, seluruh filament
    // terkena back-face culling dan partikel ada tetapi tidak pernah terlihat.
    vec2 across = vec2(along.y, -along.x);
    mvPosition.xy += across * position.x * params.x + along * position.y * params.y;
    vUv = uv;
    vTint = tint;
    vAlpha = params.z * smoothstep(0.4, 1.4, -mvPosition.z)
      * (1.0 - smoothstep(15.0, 30.0, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const WATER_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vAlpha;
  uniform float opacity;
  #include <fog_pars_fragment>
  void main() {
    vec2 edge = abs(vUv * 2.0 - 1.0);
    float shape = (1.0 - smoothstep(0.18, 1.0, edge.x))
      * (1.0 - smoothstep(0.48, 1.0, edge.y));
    float alpha = opacity * vAlpha * shape;
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(vTint, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

class WaterDrops {
  constructor(max) {
    this.max = max;
    this.count = 0;
    this.next = 0;
    this.data = new Float32Array(max * FIELDS);
    const quad = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    geometry.setAttribute('uv', quad.attributes.uv);
    for (const [name, size] of [['offset', 3], ['velocity', 3], ['params', 4], ['tint', 3]]) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), opacity: { value: 0.39 } },
      vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT,
      transparent: true, depthWrite: false, fog: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    this.expireOnImpact = true;
  }

  spawn(values) {
    const index = this.count < this.max ? this.count++ : (this.next = (this.next + 1) % this.max);
    this.data.set(values, index * FIELDS);
  }

  update(dt) {
    const d = this.data;
    const { offset, velocity, params, tint } = this.mesh.geometry.attributes;
    const drag = Math.exp(-1.2 * dt);
    let n = 0;
    for (let i = 0; i < this.count;) {
      const o = i * FIELDS;
      d[o + AGE] += dt;
      if (dt > 0) {
        d[o + VY] -= 9.81 * dt;
        d[o + VX] *= drag; d[o + VY] *= drag; d[o + VZ] *= drag;
        d[o + PX] += d[o + VX] * dt;
        d[o + PY] += d[o + VY] * dt;
        d[o + PZ] += d[o + VZ] * dt;
      }
      if (d[o + AGE] >= d[o + LIFE] || d[o + PY] < d[o + FLOOR] + 0.004) {
        this.count--;
        if (i < this.count) d.copyWithin(o, this.count * FIELDS, (this.count + 1) * FIELDS);
        continue;
      }
      const fade = Math.min(1, d[o + AGE] / 0.025) * (1 - d[o + AGE] / d[o + LIFE]) ** 0.65;
      offset.setXYZ(n, d[o + PX], d[o + PY], d[o + PZ]);
      velocity.setXYZ(n, d[o + VX], d[o + VY], d[o + VZ]);
      params.setXYZW(n, d[o + SX], d[o + SY], d[o + SZ] * fade, 0);
      tint.setXYZ(n, d[o + CR], d[o + CG], d[o + CB]);
      n++;
      i++;
    }
    if (n || this.mesh.geometry.instanceCount) {
      offset.needsUpdate = velocity.needsUpdate = params.needsUpdate = tint.needsUpdate = true;
    }
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }
}

const DUST_VERTEX = /* glsl */ `
  attribute vec3 offset;
  attribute vec4 params; // diameter, alpha, rotasi, seed
  attribute vec3 tint;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vAlpha;
  varying float vSeed;
  varying float vHeight;
  #include <fog_pars_vertex>
  void main() {
    float c = cos(params.z);
    float s = sin(params.z);
    vec2 corner = mat2(c, s, -s, c) * position.xy * params.x;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 world = offset + right * corner.x + up * corner.y;
    vec4 mvPosition = viewMatrix * vec4(world, 1.0);
    vUv = uv;
    vTint = tint;
    vSeed = params.w;
    vHeight = world.y;
    // Pudar hanya bila menempel ke lensa (kamera chase menembus awan debu).
    vAlpha = params.y * smoothstep(0.25, 1.6, -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const DUST_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vAlpha;
  varying float vSeed;
  varying float vHeight;
  uniform float mist;
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    float n = noise(vUv * 4.0 + vSeed * 17.0) * 0.65 + noise(vUv * 9.0 - vSeed * 7.0) * 0.35;
    float edge = length(vUv * 2.0 - 1.0);
    float r = edge + (n - 0.5) * 0.9;
    // Topeng (1 - edge) tanpa noise menjamin tepi quad selalu transparan (tidak kotak).
    float alpha = vAlpha * (1.0 - smoothstep(0.35, 1.05, r)) * (1.0 - smoothstep(0.7, 1.0, edge)) * smoothstep(-0.05, 0.25, vHeight);
    if (mist > 0.5) {
      // Mist ban adalah untaian tipis, bukan bulatan putih ala asap kartun.
      vec2 q = vUv * 2.0 - 1.0;
      float wisp = exp(-15.0 * q.x * q.x - 3.0 * q.y * q.y);
      alpha = vAlpha * 0.82 * wisp * (0.78 + 0.22 * n)
        * (1.0 - smoothstep(0.76, 1.0, edge)) * smoothstep(-0.03, 0.16, vHeight);
    }
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vTint * (mist > 0.5 ? 1.0 : 0.82 + 0.36 * n), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/** Debu: billboard lembut yang mengembang, melambat, lalu memudar. */
class Dust {
  constructor(max, mist = false) {
    this.max = max;
    this.items = [];
    this.next = 0;
    // Kabut air mengikuti slipstream motor; debu gravel/rumput tetap melambat
    // seperti sebelumnya agar tidak melayang menembus kamera chase.
    this.drag = mist ? 0.55 : 1.3;
    const quad = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    geometry.setAttribute('uv', quad.attributes.uv);
    for (const [name, size] of [['offset', 3], ['params', 4], ['tint', 3]]) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), mist: { value: mist ? 1 : 0 } },
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      fog: true,
      transparent: true,
      depthWrite: false,
      // Alpha target tidak diubah: alpha 0 motor tetap menjadi penanda motion blur.
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  spawn(item) {
    if (this.items.length < this.max) this.items.push(item);
    else this.items[(this.next = (this.next + 1) % this.max)] = item;
  }

  update(dt) {
    const { offset, params, tint } = this.mesh.geometry.attributes;
    const damping = Math.exp(-this.drag * dt);
    let n = 0;
    for (let i = 0; i < this.items.length; ) {
      const d = this.items[i];
      d.age += dt;
      if (d.age >= d.life) {
        this.items[i] = this.items[this.items.length - 1];
        this.items.pop();
        continue;
      }
      d.vx *= damping;
      d.vy *= damping;
      d.vz *= damping;
      d.x += (d.vx + 0.35) * dt; // angin ringan
      d.y += (d.vy + 0.08) * dt;
      d.z += (d.vz + 0.15) * dt;
      const t = d.age / d.life;
      const size = d.size0 + (d.size1 - d.size0) * (1 - (1 - t) * (1 - t));
      offset.setXYZ(n, d.x, Math.max(d.y, d.floor + size * 0.24), d.z);
      params.setXYZW(n, size, d.alpha * Math.min(1, d.age / 0.05) * (1 - t) ** 1.2, d.rotation + d.spin * d.age, d.seed);
      tint.setXYZ(n, d.color.r, d.color.g, d.color.b);
      n++;
      i++;
    }
    if (n || this.mesh.geometry.instanceCount) offset.needsUpdate = params.needsUpdate = tint.needsUpdate = true;
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }
}

// Dua segmen per tetes dengan ujung transparan: bukan garis seragam berwarna
// biru. Shader memudarkan tetes terlalu dekat maupun jauh dari lensa.
const RAIN_VERTEX = /* glsl */ `
  attribute float fade;
  varying float vFade;
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float distanceToCamera = -mvPosition.z;
    vFade = fade * smoothstep(0.65, 1.55, distanceToCamera) * (1.0 - smoothstep(17.0, 31.0, distanceToCamera));
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const RAIN_FRAGMENT = /* glsl */ `
  varying float vFade;
  #include <fog_pars_fragment>
  void main() {
    if (vFade < 0.004) discard;
    gl_FragColor = vec4(0.77, 0.81, 0.83, vFade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/** Guyuran hujan Wet Race: banyak streak halus, bukan garis putih/kain hujan. */
class Rain {
  constructor(max = globalThis.matchMedia?.('(pointer: coarse)').matches ? 920 : 1600) {
    this.max = max;
    this.positions = new Float32Array(max * 12); // empat titik: ujung, tengah, tengah, ujung
    this.fades = new Float32Array(max * 4);
    this.lengths = new Float32Array(max);
    this.strengths = new Float32Array(max);
    this.geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(this.positions, 3);
    const fade = new THREE.BufferAttribute(this.fades, 1);
    position.setUsage(THREE.DynamicDrawUsage);
    fade.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', position);
    this.geometry.setAttribute('fade', fade);
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      vertexShader: RAIN_VERTEX, fragmentShader: RAIN_FRAGMENT,
      transparent: true, depthWrite: false, fog: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.LineSegments(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.ready = false;
  }

  reset() {
    this.ready = false;
    this.mesh.visible = false;
  }

  update(dt, bike, camera = null, cut = false) {
    if (dt <= 0 && !(camera && cut)) return;
    // Balapan langsung tetap memakai volume di sekitar motor. Replay TV/heli dapat
    // berada ratusan meter darinya: isi frustum lensa tanpa menambah pool partikel.
    // Tetes hidup dalam world space dan baru diisi ulang saat keluar volume/cut.
    if (camera) camera.updateMatrixWorld();
    const m = camera?.matrixWorld.elements;
    const cx = camera?.position.x ?? 0;
    const cy = camera?.position.y ?? 0;
    const cz = camera?.position.z ?? 0;
    const tanY = camera ? Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) : 0;
    const tanX = tanY * (camera?.aspect ?? 1);
    for (let i = 0; i < this.max; i++) {
      const o = i * 12;
      let x = this.positions[o];
      let y = this.positions[o + 1];
      let z = this.positions[o + 2];
      const rx = x - cx, ry = y - cy, rz = z - cz;
      const depth = camera ? -(rx * m[8] + ry * m[9] + rz * m[10]) : 0;
      const outside = camera
        ? depth < 1 || depth > 30
          || Math.abs(rx * m[0] + ry * m[1] + rz * m[2]) > depth * tanX * 2.3 + 0.8
          || Math.abs(rx * m[4] + ry * m[5] + rz * m[6]) > depth * tanY * 2.3 + 0.8
        : Math.hypot(x - bike.x, z - bike.z) > 20;
      if (!this.ready || cut || y < 0.35 || outside) {
        if (camera) {
          // Sampling merata dalam sudut pandang: lensa TV sempit tetap punya
          // guyuran yang terlihat, sementara lensa heli dan onboard tidak kosong.
          // Pilih hanya ketinggian di atas aspal (rejeksi murah, tanpa alokasi).
          for (let attempt = 0; attempt < 4; attempt++) {
            const d = rand(camera.fov < 20 ? 9 : 3, 27);
            const side = rand(-2, 2) * d * tanX;
            const up = rand(-2, 2) * d * tanY;
            x = cx - m[8] * d + m[0] * side + m[4] * up;
            y = cy - m[9] * d + m[1] * side + m[5] * up;
            z = cz - m[10] * d + m[2] * side + m[6] * up;
            if (y >= 0.45) break;
          }
          y = Math.max(0.45, y);
        } else {
          const angle = rand(0, Math.PI * 2);
          const radius = Math.sqrt(Math.random()) * 15;
          x = bike.x + Math.cos(angle) * radius;
          z = bike.z + Math.sin(angle) * radius;
          y = rand(1.5, 10);
        }
        this.lengths[i] = rand(0.28, 0.6);
        this.strengths[i] = rand(0.17, 0.275);
      } else {
        x += 0.8 * dt;
        y -= 16 * dt;
        z += 1.1 * dt;
      }
      // Telephoto memperbesar garis dekat lensa: perpendek streak agar tidak
      // menjadi sapuan putih panjang. Normal/gameplay tetap memakai ukuran lama.
      const length = this.lengths[i] * (camera ? clamp(camera.fov / 44, 0.14, 1) : 1);
      const slant = length * clamp((bike.speed ?? bike.v ?? 0) / 95, 0, 1) * 0.38;
      const dx = Math.sin(bike.course || 0) * slant + length * 0.07;
      const dz = Math.cos(bike.course || 0) * slant + length * 0.09;
      const p = this.positions;
      p[o] = x; p[o + 1] = y; p[o + 2] = z;
      p[o + 3] = p[o + 6] = x + dx * 0.42;
      p[o + 4] = p[o + 7] = y + length * 0.42;
      p[o + 5] = p[o + 8] = z + dz * 0.42;
      p[o + 9] = x + dx; p[o + 10] = y + length; p[o + 11] = z + dz;
      const a = i * 4;
      this.fades[a] = this.fades[a + 3] = 0;
      this.fades[a + 1] = this.fades[a + 2] = this.strengths[i];
    }
    this.ready = this.mesh.visible = true;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.fade.needsUpdate = true;
  }
}

export class SurfaceFX {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    // Perangkat sentuh: partikel lebih sedikit agar frame rate tetap terjaga.
    this.density = globalThis.matchMedia?.('(pointer: coarse)').matches ? 0.55 : 1;
    // Alpha 0 (seperti motor) membuat serpihan tetap tajam, tidak ikut motion blur latar.
    const solid = (options) => {
      const material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, ...options });
      material.blending = THREE.NoBlending;
      material.opacity = 0;
      return material;
    };
    this.stones = new Debris(chunkGeometry(1.7, 0.7), solid({ flatShading: true }), 1100, { drag: 0.35, bounce: 0.34 });
    this.clods = new Debris(chunkGeometry(8.3, 0.9), solid({ flatShading: true }), 420, { drag: 0.7, bounce: 0.15 });
    this.blades = new Debris(bladeGeometry(), solid({ side: THREE.DoubleSide }), 900, { drag: 3, bounce: 0, flutter: 9, layFlat: true });
    this.dust = new Dust(420);
    // Satu kolam bersama untuk pemain dan AI; ponsel tetap memakai batas yang
    // lebih kecil walau debit semburan Wet Race diperbesar.
    this.drops = new WaterDrops(this.density < 1 ? 1100 : 1700);
    this.spray = new Dust(this.density < 1 ? 320 : 640, true);
    this.rain = new Rain();
    this.wet = false;
    this.rivalWheels = new Map();
    this.group = new THREE.Group();
    this.group.name = 'SurfaceFX';
    this.group.add(this.stones.mesh, this.clods.mesh, this.blades.mesh, this.dust.mesh, this.drops.mesh, this.spray.mesh, this.rain.mesh);
    scene.add(this.group);
    this.wheels = [
      { z: -0.7, key: 'rear', acc: {}, x: 0, zw: 0, surface: SURFACE.TRACK, seen: false },
      { z: 0.74, key: 'front', acc: {}, x: 0, zw: 0, surface: SURFACE.TRACK, seen: false },
    ];
    this.loc = {};
    this.last = null;
    this.matrix = new THREE.Matrix4();
    this.position = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.euler = new THREE.Euler();
    this.scale = new THREE.Vector3();
  }

  setTrack(track) {
    this.track = track;
    this.clear();
  }

  setWet(wet) {
    if (this.wet === Boolean(wet)) return;
    this.wet = Boolean(wet);
    this.clear();
  }

  clear() {
    this.stones.count = this.clods.count = this.blades.count = this.drops.count = 0;
    this.dust.items.length = this.spray.items.length = 0;
    this.rain.reset();
    this.rivalWheels.clear();
    this.last = null;
    for (const wheel of this.wheels) {
      wheel.seen = false;
      wheel.surface = SURFACE.TRACK;
      wheel.acc = {};
    }
    this.integrate(0);
  }

  /**
   * @param {number} dt detik simulasi (0 = beku: pause)
   * @param {{x:number,z:number,course:number,slip:number,speed:number,lean:number,wheelie:number,
   *   throttle:number,brake:number,brakeR:number,wheelspin:number}} s keadaan motor
   * @param {number} hint indeks garis tengah lintasan di dekat motor
   * @param {THREE.Camera|null} rainCamera hanya untuk replay, setelah kamera diperbarui
   * @param {boolean} cameraCut seed ulang hujan saat cut/seek, juga bila sedang jeda
   */
  update(dt, s, hint, rainCamera = null, cameraCut = false) {
    // Lompatan posisi (reset, seek replay, ganti sesi): buang partikel lama.
    if (this.last && Math.hypot(s.x - this.last.x, s.z - this.last.z) > 6 + s.speed * dt * 3) this.clear();
    this.last = { x: s.x, z: s.z };
    if (dt <= 0) {
      if (this.wet && rainCamera && (cameraCut || !this.rain.ready)) this.rain.update(0, s, rainCamera, true);
      return;
    }

    const heading = s.course - (s.slip || 0);
    for (const wheel of this.wheels) {
      const x = s.x + Math.sin(heading) * wheel.z;
      const z = s.z + Math.cos(heading) * wheel.z;
      this.track.locate(x, z, hint, this.loc);
      const surface = this.track.surfaceAt(this.loc.i, this.loc.d);
      const lifted = wheel.key === 'front' ? s.wheelie > 0.03 : s.wheelie < -0.03;
      if (isLoose(surface) && !lifted) this.emit(wheel, surface, x, z, dt, s);
      if (this.wet && (surface === SURFACE.TRACK || surface === SURFACE.RUNOFF) && !lifted) this.emitWater(wheel, x, z, dt, s, surface);
      wheel.x = x;
      wheel.zw = z;
      wheel.seen = true;
      wheel.surface = lifted ? SURFACE.TRACK : surface;
    }
    if (this.wet) this.rain.update(dt, s, rainCamera, cameraCut);
    this.integrate(dt);
  }

  /** Lawan memakai kolam droplet/mist yang sama, tanpa mengalokasikan FX lengkap per motor. */
  emitRivalWater(dt, s, hint, key) {
    if (!this.wet || dt <= 0) return;
    let wheels = this.rivalWheels.get(key);
    if (!wheels) {
      wheels = [
        { z: -0.7, key: 'rear', acc: {}, seen: false },
        { z: 0.74, key: 'front', acc: {}, seen: false },
      ];
      this.rivalWheels.set(key, wheels);
    }
    const heading = s.course - (s.slip || 0);
    for (const wheel of wheels) {
      const x = s.x + Math.sin(heading) * wheel.z;
      const z = s.z + Math.cos(heading) * wheel.z;
      if (wheel.seen && Math.hypot(x - wheel.x, z - wheel.zw) > 6 + (s.speed ?? s.v ?? 0) * dt * 3) {
        wheel.seen = false;
        wheel.acc = {};
      }
      this.track.locate(x, z, hint, this.loc);
      const surface = this.track.surfaceAt(this.loc.i, this.loc.d);
      const lifted = wheel.key === 'front' ? s.wheelie > 0.03 : s.wheelie < -0.03;
      if ((surface === SURFACE.TRACK || surface === SURFACE.RUNOFF) && !lifted) this.emitWater(wheel, x, z, dt, s, surface);
      wheel.x = x;
      wheel.zw = z;
      wheel.seen = true;
    }
  }

  emitWater(wheel, x, z, dt, s, surface) {
    const speed = s.speed ?? s.v ?? 0;
    const rear = wheel.key === 'rear';
    // Hujan deras meninggalkan cukup air di aspal biasa untuk membentuk fan
    // di belakang ban. Genangan aktual tetap jauh lebih deras; run-off lebih
    // kering dan ban yang terangkat tidak memanggil fungsi ini.
    const depth = surface === SURFACE.TRACK ? puddleDepthAt(this.track, this.loc.s, this.loc.d) : 0;
    const wetness = (surface === SURFACE.RUNOFF ? 0.16 : 0.32) + depth * 0.68;
    // Di kecepatan tinggi fan makin padat; ia tetap nol saat ban berhenti.
    const speedBoost = 1 + 0.45 * smoothstep(speed, 28, 65);
    const intensity = smoothstep(speed, 3, 28) * speedBoost * (rear ? 1 : 0.55) * wetness;
    // Tetes digambar sebagai filament transparan, bukan InstancedMesh kerikil.
    const total = (wheel.acc.water || 0) + (rear ? 760 : 390) * intensity * dt * this.density;
    const count = Math.floor(total);
    wheel.acc.water = total - count;
    for (let i = 0; i < count; i++) {
      const u = wheel.seen ? Math.random() : 1;
      this.spawnWater(wheel.seen ? wheel.x + (x - wheel.x) * u : x,
        wheel.seen ? wheel.zw + (z - wheel.zw) * u : z, rear, s, depth);
    }
    // Kabut tipis memakai laju sendiri, bukan satu gumpalan besar untuk
    // setiap tetes. Akumulator menjaganya halus pada frame rate rendah.
    const mistTotal = (wheel.acc.mist || 0) + (rear ? 240 : 80) * intensity * dt * this.density;
    const mistCount = Math.floor(mistTotal);
    wheel.acc.mist = mistTotal - mistCount;
    for (let i = 0; i < mistCount; i++) {
      const u = wheel.seen ? Math.random() : 1;
      this.spawnWaterMist(wheel.seen ? wheel.x + (x - wheel.x) * u : x,
        wheel.seen ? wheel.zw + (z - wheel.zw) * u : z, rear, s, depth);
    }
  }

  spawnWater(x, z, rear, s, depth) {
    const speed = s.speed ?? s.v ?? 0;
    const angle = s.course - (s.slip || 0);
    const fx = Math.sin(angle), fz = Math.cos(angle);
    // Air meninggalkan kedua tepi ban dan membuka kipas ke samping, bukan
    // tertutup siluet roda di chase cam. Genangan melebarkan dan mengangkatnya.
    const sign = Math.random() < 0.5 ? -1 : 1;
    const side = sign * (rear ? rand(1.8, 4) : rand(0.9, 2.5)) * (0.85 + depth * 0.4)
      - (s.lean || 0) * 0.35;
    // Selisih laju terhadap ban tetap kecil dalam slipstream, agar kipas air
    // tidak langsung lolos di bawah kamera chase saat motor melaju kencang.
    const along = Math.max(0, speed - rand(2.5, 7.8) - rand(0.2, rear ? 1.2 : 0.8));
    const vx = fx * along - fz * side;
    const vz = fz * along + fx * side;
    const color = pick(COLORS.droplets);
    const width = rand(0.01, 0.016) + depth * Math.random() ** 3 * 0.006;
    const behind = rear ? rand(0.05, 0.13) : 0;
    const edge = sign * (rear ? 0.12 : 0.07);
    this.drops.spawn([
      x - fx * behind - fz * edge + rand(-0.055, 0.055), rand(0.08, 0.18) + depth * 0.06,
      z - fz * behind + fx * edge + rand(-0.055, 0.055),
      vx, (rear ? rand(2.5, 4.8) : rand(0.8, 1.9)) + depth * rand(0.5, 1.3), vz,
      0, 0, 0, 0, 0, 0,
      width, width * rand(2.1, 3.2) + clamp(speed / 90, 0, 1) * 0.015, rand(0.65, 0.9),
      0, rear ? rand(0.27, 0.46) : rand(0.2, 0.36), 0.008,
      color.r, color.g, color.b,
    ]);
  }

  spawnWaterMist(x, z, rear, s, depth) {
    const angle = s.course - (s.slip || 0);
    const fx = Math.sin(angle), fz = Math.cos(angle);
    // Kipas kabut halus melayang dalam slipstream dekat motor pada kecepatan
    // tinggi, bukan tercecer di bawah kamera chase setelah sepersekian detik.
    const speed = s.speed ?? s.v ?? 0;
    const drift = Math.max(0, speed - rand(2, 6));
    const sign = Math.random() < 0.5 ? -1 : 1;
    const side = sign * (rear ? rand(0.9, 2.4) : rand(0.5, 1.3)) * (1 + depth * 0.45);
    const edge = sign * (rear ? 0.15 : 0.07);
    this.spray.spawn({
      x: x - fx * 0.22 - fz * edge, y: (rear ? rand(0.28, 0.44) : rand(0.14, 0.27)) + depth * 0.14,
      z: z - fz * 0.22 + fx * edge,
      vx: fx * drift - fz * side,
      vy: (rear ? rand(1.8, 3.1) + clamp(speed / 65, 0, 1) * 0.7 : rand(0.8, 1.6))
        + depth * (rear ? 0.8 : 0.3),
      vz: fz * drift + fx * side,
      floor: 0.01, age: 0, life: rear ? rand(0.35, 0.58) : rand(0.24, 0.42),
      size0: rear ? rand(0.1, 0.16) : rand(0.05, 0.09),
      size1: (rear ? rand(0.33, 0.5) : rand(0.14, 0.24)) + depth * (rear ? 0.2 : 0.09),
      alpha: (rear ? rand(0.1, 0.17) : rand(0.055, 0.1)) * (0.85 + depth * 0.3),
      // Untaian kabut condong sedikit, tetapi tidak menjadi cakram asap acak.
      rotation: rear ? rand(-0.55, 0.55) : rand(-0.8, 0.8),
      spin: rand(-0.7, 0.7), seed: Math.random(),
      color: pick(COLORS.waterMist),
    });
  }

  emit(wheel, surface, x, z, dt, s) {
    const rear = wheel.key === 'rear';
    const v = s.speed;
    // Selip roda belakang (gas/rem belakang) atau rem depan menambah semburan.
    const slip = rear
      ? clamp((s.wheelspin || 0) * 1.3 + (v > 2 ? (s.brakeR || 0) * 0.8 : 0) + (v < 9 ? s.throttle * 0.6 : 0), 0, 1.2)
      : v > 3 ? (s.brake || 0) * 0.4 : 0;
    const rolling = smoothstep(v, 1.2, 20) * (0.75 + 0.55 * clamp(v / 55, 0, 1));
    const intensity = Math.min(1.8, rolling + slip * 0.8);
    if (intensity <= 0.01) return;

    // Baru masuk permukaan lepas dengan cepat: semburan awal saat ban "menghantam" tepi.
    const entry = wheel.seen && !isLoose(wheel.surface) && v > 8 ? Math.min(v, 60) / 60 : 0;
    const rates = RATES[surface][wheel.key];
    for (const kind in rates) {
      const total = (wheel.acc[kind] || 0) + (rates[kind] * intensity * dt + rates[kind] * 0.12 * entry) * this.density;
      const count = Math.floor(total);
      wheel.acc[kind] = total - count;
      for (let i = 0; i < count; i++) {
        // Sebar sepanjang jejak frame ini agar tidak menggumpal pada kecepatan tinggi.
        const u = Math.random();
        const sx = wheel.seen ? wheel.x + (x - wheel.x) * u : x;
        const sz = wheel.seen ? wheel.zw + (z - wheel.zw) * u : z;
        this.spawn(kind, surface, sx, sz, rear, s);
      }
    }
  }

  spawn(kind, surface, x, z, rear, s) {
    const v = s.speed;
    const floor = surface === SURFACE.GRASS ? -0.03 : 0.003;
    const fx = Math.sin(s.course);
    const fz = Math.cos(s.course);
    // Kanan motor = (-fz, fx). Roda belakang melempar ke belakang (lebih kuat saat selip).
    // Sebagian serpihan terbawa puncak ban (bergerak maju lebih cepat) dan melayang dekat motor.
    const along = v * (rear ? rand(0.3, 0.86) : rand(0.35, 0.8)) - (rear ? rand(0.3, 2) + (s.wheelspin || 0) * 6 : rand(0, 0.8));
    const side = rand(-0.5, 0.5) * (2.4 + v * 0.11) - (s.lean || 0) * 1.4; // saat rebah, terlempar ke luar tikungan
    const vx = fx * along - fz * side;
    const vz = fz * along + fx * side;
    const px = x + rand(-0.07, 0.07);
    const pz = z + rand(-0.07, 0.07);
    const py = floor + rand(0.02, 0.12);
    // "Ekor ayam": roda belakang melempar lebih tinggi daripada roda depan.
    const lift = (rear ? rand(0.8, 2.8 + Math.min(v, 55) * 0.05) : rand(0.5, 2.2)) * clamp(0.35 + v / 18, 0.35, 1);

    if (kind === 'dust') {
      const gravel = surface === SURFACE.GRAVEL;
      const carry = v * rand(0.08, 0.45); // sebagian debu ikut tersedot di belakang motor
      const spread = rand(-1.8, 1.8);
      this.dust.spawn({
        x: px,
        y: floor + rand(0.12, 0.4),
        z: pz,
        vx: fx * carry - fz * spread,
        vy: rand(0.4, 1.5),
        vz: fz * carry + fx * spread,
        floor,
        age: 0,
        life: gravel ? rand(1.3, 2.8) : rand(0.8, 1.7),
        size0: rand(0.45, 0.75),
        size1: gravel ? rand(2.2, 3.6) : rand(1.2, 2.2),
        alpha: (gravel ? rand(0.52, 0.78) : rand(0.42, 0.62)) * clamp(v / 14, 0.45, 1),
        rotation: rand(0, Math.PI * 2),
        spin: rand(-0.8, 0.8),
        seed: Math.random(),
        color: pick(gravel ? COLORS.dustGravel : COLORS.dustGrass),
      });
      return;
    }

    let sx;
    let sy;
    let sz;
    let pool;
    let color;
    let life;
    if (kind === 'stone') {
      const r = 0.012 + Math.random() ** 2.5 * 0.028; // kebanyakan kerikil kecil, sesekali besar
      [sx, sy, sz] = [r * rand(0.8, 1.35), r * rand(0.6, 1), r * rand(0.8, 1.35)];
      pool = this.stones;
      color = pick(COLORS.stone);
      life = rand(1.1, 2.6);
    } else if (kind === 'clod') {
      const r = rand(0.016, 0.045);
      [sx, sy, sz] = [r, r * rand(0.5, 0.9), r * rand(0.7, 1.3)];
      pool = this.clods;
      color = pick(COLORS.clod);
      life = rand(1, 2.2);
    } else {
      [sx, sy, sz] = [rand(0.012, 0.021), rand(0.06, 0.14), 0.05];
      pool = this.blades;
      color = pick(COLORS.blade);
      life = rand(1.1, 2.4);
    }
    pool.spawn([
      px, py, pz,
      vx, kind === 'blade' ? lift * 1.25 : lift, vz,
      rand(-3, 3), rand(-3, 3), rand(-3, 3),
      rand(-18, 18), rand(-12, 12), rand(-18, 18),
      sx, sy, sz,
      0, life, floor,
      color.r, color.g, color.b,
    ]);
  }

  integrate(dt) {
    for (const pool of [this.stones, this.clods, this.blades, this.drops])
      pool.update(dt, this.matrix, this.position, this.quaternion, this.euler, this.scale);
    this.dust.update(dt);
    this.spray.update(dt);
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of this.group.children) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      if (mesh.isInstancedMesh) mesh.dispose();
    }
  }
}
