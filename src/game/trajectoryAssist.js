import * as THREE from 'three';
import { lineOffset, makeBrakePlanner } from './trajectoryPlan.js';

function writePoint(data, offset, track, i, d) {
  data[offset] = track.px[i] - track.tz[i] * d;
  data[offset + 1] = 0.027;
  data[offset + 2] = track.pz[i] + track.tx[i] * d;
  return offset + 3;
}

/** Satu pita statis di atas racing line + satu pita rem dinamis terbatas di depan motor. */
export class TrajectoryAssist {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    this.brakeAt = makeBrakePlanner(track);
    this.root = new THREE.Group();
    this.root.name = 'TrajectoryAssist';
    this.scene.add(this.root);
    const { N, px, pz, tx, tz } = track;
    const positions = new Float32Array((N + 1) * 6);
    const indices = new Uint32Array(N * 6);
    for (let i = 0; i <= N; i++) {
      const k = i % N;
      const d = lineOffset(track, k);
      for (let side = 0; side < 2; side++) {
        const off = d + (side ? 0.15 : -0.15);
        const base = i * 6 + side * 3;
        positions[base] = px[k] - tz[k] * off;
        positions[base + 1] = 0.022;
        positions[base + 2] = pz[k] + tx[k] * off;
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
    line.setIndex(new THREE.BufferAttribute(indices, 1));
    this.green = new THREE.Mesh(line, new THREE.MeshBasicMaterial({
      color: 0x2df274, transparent: true, opacity: 0.8, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, toneMapped: false, side: THREE.DoubleSide,
    }));
    this.green.name = 'RacingLine';
    this.green.renderOrder = 3;
    this.root.add(this.green);

    this.maxSegments = Math.min(N, Math.ceil(510 / track.ds) + 1);
    const brake = new THREE.BufferGeometry();
    this.brakePositions = new Float32Array(this.maxSegments * 18);
    this.brakeAttribute = new THREE.BufferAttribute(this.brakePositions, 3);
    this.brakeAttribute.setUsage(THREE.DynamicDrawUsage);
    brake.setAttribute('position', this.brakeAttribute);
    brake.setDrawRange(0, 0);
    this.red = new THREE.Mesh(brake, new THREE.MeshBasicMaterial({
      color: 0xff3628, transparent: true, opacity: 0.92, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false, side: THREE.DoubleSide,
    }));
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
    const { track, brakePositions: data } = this;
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
        count = writePoint(data, count, track, i, a - 0.26);
        count = writePoint(data, count, track, i, a + 0.26);
        count = writePoint(data, count, track, j, b - 0.26);
        count = writePoint(data, count, track, i, a + 0.26);
        count = writePoint(data, count, track, j, b + 0.26);
        count = writePoint(data, count, track, j, b - 0.26);
      }
    }
    this.red.geometry.setDrawRange(0, count / 3);
    if (count) this.brakeAttribute.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    for (const mesh of [this.green, this.red]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
