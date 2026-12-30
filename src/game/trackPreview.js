import { LAYOUTS, createTrack } from './track.js';

export const TRACK_IDS = Object.keys(LAYOUTS);

const cache = new Map();

/** Ringkasan sirkuit untuk menu: data lintasan saja, tanpa membangun dunia 3D. */
export function trackPreview(id) {
  if (cache.has(id)) return cache.get(id);
  const t = createTrack(id);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  let path = '';
  for (let i = 0; i < t.N; i += 6) {
    const x = t.px[i];
    const z = t.pz[i];
    path += `${path ? 'L' : 'M'}${x.toFixed(0)} ${z.toFixed(0)}`;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const pad = Math.max(x1 - x0, z1 - z0) * 0.05;
  const preview = {
    id,
    name: t.name.replace(/^Sirkuit /, '').replace(/ International Circuit$/, ''),
    length: t.length,
    corners: t.corners.length,
    path: `${path}Z`,
    viewBox: [x0 - pad, z0 - pad, x1 - x0 + pad * 2, z1 - z0 + pad * 2].map(Math.round).join(' '),
  };
  cache.set(id, preview);
  return preview;
}
