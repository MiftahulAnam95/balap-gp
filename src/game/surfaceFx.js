import * as THREE from 'three';
import { SURFACE } from './track.js';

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
  droplets: palette(0xa0cfe4, 0xc8e5f1, 0x87afc4),
  waterMist: palette(0xa1c4d7, 0xc1dce8, 0x90b4ca),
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
  constructor(geometry, material, max, { drag, bounce, flutter = 0, layFlat = false }) {
    this.max = max;
    this.drag = drag;
    this.bounce = bounce;
    this.flutter = flutter;
    this.layFlat = layFlat;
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
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vTint * (0.82 + 0.36 * n), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/** Debu: billboard lembut yang mengembang, melambat, lalu memudar. */
class Dust {
  constructor(max) {
    this.max = max;
    this.items = [];
    this.next = 0;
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
      uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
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
    const damping = Math.exp(-1.3 * dt);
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

/** Hujan lembut di dekat motor, tanpa ribuan draw call atau objek tiap tetes. */
class Rain {
  constructor(max = 210) {
    this.max = max;
    this.positions = new Float32Array(max * 6);
    this.geometry = new THREE.BufferGeometry();
    const attribute = new THREE.BufferAttribute(this.positions, 3);
    attribute.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', attribute);
    this.mesh = new THREE.LineSegments(this.geometry, new THREE.LineBasicMaterial({
      color: 0xb2cfe1, transparent: true, opacity: 0.28, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.ready = false;
  }

  reset() {
    this.ready = false;
    this.mesh.visible = false;
  }

  update(dt, bike) {
    if (dt <= 0) return;
    for (let i = 0; i < this.max; i++) {
      const o = i * 6;
      let x = this.positions[o];
      let y = this.positions[o + 1];
      let z = this.positions[o + 2];
      if (!this.ready || y < 0.5 || Math.hypot(x - bike.x, z - bike.z) > 24) {
        x = bike.x + rand(-18, 18);
        y = rand(1.4, 12);
        z = bike.z + rand(-18, 18);
      } else {
        x += 0.8 * dt;
        y -= 16 * dt;
        z += 1.1 * dt;
      }
      this.positions[o] = x;
      this.positions[o + 1] = y;
      this.positions[o + 2] = z;
      this.positions[o + 3] = x - 0.05;
      this.positions[o + 4] = y + 0.46;
      this.positions[o + 5] = z - 0.07;
    }
    this.ready = this.mesh.visible = true;
    this.geometry.attributes.position.needsUpdate = true;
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
    this.drops = new Debris(chunkGeometry(4.4, 0.32), solid({ flatShading: true, emissive: 0x244052, emissiveIntensity: 0.25 }), 900, { drag: 1.8, bounce: 0 });
    this.spray = new Dust(350);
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
   */
  update(dt, s, hint) {
    // Lompatan posisi (reset, seek replay, ganti sesi): buang partikel lama.
    if (this.last && Math.hypot(s.x - this.last.x, s.z - this.last.z) > 6 + s.speed * dt * 3) this.clear();
    this.last = { x: s.x, z: s.z };
    if (dt <= 0) return;

    const heading = s.course - (s.slip || 0);
    for (const wheel of this.wheels) {
      const x = s.x + Math.sin(heading) * wheel.z;
      const z = s.z + Math.cos(heading) * wheel.z;
      this.track.locate(x, z, hint, this.loc);
      const surface = this.track.surfaceAt(this.loc.i, this.loc.d);
      const lifted = wheel.key === 'front' ? s.wheelie > 0.03 : s.wheelie < -0.03;
      if (isLoose(surface) && !lifted) this.emit(wheel, surface, x, z, dt, s);
      if (this.wet && (surface === SURFACE.TRACK || surface === SURFACE.RUNOFF) && !lifted) this.emitWater(wheel, x, z, dt, s);
      wheel.x = x;
      wheel.zw = z;
      wheel.seen = true;
      wheel.surface = lifted ? SURFACE.TRACK : surface;
    }
    if (this.wet) this.rain.update(dt, s);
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
      if ((surface === SURFACE.TRACK || surface === SURFACE.RUNOFF) && !(wheel.key === 'front' && s.wheelie > 0.03)) this.emitWater(wheel, x, z, dt, s);
      wheel.x = x;
      wheel.zw = z;
      wheel.seen = true;
    }
  }

  emitWater(wheel, x, z, dt, s) {
    const speed = s.speed ?? s.v ?? 0;
    const rear = wheel.key === 'rear';
    const intensity = smoothstep(speed, 2, 27) * (rear ? 1 : 0.68);
    const total = (wheel.acc.water || 0) + (rear ? 170 : 100) * intensity * dt * this.density;
    const count = Math.floor(total);
    wheel.acc.water = total - count;
    for (let i = 0; i < count; i++) {
      const u = wheel.seen ? Math.random() : 1;
      this.spawnWater(wheel.seen ? wheel.x + (x - wheel.x) * u : x,
        wheel.seen ? wheel.zw + (z - wheel.zw) * u : z, rear, s);
    }
  }

  spawnWater(x, z, rear, s) {
    const speed = s.speed ?? s.v ?? 0;
    const angle = s.course - (s.slip || 0);
    const fx = Math.sin(angle), fz = Math.cos(angle);
    const side = rand(-2.7, 2.7) + (s.lean || 0) * 0.8;
    const along = speed * rand(0.12, 0.4) - rand(0.5, rear ? 4.8 : 2.5);
    const vx = fx * along - fz * side;
    const vz = fz * along + fx * side;
    const color = pick(COLORS.droplets);
    const radius = rand(0.011, 0.033);
    this.drops.spawn([
      x + rand(-0.1, 0.1), rear ? rand(0.05, 0.25) : rand(0.04, 0.15), z + rand(-0.1, 0.1),
      vx, rear ? rand(2.4, 5.5) : rand(1.1, 3.2), vz,
      0, 0, 0, 0, 0, 0,
      radius, radius * rand(0.8, 1.6), radius,
      0, rand(0.25, 0.65), 0.008,
      color.r, color.g, color.b,
    ]);
    // Semburan air yang menyelubungi ban belakang dan naik ke buritan motor.
    if (Math.random() < (rear ? 0.23 : 0.1)) {
      const y = rear ? rand(0.22, 0.9) : rand(0.15, 0.4);
      this.spray.spawn({
        x: x - fx * 0.22, y, z: z - fz * 0.22,
        vx: vx * 0.36, vy: rand(0.4, 1.6), vz: vz * 0.36,
        floor: 0.01, age: 0, life: rand(0.3, 0.72),
        size0: rear ? rand(0.15, 0.3) : 0.13,
        size1: rear ? rand(0.75, 1.35) : rand(0.35, 0.7),
        alpha: rear ? rand(0.26, 0.43) : rand(0.18, 0.28),
        rotation: rand(0, Math.PI * 2), spin: rand(-2, 2), seed: Math.random(),
        color: pick(COLORS.waterMist),
      });
    }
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
