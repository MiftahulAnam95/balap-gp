import * as THREE from 'three';
import { HALF_WIDTH } from './track.js';

// Hanya beberapa ruas sirkuit yang mengumpulkan air. Jalur sisanya lembap,
// tetapi tidak berubah menjadi cermin sepanjang empat kilometer.
const cache = new WeakMap();
const sections = [28, 0.13, 0.27, 0.42, 0.56, 0.71, 0.85];
const fract = (n) => n - Math.floor(n);
const random = (seed) => fract(Math.sin(seed * 12.9898) * 43758.5453);
const wrap = (s, length) => ((s % length) + length) % length;

export function puddlesForTrack(track) {
  if (cache.has(track)) return cache.get(track);
  const salt = [...track.id].reduce((n, c) => n * 7 + c.charCodeAt(0), 0) % 997;
  const spots = [];
  for (let group = 0; group < sections.length; group++) {
    const base = group === 0 ? sections[group] : sections[group] * track.length;
    for (let j = 0; j < 3; j++) {
      const key = salt + group * 19 + j * 5;
      const s = wrap(base + (j - 1) * 11 + (random(key + 1) - 0.5) * 5, track.length);
      const d = THREE.MathUtils.clamp((j - 1) * 2.8 + (random(key + 2) - 0.5) * 2.2,
        -HALF_WIDTH + 2, HALF_WIDTH - 2);
      const along = 5.5 + random(key + 3) * 4.5;
      const across = 0.8 + random(key + 4) * 0.95;
      const { x, z } = track.pose(s, d);
      spots.push({ s, d, along, across, x, z });
    }
  }
  // Pitlane tetap dapat memantulkan lingkungan, tetapi hanya di dua titik
  // yang jauh dari pit entry/exit dan dinding pemisah.
  if (track.pitlane && track.pit) {
    for (const fraction of [0.36, 0.7]) {
      const s = wrap(track.pitlane.start + track.pitlane.length * fraction, track.length);
      const i = Math.floor(s / track.ds) % track.N;
      if (!track.pit.active[i]) continue;
      const d = track.pit.out[i] - track.pit.side * 2.6;
      const { x, z } = track.pose(s, d);
      spots.push({ s, d, along: 6, across: 0.95, x, z });
    }
  }
  cache.set(track, spots);
  return spots;
}

/** 0 = film air tipis, 1 = tengah genangan; dipakai juga untuk tenaga semburan ban. */
export function puddleDepthAt(track, s, d) {
  let depth = 0;
  const position = wrap(s, track.length);
  for (const spot of puddlesForTrack(track)) {
    const ds = Math.abs(position - spot.s);
    const along = Math.min(ds, track.length - ds) / spot.along;
    if (along >= 1 || Math.abs(d - spot.d) >= spot.across) continue;
    const r = Math.hypot(along, (d - spot.d) / spot.across);
    depth = Math.max(depth, 1 - THREE.MathUtils.smoothstep(r, 0.45, 1));
  }
  return depth;
}

/** Fan elips tak beraturan mengikuti tikungan dan tetap di dalam lebar aspal. */
export function puddleGeometry(track) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const segments = 16;
  for (const spot of puddlesForTrack(track)) {
    const start = positions.length / 3;
    positions.push(spot.x, 0, spot.z);
    uvs.push(0.5, 0.5);
    for (let i = 0; i <= segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      const uneven = 1 + 0.085 * Math.sin(angle * 3 + spot.s) + 0.065 * Math.cos(angle * 5 - spot.d);
      const length = Math.cos(angle) * spot.along * uneven;
      const width = Math.sin(angle) * spot.across * uneven;
      const { x, z } = track.pose(spot.s + length, spot.d + width);
      positions.push(x, 0, z);
      uvs.push(0.5 + Math.cos(angle) * 0.5, 0.5 + Math.sin(angle) * 0.5);
      if (i < segments) indices.push(start, start + i + 2, start + i + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
