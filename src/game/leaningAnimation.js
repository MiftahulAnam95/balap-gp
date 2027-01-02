import * as THREE from 'three';

// `leaning`, `leaning braking`, and `leaning accelerating` use the same 79
// tracks, but have 41, 41, and 44 pose samples respectively. Each has a second
// identical `headlean` section with different metadata. These samples encode
// left -> upright -> right, NOT an elapsed-time playback rate.
const HEADER_SIZE = 116;
const NEXT_HEADER_SIZE = 108;
const NAME_SIZE = 64;
const KEY_OFFSET = 100;
const KEY_SIZE = 28; // quaternion xyzw, then translation xyz (little-endian f32)
const TRACK_COUNT = 79;
const PROFILES = Object.freeze({
  leaning: 41,
  'leaning braking': 41,
  'leaning accelerating': 44,
});
export const LEAN_BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'];
// PV_leg adalah target pole IK dalam klip, bukan tulang paha yang boleh ditimpa
// rotasinya: boots dan telapak tangan tetap harus bertumpu pada motor yang aktif.
const LEG_POLES = ['PV_leg_l', 'PV_leg_r'];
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

/** Decode only three known corner-pose profiles; never guess unrelated .anm layouts. */
export function parseLeaningAnimation(buffer, profile = 'leaning') {
  const frameCount = Object.hasOwn(PROFILES, profile) ? PROFILES[profile] : 0;
  const center = (frameCount - 1) / 2;
  const trackSize = NAME_SIZE + 36 + frameCount * KEY_SIZE + 4;
  const second = HEADER_SIZE + TRACK_COUNT * trackSize;
  const view = new DataView(buffer);
  if (!frameCount || view.byteLength < HEADER_SIZE || ascii(view, 0, 4) !== 'ANM'
    || view.getUint32(4, true) !== 2 || ascii(view, 8, 64) !== profile
    || view.getUint32(108, true) !== frameCount || view.getUint32(112, true) !== TRACK_COUNT
    || view.byteLength !== second + NEXT_HEADER_SIZE + TRACK_COUNT * trackSize
    || ascii(view, second, 64) !== profile.replace(/^leaning/, 'headlean')
    || view.getUint32(second + 100, true) !== frameCount
    || view.getUint32(second + 104, true) !== TRACK_COUNT) {
    throw new Error('Unsupported or truncated leaning .anm profile');
  }
  const local = new Map();
  const legPoleZ = [null, null];
  let pelvisX = null;
  let pelvisY = null;
  let pelvisZ = null;
  for (let i = 0; i < TRACK_COUNT; i++) {
    const start = HEADER_SIZE + i * trackSize;
    const name = ascii(view, start, NAME_SIZE);
    const torso = LEAN_BONES.includes(name);
    const pole = LEG_POLES.indexOf(name);
    if (!torso && pole < 0) continue;
    if (local.has(name) || (pole >= 0 && legPoleZ[pole]))
      throw new Error(`Duplicate .anm track: ${name}`);
    const quaternions = torso ? [] : null;
    if (name === 'pelvis') {
      pelvisX = new Float32Array(frameCount);
      pelvisY = new Float32Array(frameCount);
      pelvisZ = new Float32Array(frameCount);
    }
    if (pole >= 0) legPoleZ[pole] = new Float32Array(frameCount);
    for (let frame = 0; frame < frameCount; frame++) {
      const key = start + KEY_OFFSET + frame * KEY_SIZE;
      if (torso) {
        const q = new THREE.Quaternion(
          view.getFloat32(key, true), view.getFloat32(key + 4, true),
          view.getFloat32(key + 8, true), view.getFloat32(key + 12, true),
        );
        if (!Number.isFinite(q.lengthSq()) || Math.abs(q.lengthSq() - 1) > 0.01)
          throw new Error(`Invalid .anm quaternion: ${name}, frame ${frame}`);
        quaternions.push(q.normalize());
      }
      if (name === 'pelvis') {
        pelvisX[frame] = view.getFloat32(key + 16, true);
        pelvisY[frame] = view.getFloat32(key + 20, true);
        pelvisZ[frame] = view.getFloat32(key + 24, true);
        if (![pelvisX[frame], pelvisY[frame], pelvisZ[frame]].every(Number.isFinite))
          throw new Error('Invalid .anm pelvis position');
      }
      if (pole >= 0) {
        legPoleZ[pole][frame] = view.getFloat32(key + 24, true);
        if (!Number.isFinite(legPoleZ[pole][frame]))
          throw new Error(`Invalid .anm knee target: ${name}`);
      }
    }
    if (torso) local.set(name, quaternions);
  }
  if (LEAN_BONES.some((name) => !local.has(name))) throw new Error('Missing .anm torso track');
  if (legPoleZ.some((samples) => !samples)) throw new Error('Missing .anm knee target');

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
    const neutral = samples[Math.floor(center)].clone();
    if (center % 1) neutral.slerp(samples[Math.ceil(center)], 0.5);
    neutral.invert();
    deltas.set(name, samples.map((q) => q.clone().multiply(neutral).normalize()));
  }
  // Yang terukur dari referensi adalah *urutan pose*, bukan detik/FPS. Simpan
  // rentang gerak sumber agar pelvis dan target lutut bisa dinormalisasi tanpa
  // angka pose baru yang tidak ada di file. Profil 44-key bertengah di 21,5.
  const seatBottom = (pelvisY[0] + pelvisY[frameCount - 1]) * 0.5;
  const seatRise = Math.max(...pelvisY) - seatBottom;
  const kneeSpan = [legPoleZ[0][0] - sampleScalar(legPoleZ[0], center),
    legPoleZ[1][frameCount - 1] - sampleScalar(legPoleZ[1], center)];
  if (seatRise < 0.005 || kneeSpan.some((span) => span < 0.05))
    throw new Error('Unsupported .anm repositioning curve');
  // Ketiga aset yang didukung mengulang key pose yang sama di section
  // headlean. Jika suatu saat versi baru berbeda, jangan diam-diam mengabaikan
  // animasi kepala yang baru tanpa retarget/contact test khusus.
  const raw = new Uint8Array(buffer);
  for (let track = 0; track < TRACK_COUNT; track++) {
    const firstKey = HEADER_SIZE + track * trackSize + KEY_OFFSET;
    const headKey = second + NEXT_HEADER_SIZE + track * trackSize + KEY_OFFSET;
    for (let byte = 0; byte < frameCount * KEY_SIZE; byte++) {
      if (raw[firstKey + byte] !== raw[headKey + byte])
        throw new Error('Unsupported .anm headlean pose differs from leaning');
    }
  }
  return { frameCount, center, pelvisX, pelvisY, pelvisZ, seatBottom, seatRise, legPoleZ, kneeSpan, deltas };
}

function index(clip, amount) {
  return THREE.MathUtils.clamp(amount, -1, 1) * clip.center + clip.center;
}

/** C1 monotone Hermite: sambungan antar-key tidak mengubah laju pinggul mendadak. */
function scalarTangent(keys, n) {
  if (n <= 0 || n >= keys.length - 1) return 0;
  const a = keys[n] - keys[n - 1], b = keys[n + 1] - keys[n];
  return a * b > 0 ? 2 * a * b / (a + b) : 0;
}

function sampleScalar(keys, frame) {
  const i = Math.floor(frame);
  if (i >= keys.length - 1) return keys[keys.length - 1];
  const t = frame - i, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * keys[i]
    + (t3 - 2 * t2 + t) * scalarTangent(keys, i)
    + (-2 * t3 + 3 * t2) * keys[i + 1]
    + (t3 - t2) * scalarTangent(keys, i + 1);
}

/** World-space delta from the neutral sample; positive game hang reaches the final key. */
export function sampleLeaningDelta(clip, name, amount, out) {
  const sample = index(clip, amount);
  const first = Math.floor(sample);
  const frames = clip.deltas.get(name);
  if (!frames) return out.identity();
  return out.copy(frames[first]).slerp(frames[Math.min(first + 1, clip.frameCount - 1)], sample - first);
}

/** Source .anm axes are inverted relative to the glTF rig (+x in-game is left). */
export function sampleLeaningPelvisX(clip, amount) {
  return -(sampleScalar(clip.pelvisX, index(clip, amount)) - sampleScalar(clip.pelvisX, clip.center));
}

/**
 * Urutan sumber: pantat naik pada key tengah (20) sebelum lutut sisi baru
 * membuka dari target PV_leg. Dua channel independen karena paha tetap di-IK
 * menuju footpeg, bukan dipaksa memakai rotasi tulang sumber yang berbeda rig.
 */
export function sampleLeaningReposition(clip, hipAmount, kneeAmount, out = {}) {
  const hipFrame = index(clip, hipAmount);
  out.hipLift = THREE.MathUtils.clamp(
    (sampleScalar(clip.pelvisY, hipFrame) - clip.seatBottom) / clip.seatRise, 0, 1);
  out.hipForeAft = sampleScalar(clip.pelvisZ, hipFrame) - sampleScalar(clip.pelvisZ, clip.center);
  const frame = index(clip, kneeAmount);
  out.leftKnee = THREE.MathUtils.clamp(
    (sampleScalar(clip.legPoleZ[0], frame) - sampleScalar(clip.legPoleZ[0], clip.center)) / clip.kneeSpan[0], 0, 1);
  out.rightKnee = THREE.MathUtils.clamp(
    (sampleScalar(clip.legPoleZ[1], frame) - sampleScalar(clip.legPoleZ[1], clip.center)) / clip.kneeSpan[1], 0, 1);
  return out;
}

/**
 * Retarget .anm onto the *current* suit pose. Call after restoring the bind pose
 * and procedural spine, but before contact correction and hand/foot/head IK.
 * Intentionally leaves arms, legs and neck to their existing socket solvers.
 */
export function createLeaningLayer(clip, suitScene, root, variants = {}) {
  if (!clip) return () => {};
  const entries = LEAN_BONES.map((name) => ({
    name, bone: suitScene.getObjectByName(name), base: new THREE.Quaternion(),
  }));
  const pelvis = entries[0].bone;
  const basis = new THREE.Quaternion();
  const inverseBasis = new THREE.Quaternion();
  const sample = new THREE.Quaternion();
  const alternative = new THREE.Quaternion();
  const mix = new THREE.Quaternion();
  const world = new THREE.Quaternion();
  const parent = new THREE.Quaternion();

  return (hipHang, upperHang, tuck = 0, brake = 0) => {
    if (Math.abs(hipHang) <= 0.001 && Math.abs(upperHang) <= 0.001) return;
    // Gunakan envelope tuck/rem yang SUDAH ada untuk memilih pose referensi;
    // key dalam .anm tetap koordinat lean, bukan detik atau fase baru. Rem
    // mengambil prioritas saat keduanya aktif. Wheelie sudah dimatikan di caller.
    // Saat pickup dada/helm dapat sudah hampir lurus sedangkan pinggul masih
    // bergeser: varian gas dipakai di APEX/exit yang masih benar-benar miring,
    // bukan saat visor sedang melintasi bibir windscreen dekat posisi tegak.
    const accelMix = variants.accelerating
      ? THREE.MathUtils.clamp(tuck, 0, 1)
        * THREE.MathUtils.smoothstep(Math.abs(upperHang), 0.08, 0.35) : 0;
    const brakeMix = variants.braking ? THREE.MathUtils.clamp(brake, 0, 1) : 0;
    // Klip menggeser pelvis sampai ~21 cm, sementara game juga menggantung
    // rider dari jok. Ambil residu lateral saja; Y/Z tetap milik solver jok,
    // target PV_leg normal tetap milik IK kaki agar kedua boot pada footpeg.
    if (pelvis) {
      let x = sampleLeaningPelvisX(clip, hipHang);
      if (accelMix) x = THREE.MathUtils.lerp(x,
        sampleLeaningPelvisX(variants.accelerating, hipHang), accelMix);
      if (brakeMix) x = THREE.MathUtils.lerp(x,
        sampleLeaningPelvisX(variants.braking, hipHang), brakeMix);
      pelvis.position.x += x * 0.15;
    }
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
      if (accelMix) sample.slerp(sampleLeaningDelta(
        variants.accelerating, entry.name, amount, alternative), accelMix);
      if (brakeMix) sample.slerp(sampleLeaningDelta(
        variants.braking, entry.name, amount, alternative), brakeMix);
      mix.identity().slerp(sample, weight);
      world.copy(basis).multiply(mix).multiply(inverseBasis).multiply(entry.base);
      entry.bone.parent.getWorldQuaternion(parent);
      entry.bone.quaternion.copy(parent.invert().multiply(world)).normalize();
      entry.bone.updateMatrixWorld(true);
    }
  };
}
