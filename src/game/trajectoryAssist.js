import * as THREE from 'three';
import { lineOffset, makeBrakePlanner } from './trajectoryPlan.js';

/** Penanda hanya milik sesi balap live; jeda masih menampilkan lintasan, replay tidak. */
export function trajectoryAssistVisible(enabled, phase) {
  return enabled === true && (phase === 'running' || phase === 'paused');
}

/** Alpha map kecil: tepi cat memudar dan permukaannya sedikit aus, bukan pita neon rata. */
function paintWear() {
  const width = 32;
  const height = 64;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const across = (x + 0.5) / width;
      const edge = THREE.MathUtils.smoothstep(Math.min(across, 1 - across), 0.02, 0.18);
      const grain = ((x * 31 + y * 17 + x * y * 7) % 97) / 96;
      const alpha = Math.round(255 * edge * (0.84 + 0.16 * grain));
      const index = (y * width + x) * 4;
      // Three.js membaca kanal hijau alphaMap, bukan kanal alpha tekstur.
      pixels[index] = pixels[index + 1] = pixels[index + 2] = alpha;
      pixels[index + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat);
  map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

function paintMaterial(color, alphaMap, polygonOffsetFactor) {
  return new THREE.MeshStandardMaterial({
    color, alphaMap, roughness: 1, metalness: 0,
    transparent: true, opacity: 0.5, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor, side: THREE.DoubleSide,
  });
}

function writePoint(data, uv, offset, track, i, d, across, along) {
  const vertex = offset / 3;
  data[offset] = track.px[i] - track.tz[i] * d;
  data[offset + 1] = 0.018;
  data[offset + 2] = track.pz[i] + track.tx[i] * d;
  uv[vertex * 2] = across;
  uv[vertex * 2 + 1] = along;
  return offset + 3;
}

/** Satu marka statis di atas racing line + satu zona rem dinamis terbatas di depan motor. */
export class TrajectoryAssist {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    this.brakeAt = makeBrakePlanner(track);
    this.root = new THREE.Group();
    this.root.name = 'TrajectoryAssist';
    this.scene.add(this.root);
    this.wear = paintWear();
    const { N, px, pz, tx, tz, ds } = track;
    const positions = new Float32Array((N + 1) * 6);
    const normals = new Float32Array((N + 1) * 6);
    const uv = new Float32Array((N + 1) * 4);
    const indices = new Uint32Array(N * 6);
    for (let i = 0; i <= N; i++) {
      const k = i % N;
      const d = lineOffset(track, k);
      for (let side = 0; side < 2; side++) {
        const off = d + (side ? 0.14 : -0.14);
        const base = i * 6 + side * 3;
        positions[base] = px[k] - tz[k] * off;
        positions[base + 1] = 0.014;
        positions[base + 2] = pz[k] + tx[k] * off;
        normals[base + 1] = 1;
        uv[i * 4 + side * 2] = side;
        uv[i * 4 + side * 2 + 1] = i * ds / 3;
      }
      if (i === N) continue;
      const a = i * 2;
      indices[i * 6] = a;
      indices[i * 6 + 1] = a + 1;
      indices[i * 6 + 2] = a + 2;
      indices[i * 6 + 3] = a + 1;
      indices[i * 6 + 4] = a + 3;
      indices[i * 6 + 5] = a + 2;
    }
    const line = new THREE.BufferGeometry();
    line.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    line.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    line.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    line.setIndex(new THREE.BufferAttribute(indices, 1));
    this.green = new THREE.Mesh(line, paintMaterial(0x83bda8, this.wear, -1));
    this.green.name = 'RacingLine';
    this.green.renderOrder = 3;
    this.root.add(this.green);

    this.maxSegments = Math.min(N, Math.ceil(510 / ds) + 1);
    const brake = new THREE.BufferGeometry();
    this.brakePositions = new Float32Array(this.maxSegments * 18);
    this.brakeUv = new Float32Array(this.maxSegments * 12);
    const brakeNormals = new Float32Array(this.maxSegments * 18);
    for (let i = 1; i < brakeNormals.length; i += 3) brakeNormals[i] = 1;
    this.brakeAttribute = new THREE.BufferAttribute(this.brakePositions, 3);
    this.brakeAttribute.setUsage(THREE.DynamicDrawUsage);
    this.brakeUvAttribute = new THREE.BufferAttribute(this.brakeUv, 2);
    this.brakeUvAttribute.setUsage(THREE.DynamicDrawUsage);
    brake.setAttribute('position', this.brakeAttribute);
    brake.setAttribute('normal', new THREE.BufferAttribute(brakeNormals, 3));
    brake.setAttribute('uv', this.brakeUvAttribute);
    brake.setDrawRange(0, 0);
    this.red = new THREE.Mesh(brake, paintMaterial(0xd48a76, this.wear, -2));
    this.red.name = 'BrakeZone';
    this.red.renderOrder = 4;
    this.red.frustumCulled = false; // pita dinamis tidak memerlukan bounding sphere per pembaruan
    this.root.add(this.red);
    this.elapsed = 1;
  }

  /** Warna hanya di ruas yang perlu direm dalam 510 m di depan; ~8 Hz, tanpa alokasi per frame. */
  update(dt, s, speed, condition, force = false) {
    if (!this.root.visible) return;
    this.elapsed += Math.max(0, dt);
    if (!force && this.elapsed < 0.125) return;
    this.elapsed = 0;
    const { track, brakePositions: data, brakeUv: uv } = this;
    const { N, ds, length } = track;
    const first = Math.floor(((((s || 0) % length) + length) % length) / ds) % N;
    let count = 0;
    if (Number.isFinite(speed) && speed >= 8) {
      for (let step = 0; step < this.maxSegments; step++) {
        const i = (first + step) % N;
        if (!this.brakeAt(i, speed, condition)) continue;
        const j = (i + 1) % N;
        const a = lineOffset(track, i);
        const b = lineOffset(track, j);
        const start = i * ds / 3;
        const end = (i + 1) * ds / 3;
        count = writePoint(data, uv, count, track, i, a - 0.25, 0, start);
        count = writePoint(data, uv, count, track, i, a + 0.25, 1, start);
        count = writePoint(data, uv, count, track, j, b - 0.25, 0, end);
        count = writePoint(data, uv, count, track, i, a + 0.25, 1, start);
        count = writePoint(data, uv, count, track, j, b + 0.25, 1, end);
        count = writePoint(data, uv, count, track, j, b - 0.25, 0, end);
      }
    }
    this.red.geometry.setDrawRange(0, count / 3);
    if (count) {
      this.brakeAttribute.needsUpdate = true;
      this.brakeUvAttribute.needsUpdate = true;
    }
  }

  dispose() {
    this.root.removeFromParent();
    for (const mesh of [this.green, this.red]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.wear.dispose();
  }
}
