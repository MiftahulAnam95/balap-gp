import * as THREE from 'three';

// The supplied .anm contains two sections, `leaning` and `headlean`. Their 41
// quaternion/translation samples are identical; the latter differs in metadata.
// Only the first section is used. No reliable timestamps are present: treat the
// samples as a pose curve (left -> upright -> right), not timed playback.
const HEADER_SIZE = 116;
const NAME_SIZE = 64;
const KEY_OFFSET = 100;
const KEY_SIZE = 28; // quaternion xyzw, then translation xyz (little-endian f32)
const FRAME_COUNT = 41;
const TRACK_COUNT = 79;
const TRACK_SIZE = NAME_SIZE + 36 + FRAME_COUNT * KEY_SIZE + 4;
const CENTER = (FRAME_COUNT - 1) / 2;
export const LEAN_BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'];
const PARENT = {
  spine_01: 'pelvis',
  spine_02: 'spine_01',
  spine_03: 'spine_02',
  clavicle_l: 'spine_03',
  clavicle_r: 'spine_03',
};

function ascii(view, offset, length) {
  let name = '';
  for (let i = 0; i < length; i++) {
    const code = view.getUint8(offset + i);
    if (!code) break;
    if (code > 127) throw new Error('Invalid .anm track name');
    name += String.fromCharCode(code);
  }
  return name;
}

/** Decode the *known* leaning section; fail closed rather than guessing other .anm layouts. */
export function parseLeaningAnimation(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < HEADER_SIZE || ascii(view, 0, 4) !== 'ANM'
    || view.getUint32(4, true) !== 2 || ascii(view, 8, 8) !== 'leaning'
    || view.getUint32(108, true) !== FRAME_COUNT || view.getUint32(112, true) !== TRACK_COUNT
    || view.byteLength < HEADER_SIZE + TRACK_COUNT * TRACK_SIZE) {
    throw new Error('Unsupported or truncated leaning.anm');
  }

  const local = new Map();
  let pelvisX = null;
  for (let i = 0; i < TRACK_COUNT; i++) {
    const start = HEADER_SIZE + i * TRACK_SIZE;
    const name = ascii(view, start, NAME_SIZE);
    if (!LEAN_BONES.includes(name)) continue;
    if (local.has(name)) throw new Error(`Duplicate .anm track: ${name}`);
    const quaternions = [];
    if (name === 'pelvis') pelvisX = new Float32Array(FRAME_COUNT);
    for (let frame = 0; frame < FRAME_COUNT; frame++) {
      const key = start + KEY_OFFSET + frame * KEY_SIZE;
      const q = new THREE.Quaternion(
        view.getFloat32(key, true), view.getFloat32(key + 4, true),
        view.getFloat32(key + 8, true), view.getFloat32(key + 12, true),
      );
      if (!Number.isFinite(q.lengthSq()) || Math.abs(q.lengthSq() - 1) > 0.01)
        throw new Error(`Invalid .anm quaternion: ${name}, frame ${frame}`);
      quaternions.push(q.normalize());
      if (name === 'pelvis') {
        pelvisX[frame] = view.getFloat32(key + 16, true);
        if (!Number.isFinite(pelvisX[frame])) throw new Error('Invalid .anm pelvis position');
      }
    }
    local.set(name, quaternions);
  }
  if (LEAN_BONES.some((name) => !local.has(name))) throw new Error('Missing .anm torso track');

  // Relative WORLD rotations are retargeted onto the current procedural pose.
  // Merely assigning local .anm quaternions would flip the glTF bind skeleton;
  // multiplying local differences would double-rotate children and break IK.
  const world = new Map();
  const deltas = new Map();
  for (const name of LEAN_BONES) {
    const samples = local.get(name).map((q, frame) => PARENT[name]
      ? world.get(PARENT[name])[frame].clone().multiply(q).normalize()
      : q.clone());
    world.set(name, samples);
    const neutral = samples[CENTER].clone().invert();
    deltas.set(name, samples.map((q) => q.clone().multiply(neutral).normalize()));
  }
  return { frameCount: FRAME_COUNT, pelvisX, deltas };
}

function index(amount) {
  return THREE.MathUtils.clamp(amount, -1, 1) * CENTER + CENTER;
}

/** World-space delta from the neutral sample; positive game hang goes to frame 40. */
export function sampleLeaningDelta(clip, name, amount, out) {
  const sample = index(amount);
  const first = Math.floor(sample);
  const frames = clip.deltas.get(name);
  if (!frames) return out.identity();
  return out.copy(frames[first]).slerp(frames[Math.min(first + 1, FRAME_COUNT - 1)], sample - first);
}

/** Source .anm axes are inverted relative to the glTF rig (+x in-game is left). */
export function sampleLeaningPelvisX(clip, amount) {
  const sample = index(amount);
  const first = Math.floor(sample);
  return -(THREE.MathUtils.lerp(clip.pelvisX[first], clip.pelvisX[Math.min(first + 1, FRAME_COUNT - 1)], sample - first)
    - clip.pelvisX[CENTER]);
}

/**
 * Retarget .anm onto the *current* suit pose. Call after restoring the bind pose
 * and procedural spine, but before contact correction and hand/foot/head IK.
 * Intentionally leaves arms, legs and neck to their existing socket solvers.
 */
export function createLeaningLayer(clip, suitScene, root) {
  if (!clip) return () => {};
  const entries = LEAN_BONES.map((name) => ({
    name, bone: suitScene.getObjectByName(name), base: new THREE.Quaternion(),
  }));
  const pelvis = entries[0].bone;
  const basis = new THREE.Quaternion();
  const inverseBasis = new THREE.Quaternion();
  const sample = new THREE.Quaternion();
  const mix = new THREE.Quaternion();
  const world = new THREE.Quaternion();
  const parent = new THREE.Quaternion();

  return (hipHang, upperHang) => {
    if (Math.abs(hipHang) <= 0.001 && Math.abs(upperHang) <= 0.001) return;
    // The clip already shifts its pelvis by ~21 cm; the game also hangs the
    // rider off its seat. Blend only a small lateral residual, never its y/z,
    // so the seat-height and footpeg contact solvers remain authoritative.
    if (pelvis) pelvis.position.x += sampleLeaningPelvisX(clip, hipHang) * 0.15;
    root.updateWorldMatrix(true, true);
    root.getWorldQuaternion(basis);
    inverseBasis.copy(basis).invert();
    // Capture the entire base pose BEFORE modifying any parent bone; otherwise
    // each child would inherit the parent delta twice.
    for (const entry of entries) if (entry.bone) entry.bone.getWorldQuaternion(entry.base);
    for (const entry of entries) {
      if (!entry.bone) continue;
      const amount = entry.name === 'pelvis' ? hipHang : upperHang;
      const weight = entry.name.startsWith('clavicle') ? 0.2 : 0.35;
      sampleLeaningDelta(clip, entry.name, amount, sample);
      mix.identity().slerp(sample, weight);
      world.copy(basis).multiply(mix).multiply(inverseBasis).multiply(entry.base);
      entry.bone.parent.getWorldQuaternion(parent);
      entry.bone.quaternion.copy(parent.invert().multiply(world)).normalize();
      entry.bone.updateMatrixWorld(true);
    }
  };
}
