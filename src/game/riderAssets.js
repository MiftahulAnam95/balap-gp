import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { cloneSkinned } from './assetClone.js';
import { stepTankSafePole, tankSafeArmPole } from './armTankConstraint.js';
import { fitHelmetPair } from './helmetSizing.js';
import { createHelmetArms } from './riderHelmetArms.js';
import { normalizeClass } from './classes.js';
import { findRider } from './riders.js';
import { chestContactMargin, helmetContactRelease } from './riderPose.js';
import { capTexture, textureLimit } from './textureBudget.js';
import { createLeaningLayer, parseLeaningAnimation } from './leaningAnimation.js';
import leaningAnimationUrl from '../../rider animation/leaning.anm?url';
import leaningBrakingUrl from '../../rider animation/leaning_braking.anm?url';
import leaningAcceleratingUrl from '../../rider animation/leaning_accelerating.anm?url';
// Model suit Alpinestars/Dainese mengikuti rider, sementara atlas teksturnya
// tetap milik masing-masing rider. Moto2/Moto3 memakai suit Alpinestars dan helm Arai.
import alpinestarsSuitModelUrl from '../../bahan 3d/shared/suit/alpinestars/suit001_male.gltf?url';
import alpinestarsSuitBinaryUrl from '../../bahan 3d/shared/suit/alpinestars/suit001_male.bin?url';
import daineseSuitModelUrl from '../../bahan 3d/shared/suit/dainese/suit002_male.gltf?url';
import daineseSuitBinaryUrl from '../../bahan 3d/shared/suit/dainese/suit002_male.bin?url';
import marcSuitUrl from '../../bahan 3d/motogp/riders texture/Marc-Marquez/T_Suit_121_BC.png?url';
import fabioSuitUrl from '../../bahan 3d/motogp/riders texture/Fabio-Quartararo/T_Suit_109_BC.png?url';
import joanSuitUrl from '../../bahan 3d/motogp/riders texture/Joan-Mir/T_Suit_115_BC.png?url';
import marcoSuitUrl from '../../bahan 3d/motogp/riders texture/Marco-Bezzecchi/T_Suit_119_BC.png?url';
import pedroSuitUrl from '../../bahan 3d/motogp/riders texture/Pedro-Acosta/T_Suit_126_BC.png?url';
import alpinestarsBootsModelUrl from '../../bahan 3d/shared/boots/alpinestars/boots024.gltf?url';
import alpinestarsBootsBinaryUrl from '../../bahan 3d/shared/boots/alpinestars/boots024.bin?url';
import daineseBootsModelUrl from '../../bahan 3d/shared/boots/dainese/boots_047.gltf?url';
import daineseBootsBinaryUrl from '../../bahan 3d/shared/boots/dainese/boots_047.bin?url';
import marcBootsUrl from '../../bahan 3d/motogp/riders texture/Marc-Marquez/T_Boots_121_BC.png?url';
import fabioBootsUrl from '../../bahan 3d/motogp/riders texture/Fabio-Quartararo/T_Boots_109_BC.png?url';
import joanBootsUrl from '../../bahan 3d/motogp/riders texture/Joan-Mir/T_Boots_115_BC.png?url';
import marcoBootsUrl from '../../bahan 3d/motogp/riders texture/Marco-Bezzecchi/T_Boots_119_BC.png?url';
import pedroBootsUrl from '../../bahan 3d/motogp/riders texture/Pedro-Acosta/T_Boots_126_BC.png?url';
import shoeiHelmetModelUrl from '../../bahan 3d/shared/helmet/shoei/helmet078.gltf?url';
import shoeiHelmetBinaryUrl from '../../bahan 3d/shared/helmet/shoei/helmet078.bin?url';
import hjcHelmetModelUrl from '../../bahan 3d/shared/helmet/hjc/helmet065_nospoiler.gltf?url';
import hjcHelmetBinaryUrl from '../../bahan 3d/shared/helmet/hjc/helmet065_nospoiler.bin?url';
import kabutoHelmetModelUrl from '../../bahan 3d/shared/helmet/kabuto/helmet055_spoiler.gltf?url';
import kabutoHelmetBinaryUrl from '../../bahan 3d/shared/helmet/kabuto/helmet055_spoiler.bin?url';
import agvHelmetModelUrl from '../../bahan 3d/shared/helmet/agv/helmet031_spoiler.gltf?url';
import agvHelmetBinaryUrl from '../../bahan 3d/shared/helmet/agv/helmet031_spoiler.bin?url';
import alpinestarsHelmetModelUrl from '../../bahan 3d/shared/helmet/alpinestars/helmet_003.gltf?url';
import alpinestarsHelmetBinaryUrl from '../../bahan 3d/shared/helmet/alpinestars/helmet_003.bin?url';
import marcHelmetUrl from '../../bahan 3d/motogp/riders texture/Marc-Marquez/T_Helmet_121_BC.png?url';
import fabioHelmetUrl from '../../bahan 3d/motogp/riders texture/Fabio-Quartararo/T_Helmet_109_BC.png?url';
import joanHelmetUrl from '../../bahan 3d/motogp/riders texture/Joan-Mir/T_Helmet_115_BC.png?url';
import marcoHelmetUrl from '../../bahan 3d/motogp/riders texture/Marco-Bezzecchi/T_Helmet_119_BC.png?url';
import pedroHelmetUrl from '../../bahan 3d/motogp/riders texture/Pedro-Acosta/T_Helmet_126_BC.png?url';
import shoeiVisorModelUrl from '../../bahan 3d/shared/helmet/shoei/visorClosed078.gltf?url';
import shoeiVisorBinaryUrl from '../../bahan 3d/shared/helmet/shoei/visorClosed078.bin?url';
import hjcVisorModelUrl from '../../bahan 3d/shared/helmet/hjc/visorClosed065_nospoiler.gltf?url';
import hjcVisorBinaryUrl from '../../bahan 3d/shared/helmet/hjc/visorClosed065_nospoiler.bin?url';
import kabutoVisorModelUrl from '../../bahan 3d/shared/helmet/kabuto/visorClosed055_spoiler.gltf?url';
import kabutoVisorBinaryUrl from '../../bahan 3d/shared/helmet/kabuto/visorClosed055_spoiler.bin?url';
import agvVisorModelUrl from '../../bahan 3d/shared/helmet/agv/visorClosed031_spoiler.gltf?url';
import agvVisorBinaryUrl from '../../bahan 3d/shared/helmet/agv/visorClosed031_spoiler.bin?url';
import alpinestarsVisorModelUrl from '../../bahan 3d/shared/helmet/alpinestars/visor_closed.gltf?url';
import alpinestarsVisorBinaryUrl from '../../bahan 3d/shared/helmet/alpinestars/visor_closed.bin?url';
import marcVisorUrl from '../../bahan 3d/motogp/riders texture/Marc-Marquez/T_Visor_121_BC.png?url';
import fabioVisorUrl from '../../bahan 3d/motogp/riders texture/Fabio-Quartararo/T_Visor_109_BC.png?url';
import joanVisorUrl from '../../bahan 3d/motogp/riders texture/Joan-Mir/T_Visor_115_BC.png?url';
import marcoVisorUrl from '../../bahan 3d/motogp/riders texture/Marco-Bezzecchi/T_Visor_119_BC.png?url';
import pedroVisorUrl from '../../bahan 3d/motogp/riders texture/Pedro-Acosta/T_Visor_126_BC.png?url';
import araiHelmetModelUrl from '../../bahan 3d/shared/helmet/arai rx7v/helmet063.gltf?url';
import araiHelmetBinaryUrl from '../../bahan 3d/shared/helmet/arai rx7v/helmet063.bin?url';
import araiVisorModelUrl from '../../bahan 3d/shared/helmet/arai rx7v/visorClosed063.gltf?url';
import araiVisorBinaryUrl from '../../bahan 3d/shared/helmet/arai rx7v/visorClosed063.bin?url';
import vedaSuitTextureUrl from '../../bahan 3d/moto3/riders texture/veda pratama/Veda Pratama Suit.png?url';
import vedaBootsTextureUrl from '../../bahan 3d/moto3/riders texture/veda pratama/Veda Pratama Boots.png?url';
import vedaHelmetTextureUrl from '../../bahan 3d/moto3/riders texture/veda pratama/Veda Pratama Helmet.png?url';
import vedaVisorTextureUrl from '../../bahan 3d/moto3/riders texture/veda pratama/Veda Pratama Visor.png?url';
import marioSuitTextureUrl from '../../bahan 3d/moto2/riders texture/Mario-Aji/Mario Aji Suit.png?url';
import marioBootsTextureUrl from '../../bahan 3d/moto2/riders texture/Mario-Aji/Mario Aji Boots.png?url';
import marioHelmetTextureUrl from '../../bahan 3d/moto2/riders texture/Mario-Aji/Mario Aji Helmet.png?url';
import marioVisorTextureUrl from '../../bahan 3d/moto2/riders texture/Mario-Aji/Mario Aji Visor.png?url';

// Keempat tekstur rider dalam urutan suit, boots, helmet, visor. Atlas setiap
// rider tetap unik walaupun beberapa model 3D digunakan bersama.
const RIDER_TEXTURES = {
  marquez: [marcSuitUrl, marcBootsUrl, marcHelmetUrl, marcVisorUrl],
  quartararo: [fabioSuitUrl, fabioBootsUrl, fabioHelmetUrl, fabioVisorUrl],
  mir: [joanSuitUrl, joanBootsUrl, joanHelmetUrl, joanVisorUrl],
  bezzecchi: [marcoSuitUrl, marcoBootsUrl, marcoHelmetUrl, marcoVisorUrl],
  acosta: [pedroSuitUrl, pedroBootsUrl, pedroHelmetUrl, pedroVisorUrl],
  mario: [marioSuitTextureUrl, marioBootsTextureUrl, marioHelmetTextureUrl, marioVisorTextureUrl],
  veda: [vedaSuitTextureUrl, vedaBootsTextureUrl, vedaHelmetTextureUrl, vedaVisorTextureUrl],
};

// Setiap glTF membawa buffer relatif sendiri. Vite menamai ulang .bin saat build;
// nama aslinya disimpan di sini agar LoadingManager memasangkan pasangan tepat.
const modelSource = (modelUrl, binaryUrl, binaryName) => ({ modelUrl, binaryUrl, binaryName });
const SUIT_MODELS = {
  alpinestars: modelSource(alpinestarsSuitModelUrl, alpinestarsSuitBinaryUrl, 'suit001_male.bin'),
  dainese: modelSource(daineseSuitModelUrl, daineseSuitBinaryUrl, 'suit002_male.bin'),
};
const BOOTS_MODELS = {
  alpinestars: modelSource(alpinestarsBootsModelUrl, alpinestarsBootsBinaryUrl, 'boots024.bin'),
  dainese: modelSource(daineseBootsModelUrl, daineseBootsBinaryUrl, 'boots_047.bin'),
};
const HELMET_MODELS = {
  shoei: {
    helmet: modelSource(shoeiHelmetModelUrl, shoeiHelmetBinaryUrl, 'helmet078.bin'),
    visor: modelSource(shoeiVisorModelUrl, shoeiVisorBinaryUrl, 'visorClosed078.bin'),
  },
  hjc: {
    helmet: modelSource(hjcHelmetModelUrl, hjcHelmetBinaryUrl, 'helmet065_nospoiler.bin'),
    visor: modelSource(hjcVisorModelUrl, hjcVisorBinaryUrl, 'visorClosed065_nospoiler.bin'),
  },
  kabuto: {
    helmet: modelSource(kabutoHelmetModelUrl, kabutoHelmetBinaryUrl, 'helmet055_spoiler.bin'),
    visor: modelSource(kabutoVisorModelUrl, kabutoVisorBinaryUrl, 'visorClosed055_spoiler.bin'),
  },
  agv: {
    helmet: modelSource(agvHelmetModelUrl, agvHelmetBinaryUrl, 'helmet031_spoiler.bin'),
    visor: modelSource(agvVisorModelUrl, agvVisorBinaryUrl, 'visorClosed031_spoiler.bin'),
  },
  alpinestars: {
    helmet: modelSource(alpinestarsHelmetModelUrl, alpinestarsHelmetBinaryUrl, 'helmet_003.bin'),
    visor: modelSource(alpinestarsVisorModelUrl, alpinestarsVisorBinaryUrl, 'visor_closed.bin'),
  },
  arai: {
    helmet: modelSource(araiHelmetModelUrl, araiHelmetBinaryUrl, 'helmet063.bin'),
    visor: modelSource(araiVisorModelUrl, araiVisorBinaryUrl, 'visorClosed063.bin'),
  },
};

function loadTexture(loader, url) {
  return loader.loadAsync(url).then((texture) => {
    // Saat Quick Race, 20 atlas suit/helm/sepatu rider bisa mengisi ratusan MB
    // GPU. Kecilkan di ponsel sebelum upload; UV dan desain aslinya tetap sama.
    const max = textureLimit(window.innerWidth, window.innerHeight, matchMedia('(pointer: coarse)').matches);
    capTexture(texture, max);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = false;
    texture.anisotropy = max <= 1024 ? 4 : 8;
    texture.needsUpdate = true;
    return texture;
  });
}

// Aset dan rider procedural mempunyai proporsi yang hampir sama; skala ini
// menyamakan panjang total lengan/kaki tanpa mengubah mesh sumber.
const ASSET_SCALE = 1.05;
const CHILD = {
  clavicle_l: 'upperarm_l',
  clavicle_r: 'upperarm_r',
  upperarm_l: 'lowerarm_l',
  upperarm_r: 'lowerarm_r',
  lowerarm_l: 'hand_l',
  lowerarm_r: 'hand_r',
  hand_l: 'index_01_l',
  hand_r: 'index_01_r',
  thigh_l: 'calf_l',
  thigh_r: 'calf_r',
  calf_l: 'foot_l',
  calf_r: 'foot_r',
  foot_l: 'ball_l',
  foot_r: 'ball_r',
};
const BOOT_BONES = ['root', 'pelvis', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
// Tulang yang vertex suit-nya bisa bersentuhan dengan tangki saat tuck (dada, perut atas, kerah).
const CHEST_BONES = new Set(['spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neckRoot', 'neck_01']);
// Vertex panggul dipakai solver kontak jok supaya bokong benar-benar menempel,
// bukan sekadar perkiraan jarak dari socket (berubah saat badan menunduk/tegak).
const PELVIS_BONES = new Set(['pelvis']);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const FINGER_CURL = [
  ['index', [0.55, 0.75, 0.5]],
  ['middle', [0.6, 0.8, 0.55]],
  ['ring', [0.65, 0.85, 0.6]],
  ['pinky', [0.7, 0.9, 0.65]],
];

function makeMaterial(source, kind, texture) {
  const glossy = kind === 'suit' || kind === 'helmet';
  const material = glossy ? new THREE.MeshPhysicalMaterial() : source.clone();
  if (glossy) {
    // Aset berangkat dari MeshStandardMaterial. Salin sifat standar dahulu;
    // MeshPhysicalMaterial.copy() mensyaratkan sumber yang juga Physical.
    THREE.MeshStandardMaterial.prototype.copy.call(material, source);
  }
  material.name = source.name;
  material.vertexColors = false;
  material.transparent = false;
  material.blending = THREE.NoBlending;
  // Alpha nol adalah penanda objek motor/rider pada pass motion blur.
  material.opacity = 0;
  material.depthWrite = true;
  material.map = texture;
  material.color.set(0xffffff);
  if (kind === 'suit') {
    material.roughness = 0.48;
    material.metalness = 0;
    material.clearcoat = 0.6; // pantulan tipis pada lipatan kulit suit
    material.clearcoatRoughness = 0.22;
  } else if (kind === 'helmet') {
    material.roughness = 0.28;
    material.metalness = 0.04;
    material.clearcoat = 1;
    material.clearcoatRoughness = 0.1;
  } else {
    material.roughness = kind === 'visor' ? 0.3 : 0.44;
    material.metalness = kind === 'visor' ? 0.2 : 0.08;
  }
  material.needsUpdate = true;
  return material;
}

function prepareScene(scene, kind, texture) {
  const oldMaterials = new Set();
  const materials = new Map();
  scene.traverse((object) => {
    if (!object.isMesh) return;
    const source = Array.isArray(object.material) ? object.material[0] : object.material;
    if (source) oldMaterials.add(source);
    if (source) {
      if (!materials.has(source)) materials.set(source, makeMaterial(source, kind, texture));
      object.material = materials.get(source);
    }
    // COLOR_0 suit hanya berisi tint merah; texture atlas adalah warna yang diminta.
    object.geometry.deleteAttribute('color');
    object.userData.riderAsset = true;
    object.castShadow = true;
    object.receiveShadow = true;
    // Bounding box bind pose tidak mengikuti skeleton saat rider bergerak.
    object.frustumCulled = false;
  });
  for (const material of oldMaterials) material.dispose();
  return [...materials.values()];
}

function captureRest(scene) {
  scene.updateMatrixWorld(true);
  const bones = [];
  scene.traverse((object) => {
    if (object.isBone) bones.push(object);
  });
  const rest = new Map();
  for (const bone of bones) {
    const child = CHILD[bone.name] ? bone.children.find((object) => object.name === CHILD[bone.name]) : null;
    const worldPosition = bone.getWorldPosition(new THREE.Vector3());
    const childPosition = child?.getWorldPosition(new THREE.Vector3());
    rest.set(bone, {
      position: bone.position.clone(),
      quaternion: bone.quaternion.clone(),
      scale: bone.scale.clone(),
      worldPosition,
      worldQuaternion: bone.getWorldQuaternion(new THREE.Quaternion()),
      child,
      length: childPosition ? childPosition.distanceTo(worldPosition) : 0,
    });
  }
  return { bones, rest };
}

function solve(a, b, l1, l2, pole, out) {
  const delta = b.clone().sub(a);
  const distance = delta.length();
  if (distance < 1e-6) return out.copy(a).add(new THREE.Vector3(0, -l1, 0));
  const direction = delta.multiplyScalar(1 / distance);
  const length = THREE.MathUtils.clamp(distance, Math.abs(l1 - l2) + 1e-5, (l1 + l2) * 0.999);
  const x = (l1 * l1 - l2 * l2 + length * length) / (2 * length);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const bend = pole.clone().addScaledVector(direction, -pole.dot(direction));
  if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(direction, -direction.z);
  bend.normalize();
  return out.copy(a).addScaledVector(direction, x).addScaledVector(bend, h);
}

function aimBone(bone, child, target, temporary) {
  if (!bone || !child) return;
  const from = bone.getWorldPosition(temporary.from);
  const to = child.getWorldPosition(temporary.child);
  const current = to.sub(from);
  const desired = target.clone().sub(from);
  if (current.lengthSq() < 1e-10 || desired.lengthSq() < 1e-10) return;
  current.normalize();
  desired.normalize();
  const delta = new THREE.Quaternion().setFromUnitVectors(current, desired);
  const world = bone.getWorldQuaternion(temporary.world).premultiply(delta);
  const parent = bone.parent.getWorldQuaternion(temporary.parent);
  bone.quaternion.copy(parent.invert().multiply(world)).normalize();
  bone.updateMatrixWorld(true);
}

function setWorldQuaternion(bone, world, temporary) {
  if (!bone) return;
  const parent = bone.parent.getWorldQuaternion(temporary.parent);
  bone.quaternion.copy(parent.invert().multiply(world)).normalize();
  bone.updateMatrixWorld(true);
}

/**
 * aimBone() hanya memutar tulang ke arah target (busur terpendek), sehingga roll
 * mengelilingi sumbu tulang tidak terkontrol: paha bisa terputar puluhan derajat ke
 * dalam dan knee slider menghadap ke bodi motor. Fungsi ini memutar bone mengelilingi
 * sumbunya sendiri sampai arah "depan" anatomisnya (tempat tempurung lutut & slider
 * menghadap) sejajar dengan arah tekuk lutut. Sumbu sendi tidak berubah.
 * @returns {number} sudut putar (rad)
 */
function twistToFront(bone, axis, want, frontLocal, temporary) {
  if (!bone || !frontLocal) return 0;
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  const front = frontLocal.clone().applyQuaternion(world);
  front.addScaledVector(axis, -front.dot(axis));
  const target = want.clone().addScaledVector(axis, -want.dot(axis));
  if (front.lengthSq() < 1e-6 || target.lengthSq() < 1e-6) return 0;
  front.normalize();
  target.normalize();
  const angle = Math.atan2(new THREE.Vector3().crossVectors(front, target).dot(axis), front.dot(target));
  setWorldQuaternion(bone, world.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle)), temporary);
  return angle;
}

// Jarak minimum (m) pusat sendi ke aspal: tebal siku & pelindung lutut pada mesh suit.
const ELBOW_CLEARANCE = 0.085;
const KNEE_CLEARANCE = 0.105;
const SOLE_CLEARANCE = 0.012;

/**
 * Bila sendi tengah (siku/lutut) berada di bawah minY, putar mengelilingi sumbu a-b
 * dengan sudut sekecil mungkin. Panjang kedua ruas dan posisi ujungnya tidak berubah.
 */
function liftAboveGround(a, b, joint, minY) {
  if (joint.y >= minY) return joint;
  const axis = b.clone().sub(a).normalize();
  const center = a.clone().addScaledVector(axis, joint.clone().sub(a).dot(axis));
  const e1 = joint.clone().sub(center);
  const h = e1.length();
  if (h < 1e-5) return joint;
  e1.divideScalar(h);
  const e2 = new THREE.Vector3().crossVectors(axis, e1);
  const r = Math.hypot(e1.y, e2.y);
  if (r < 1e-5) return joint;
  const top = Math.atan2(e2.y, e1.y); // sudut putar menuju titik tertinggi
  const q = (minY - center.y) / h;
  const phi = q >= r ? top : top - Math.sign(top) * Math.acos(THREE.MathUtils.clamp(q / r, -1, 1));
  return center.addScaledVector(e1, Math.cos(phi) * h).addScaledVector(e2, Math.sin(phi) * h);
}

// Sumbu dunia ke bawah, dipakai untuk memutar ujung boot saat menginjak tuas gigi.
const DOWN_AXIS = new THREE.Vector3(0, -1, 0);

/** Titik terluar sepatu (ruang lokal bone foot) untuk mengecek jarak ke aspal dengan murah. */
function soleProbes(scene, suffix) {
  scene.updateMatrixWorld(true);
  const foot = scene.getObjectByName(`foot_${suffix}`);
  if (!foot) return [];
  const toFoot = foot.matrixWorld.clone().invert();
  const directions = [];
  for (const x of [-1, 0, 1])
    for (const y of [-1, 0, 1])
      for (const z of [-1, 0, 1]) if (x || y || z) directions.push(new THREE.Vector3(x, y, z).normalize());
  const best = directions.map(() => ({ value: -Infinity, point: null }));
  const v = new THREE.Vector3();
  scene.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    mesh.skeleton.update();
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      let main = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, main)) main = k;
      const bone = mesh.skeleton.bones[skinIndex.getComponent(i, main)].name;
      if (bone !== `foot_${suffix}` && bone !== `ball_${suffix}`) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(toFoot);
      directions.forEach((direction, n) => {
        const value = v.dot(direction);
        if (value > best[n].value) best[n] = { value, point: v.clone() };
      });
    }
  });
  return best.map((entry) => entry.point).filter(Boolean);
}

/**
 * Muat suit, boots, helm, dan visor asli serta retarget skeleton ke pose game.
 * Semua target yang diterima pose() berada di ruang lokal induk AssetRider.
 */
const sharedModels = new Map();
const riderTextures = new Map();
const leaningProfiles = {
  leaning: [leaningAnimationUrl, 'leaning.anm'],
  'leaning braking': [leaningBrakingUrl, 'leaning_braking.anm'],
  'leaning accelerating': [leaningAcceleratingUrl, 'leaning_accelerating.anm'],
};
const leaningAnimationPromises = new Map();

function loadLeaningAnimation(profile = 'leaning') {
  const [url, file] = leaningProfiles[profile];
  if (!leaningAnimationPromises.has(profile)) {
    leaningAnimationPromises.set(profile, fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((buffer) => parseLeaningAnimation(buffer, profile))
      .catch((error) => {
        // Aset opsional: bila salah satu profil gagal, tetap pakai leaning
        // dasar (atau pose procedural) tanpa mengubah grip, peg, dan handling.
        console.warn(`Animasi ${file} tidak tersedia; memakai pose rider yang tersedia.`, error);
        return null;
      }));
  }
  return leaningAnimationPromises.get(profile);
}

/** Satu parse per model (suit, boots, helm, visor), lalu skeleton diklon per rider. */
function loadModelOnce(source) {
  const key = source.modelUrl;
  if (!sharedModels.has(key)) {
    const manager = new THREE.LoadingManager();
    // Nama file .bin di glTF tidak berubah, sedangkan URL hasil Vite ber-hash.
    manager.setURLModifier((url) => url.includes(source.binaryName) ? source.binaryUrl : url);
    const loader = new GLTFLoader(manager);
    sharedModels.set(key, loader.loadAsync(key).then(({ scene }) => {
      scene.traverse((object) => {
        if (object.geometry) object.geometry.userData.shared = true;
      });
      return scene;
    }).catch((error) => {
      sharedModels.delete(key); // kegagalan jaringan boleh dicoba lagi
      throw error;
    }));
  }
  return sharedModels.get(key);
}

function loadShared(rider) {
  const suitBrand = rider.suit ?? 'alpinestars';
  const helmetBrand = normalizeClass(rider.classId) === 'motogp' ? rider.helmet : 'arai';
  const bootBrand = rider.boots ?? 'alpinestars';
  const suit = SUIT_MODELS[suitBrand];
  const head = HELMET_MODELS[helmetBrand];
  const boots = BOOTS_MODELS[bootBrand];
  if (!suit || !head || !boots)
    throw new Error(`Model perlengkapan tidak dikenal: ${rider.id} (${suitBrand}/${helmetBrand}/${bootBrand})`);
  return Promise.all([
    loadModelOnce(suit), loadModelOnce(boots),
    loadModelOnce(head.helmet), loadModelOnce(head.visor),
  ]).then(([suitScene, bootsScene, helmet, visor]) => ({
    helmetBrand, scenes: { suit: suitScene, boots: bootsScene, helmet, visor },
  }));
}

/** Atlas dimuat sekali per rider, termasuk bila rider itu dipakai ulang di replay. */
function loadRiderTextures(rider) {
  if (!riderTextures.has(rider.id)) {
    const urls = RIDER_TEXTURES[rider.id];
    if (!urls) throw new Error(`Tekstur rider tidak dikenal: ${rider.id}`);
    const loader = new THREE.TextureLoader();
    riderTextures.set(rider.id, Promise.all(urls.map((url) => loadTexture(loader, url)))
      .then(([suitTexture, bootsTexture, helmetTexture, visorTexture]) => {
        const textures = { suitTexture, bootsTexture, helmetTexture, visorTexture };
        for (const texture of Object.values(textures)) texture.userData.shared = true;
        return textures;
      }).catch((error) => {
        riderTextures.delete(rider.id);
        throw error;
      }));
  }
  return riderTextures.get(rider.id);
}

export function preloadRiderAssets(rider) {
  return Promise.all([loadShared(rider), loadRiderTextures(rider), loadLeaningAnimation(),
    loadLeaningAnimation('leaning braking'), loadLeaningAnimation('leaning accelerating')]);
}

export async function loadRiderAssets(rider = findRider()) {
  const [source, textures, leaningAnimation, brakingAnimation, acceleratingAnimation] = await preloadRiderAssets(rider);
  const { suitTexture, bootsTexture, helmetTexture, visorTexture } = textures;
  const classId = rider.classId;
  const suit = { scene: cloneSkinned(source.scenes.suit) };
  const boots = { scene: cloneSkinned(source.scenes.boots) };
  const helmet = { scene: cloneSkinned(source.scenes.helmet) };
  const visor = { scene: cloneSkinned(source.scenes.visor) };
  // Hanya clone rider aktif yang diubah; source glTF dan helm merek lain tetap.
  // Visor, probe kontak, dan titik kamera akan mengikuti ukuran baru ini.
  const helmetScale = fitHelmetPair(helmet.scene, visor.scene, source.helmetBrand);

  const painted = (scene, kind, texture) => prepareScene(scene, kind, texture).map((material) => ({ material, kind }));
  const paintable = [
    ...painted(suit.scene, 'suit', suitTexture),
    ...painted(boots.scene, 'boots', bootsTexture),
    ...painted(helmet.scene, 'helmet', helmetTexture),
  ];
  const materials = [
    ...paintable.map((p) => p.material),
    ...prepareScene(visor.scene, 'visor', visorTexture),
  ];
  // Capture suit sebelum helm dipasang agar bone helm aset tidak ikut di-reset
  // sebagai bagian dari skeleton suit.
  const suitRest = captureRest(suit.scene);
  // Arah "depan" anatomis tiap tulang kaki dalam ruang lokal tulang: pada bind pose
  // karakter menghadap +z, dan di sanalah tempurung lutut serta knee slider menghadap.
  const legFront = new Map();
  for (const name of ['thigh_l', 'calf_l', 'thigh_r', 'calf_r']) {
    const bone = suit.scene.getObjectByName(name);
    const rest = suitRest.rest.get(bone);
    if (bone && rest) legFront.set(bone, new THREE.Vector3(0, 0, 1).applyQuaternion(rest.worldQuaternion.clone().invert()));
  }
  const root = new THREE.Group();
  root.name = 'AssetRider';
  root.scale.setScalar(ASSET_SCALE);
  root.add(suit.scene, boots.scene);

  const helmetAnchor = suit.scene.getObjectByName('helmet');
  const headBone = suit.scene.getObjectByName('head');
  const neckRootBone = suit.scene.getObjectByName('neckRoot');
  const neck01Bone = suit.scene.getObjectByName('neck_01');
  const spine01Bone = suit.scene.getObjectByName('spine_01');
  const spine02Bone = suit.scene.getObjectByName('spine_02');
  const spine03Bone = suit.scene.getObjectByName('spine_03');
  const applyLeaningLayer = createLeaningLayer(leaningAnimation, suit.scene, root, {
    braking: brakingAnimation, accelerating: acceleratingAnimation,
  });
  if (helmetAnchor) helmetAnchor.add(helmet.scene, visor.scene);
  else root.add(helmet.scene, visor.scene);

  // ---- Leher anatomis & penutup kerah (menutup rongga hitam antara suit dan helm) ----
  const createNeckTexture = () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    // Bagian atas (dekat rahang/helm) kulit hangat alami; bagian bawah manset balaclava gelap
    g.addColorStop(0.0, '#c29273');
    g.addColorStop(0.62, '#c89778');
    g.addColorStop(0.74, '#b88668');
    g.addColorStop(0.78, '#1a1c21');
    g.addColorStop(1.0, '#121317');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    // Garis jahitan halus kerah balaclava
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, 99, 128, 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  const neckTex = createNeckTexture();
  const neckMat = new THREE.MeshStandardMaterial({
    map: neckTex,
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.02,
    blending: THREE.NoBlending,
    opacity: 0,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    roughness: 0.88,
    metalness: 0.04,
    blending: THREE.NoBlending,
    opacity: 0,
  });
  materials.push(neckMat, collarMat);

  // Penutup rongga kerah suit (pas di bukaan suit Alpinestars/Dainese).
  const collarGeo = new THREE.CylinderGeometry(0.072, 0.088, 0.095, 20);
  collarGeo.scale(1.04, 1, 0.96);
  const collarPlug = new THREE.Mesh(collarGeo, collarMat);
  collarPlug.name = 'RiderCollarPlug';
  collarPlug.userData.riderAsset = true;
  collarPlug.castShadow = true;
  collarPlug.receiveShadow = true;
  collarPlug.frustumCulled = false;

  // Batang leher manusia dari kerah suit masuk hingga dasar dalam helm (skala Y dinamis)
  const neckGeo = new THREE.CylinderGeometry(0.056, 0.068, 1, 20);
  neckGeo.scale(0.98, 1, 1.06);
  neckGeo.translate(0, 0.5, 0);
  const neckMesh = new THREE.Mesh(neckGeo, neckMat);
  neckMesh.name = 'RiderNeck';
  neckMesh.userData.riderAsset = true;
  neckMesh.castShadow = true;
  neckMesh.receiveShadow = true;
  neckMesh.frustumCulled = false;
  root.add(collarPlug, neckMesh);

  // Pusat geometri helm dipakai sebagai anchor untuk arah leher dan posisi logis helm.
  let helmetCenter = null;
  helmet.scene.traverse((object) => {
    if (helmetCenter || !object.isMesh) return;
    object.geometry.computeBoundingBox();
    helmetCenter = object.geometry.boundingBox.getCenter(new THREE.Vector3()).multiplyScalar(helmetScale);
  });
  const restHelmetWorld = helmetAnchor ? suitRest.rest.get(helmetAnchor)?.worldQuaternion.clone() : null;

  // ---- Probe kontak dada & helm terhadap permukaan atas motor (tangki/dash/windscreen) ----
  // Dada: vertex suit yang dominan pada tulang dada/bahu/kerah. Disimpan dalam ruang bind
  // (bindMatrix x posisi) beserta bobot skin, supaya posisi dunia per frame cukup
  // sum(w x (bone.matrixWorld x boneInverse) x p): identik dengan skinning mode attached,
  // tanpa bergantung pada bindMatrixInverse yang hanya disegarkan saat render.
  const pelvisRest = suitRest.rest.get(suit.scene.getObjectByName('pelvis'))?.worldPosition;
  const makeGroups = (bones, filter = null) => {
    const groups = [];
    suit.scene.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!skinIndex || !skinWeight) return;
    const positions = [];
    const indices = [];
    const weights = [];
    const matrices = [];
    const point = new THREE.Vector3();
    let taken = 0;
    for (let i = 0; i < position.count; i++) {
      let main = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, main)) main = k;
      if (!bones.has(mesh.skeleton.bones[skinIndex.getComponent(i, main)]?.name)) continue;
      if (taken++ % 2) continue; // separuh vertex sudah cukup rapat untuk deteksi kontak
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
      if (filter && !filter(point)) continue;
      positions.push(point.x, point.y, point.z);
      for (let k = 0; k < 4; k++) {
        const bone = skinIndex.getComponent(i, k);
        const weight = skinWeight.getComponent(i, k);
        indices.push(bone);
        weights.push(weight);
        if (weight > 0 && !matrices[bone]) matrices[bone] = new THREE.Matrix4();
      }
    }
    if (!positions.length) return;
    groups.push({
      mesh,
      positions: new Float32Array(positions),
      indices: new Uint16Array(indices),
      weights: new Float32Array(weights),
      matrices,
      used: matrices.map((matrix, bone) => (matrix ? bone : -1)).filter((bone) => bone >= 0),
    });
    });
    return groups;
  };
  const chestGroups = makeGroups(CHEST_BONES);
  // Hanya bagian belakang-bawah panggul (bokong): titik depan/dekat tangki
  // jangan dijadikan acuan kontak jok karena permukaan tangki jauh lebih tinggi.
  const pelvisGroups = makeGroups(PELVIS_BONES, (p) =>
    !pelvisRest || (p.z < pelvisRest.z - 0.02 && p.y < pelvisRest.y + 0.06));
  // Helm & visor kaku terhadap bone helm: simpan vertexnya dalam ruang lokal anchor helm.
  let helmetProbes = new Float32Array(0);
  if (helmetAnchor) {
    root.updateMatrixWorld(true);
    const toAnchor = helmetAnchor.matrixWorld.clone().invert();
    const points = [];
    const v = new THREE.Vector3();
    for (const scene of [helmet.scene, visor.scene])
      scene.traverse((mesh) => {
        if (!mesh.isMesh) return;
        const count = mesh.geometry.attributes.position.count;
        // Tiap vertex ke-3 (jarak sampel ~2 cm): galat titik terendah pada helm < 0,5 mm.
        for (let i = 0; i < count; i += 3) {
          mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(toAnchor);
          points.push(v.x, v.y, v.z);
        }
      });
    helmetProbes = new Float32Array(points);
  }
  const worstPoint = new THREE.Vector3();
  const skinMatrix = new THREE.Matrix4();
  const helmetMatrix = new THREE.Matrix4();
  /**
   * Celah terkecil vertex dada ke permukaan motor (surface.toLocal: dunia -> ruang peta,
   * surface.height: tinggi permukaan). Titik terburuk disimpan di worstPoint (dunia).
   */
  const lowestOf = (groups, surface, contactMargin = surface.margin) => {
    let best = Infinity;
    let bx = 0;
    let by = 0;
    let bz = 0;
    // Titik lebih tinggi dari puncak motor + margin tidak mungkin perlu dikoreksi.
    const ceiling = surface.maxHeight + Math.max(0, contactMargin);
    for (const { mesh, positions, indices, weights, matrices, used } of groups) {
      const { bones, boneInverses } = mesh.skeleton;
      for (const bone of used)
        matrices[bone].multiplyMatrices(surface.toLocal, skinMatrix.multiplyMatrices(bones[bone].matrixWorld, boneInverses[bone]));
      for (let v = 0, count = positions.length / 3; v < count; v++) {
        const px = positions[v * 3];
        const py = positions[v * 3 + 1];
        const pz = positions[v * 3 + 2];
        let x = 0;
        let y = 0;
        let z = 0;
        for (let k = v * 4; k < v * 4 + 4; k++) {
          const w = weights[k];
          if (w === 0) continue;
          const e = matrices[indices[k]].elements;
          x += w * (e[0] * px + e[4] * py + e[8] * pz + e[12]);
          y += w * (e[1] * px + e[5] * py + e[9] * pz + e[13]);
          z += w * (e[2] * px + e[6] * py + e[10] * pz + e[14]);
        }
        if (y > ceiling) continue;
        const clear = y - surface.height(x, z);
        if (clear < best) {
          best = clear;
          bx = x;
          by = y;
          bz = z;
        }
      }
    }
    worstPoint.set(bx, by, bz).applyMatrix4(surface.toWorld);
    return best;
  };
  const lowestChest = (surface, contactMargin) => lowestOf(chestGroups, surface, contactMargin);
  /** Celah titik terendah panggul ke jok; dipakai koreksi tinggi pinggul di BikeModel. */
  const seatContact = (surface) => ({ clear: lowestOf(pelvisGroups, surface), point: worstPoint.clone() });
  /** Celah terkecil helm/visor (termasuk dagu) ke permukaan motor. */
  const lowestHelmet = (surface) => {
    const e = helmetMatrix.multiplyMatrices(surface.toLocal, helmetAnchor.matrixWorld).elements;
    const ceiling = surface.maxHeight + Math.max(0, surface.margin);
    const height = surface.helmetHeight ?? surface.height;
    let best = Infinity;
    let bx = 0;
    let by = 0;
    let bz = 0;
    for (let n = 0; n < helmetProbes.length; n += 3) {
      const px = helmetProbes[n];
      const py = helmetProbes[n + 1];
      const pz = helmetProbes[n + 2];
      const x = e[0] * px + e[4] * py + e[8] * pz + e[12];
      const y = e[1] * px + e[5] * py + e[9] * pz + e[13];
      if (y > ceiling) continue;
      const z = e[2] * px + e[6] * py + e[10] * pz + e[14];
      const clear = y - height(x, z);
      if (clear < best) {
        best = clear;
        bx = x;
        by = y;
        bz = z;
      }
    }
    worstPoint.set(bx, by, bz).applyMatrix4(surface.toWorld);
    return best;
  };

  const restHipCenter = new THREE.Vector3();
  for (const name of ['thigh_l', 'thigh_r']) {
    const bone = suit.scene.getObjectByName(name);
    if (bone) restHipCenter.add(suitRest.rest.get(bone).worldPosition);
  }
  restHipCenter.multiplyScalar(0.5);
  const temporary = {
    from: new THREE.Vector3(),
    child: new THREE.Vector3(),
    world: new THREE.Quaternion(),
    parent: new THREE.Quaternion(),
  };
  const frameQuaternion = new THREE.Quaternion();
  const rootScale = new THREE.Vector3();
  const soles = [soleProbes(boots.scene, 'l'), soleProbes(boots.scene, 'r')];
  // Arah ujung boot dalam ruang lokal bone foot (dari geometri asli, bukan asumsi sumbu).
  const toeDir = ['l', 'r'].map((suffix) => {
    const ball = boots.scene.getObjectByName(`ball_${suffix}`) ?? suit.scene.getObjectByName(`ball_${suffix}`);
    return ball ? ball.position.clone().normalize() : null;
  });
  const probe = new THREE.Vector3();
  const ID_Q = new THREE.Quaternion();
  const UP_AXIS = new THREE.Vector3(0, 1, 0);
  let previousHelmetLift = 0;
  const armPoleOffsets = [new THREE.Vector3(), new THREE.Vector3()];

  const pose = ({ torsoPosition, torsoQuaternion, hipPosition, arms, legs, lengths, headQuaternion, spineFlex = 0, shoulderOpen = 0, armStretch = 0, hang = 0, hipHang = 0, tuck = 0, brake = 0, exitPickup = 0, exitCounter = 0, gearKick = null, surface = null, dt = 0 }) => {
    if (!torsoPosition || !torsoQuaternion || arms.length < 2 || legs.length < 2) return;

    // Reset ke bind pose agar tidak ada rotasi dari frame sebelumnya yang tersisa.
    for (const bone of suitRest.bones) {
      const rest = suitRest.rest.get(bone);
      bone.position.copy(rest.position);
      bone.quaternion.copy(rest.quaternion);
      bone.scale.copy(rest.scale);
    }

    // Sesuaikan panjang segmen, bukan hanya scale root. Bind asset mempunyai
    // distribusi paha/tungkai dan lengan yang sedikit berbeda dari rig game;
    // ratio ini membuat sendi tengah mengikuti target procedural juga.
    const setLength = (boneName, childName, targetLength) => {
      if (!targetLength) return;
      const bone = suit.scene.getObjectByName(boneName);
      const child = suit.scene.getObjectByName(childName);
      const rest = suitRest.rest.get(bone);
      if (!bone || !child || !rest?.length) return;
      child.position.multiplyScalar(targetLength / (rest.length * ASSET_SCALE));
    };
    for (let i = 0; i < 2; i++) {
      const suffix = i === 0 ? 'l' : 'r';
      setLength(`upperarm_${suffix}`, `lowerarm_${suffix}`, lengths?.upper);
      setLength(`lowerarm_${suffix}`, `hand_${suffix}`, lengths?.lower);
      setLength(`thigh_${suffix}`, `calf_${suffix}`, lengths?.thigh);
      setLength(`calf_${suffix}`, `foot_${suffix}`, lengths?.calf);
    }

    // Pinggul mengikuti hipPosition (geser keluar jok saat hang-off menikung).
    const hipCenter = hipPosition
      ? hipPosition.clone()
      : torsoPosition.clone().add(new THREE.Vector3(0, -0.01, 0.02).applyQuaternion(torsoQuaternion));
    root.quaternion.copy(torsoQuaternion);
    root.position.copy(hipCenter).sub(restHipCenter.clone().multiplyScalar(ASSET_SCALE).applyQuaternion(torsoQuaternion));
    root.updateWorldMatrix(true, true);

    const frame = root.parent || root;
    frame.updateWorldMatrix(true, false);
    frame.getWorldQuaternion(frameQuaternion);
    root.getWorldScale(rootScale);
    const lengthScale = rootScale.x || ASSET_SCALE;
    const targetLengthScale = lengthScale / ASSET_SCALE;
    const toWorld = (point) => point.clone().applyMatrix4(frame.matrixWorld);
    const directionToWorld = (direction) => direction.clone().applyQuaternion(frameQuaternion).normalize();

    // Lengkung & putaran tulang belakang progresif (match pose Quartararo:
    // punggung melengkung aerodinamis & bahu atas ikut masuk ke sisi dalam tikungan).
    const applySpineDelta = (bone, pitch, roll, yaw) => {
      if (!bone) return;
      const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
      const world = bone.getWorldQuaternion(new THREE.Quaternion());
      const frameDelta = frameQuaternion.clone().multiply(dq).multiply(frameQuaternion.clone().invert());
      setWorldQuaternion(bone, frameDelta.multiply(world), temporary);
    };
    // spineFlex > 0 membulatkan punggung (membungkuk dari pinggang sampai bahu).
    // Saat exit, torsi hanya bertambah bertahap di punggung ATAS: pelvis tetap
    // hang-off, bahu menyerong, dan helm dapat melihat maju melalui IK leher.
    // Ini bukan rotasi utuh suit yang akan menyeret tangan dari socket grip.
    if (spineFlex !== 0 || Math.abs(hang) > 0.001 || Math.abs(exitCounter) > 0.001) {
      applySpineDelta(spine01Bone, spineFlex * 0.06, hang * 0.035,
        hang * 0.008 - exitCounter * 0.08);
      applySpineDelta(spine02Bone, spineFlex * 0.09, hang * 0.04,
        hang * 0.01 - exitCounter * 0.2);
      applySpineDelta(spine03Bone, spineFlex * 0.08, hang * 0.045,
        hang * 0.012 - exitCounter * 0.32);
    }

    // Pilih kurva leaning normal / pengereman / akselerasi menurut envelope
    // postur yang sudah ada, SEBELUM solver tangki dan IK. Kepala, grip, dan
    // footpeg tetap mengikuti kontrol motor; klip ini bukan timeline baru.
    applyLeaningLayer(hipHang, hang, tuck, brake);

    // ---- Kontak dengan permukaan motor: boleh menempel, tidak boleh menembus ----
    // Bila titik terendah berada di bawah `margin`, putar bone pivot ke belakang (pitch
    // negatif di ruang frame motor) secukupnya. Rotasi kecil di sekitar pivot mengangkat
    // titik di depannya kira-kira sejauh jarak-depan x sudut, jadi 2-4 iterasi sudah presisi.
    const margin = surface?.margin ?? 0.005;
    const inverseFrame = frameQuaternion.clone().invert();
    const resolveContact = (bone, lowest, refine = false, contactMargin = margin) => {
      let clear = lowest(surface, contactMargin);
      let lift = 0;
      // Saat visor melintasi tepi windscreen, probe dapat berpindah mendadak.
      // Jangan memutar leher lagi bila sudah aman dan tinggal <2 mm dari margin:
      // putaran tambahan justru dapat menempatkan probe berikutnya di bawah kaca.
      const safeMargin = lowest === lowestHelmet && leaningAnimation
        ? Math.max(0, contactMargin - 0.002) : contactMargin;
      for (let iteration = 0; iteration < 5 && clear < safeMargin; iteration++) {
        const pivot = bone.getWorldPosition(new THREE.Vector3());
        const forward = worstPoint.clone().sub(pivot).applyQuaternion(inverseFrame).z;
        if (forward < 0.02) break; // titik di belakang pivot tidak bisa diangkat dengan pitch
        const angle = THREE.MathUtils.clamp((contactMargin - clear) / forward + 0.001, 0, 0.3);
        const before = refine ? bone.getWorldQuaternion(new THREE.Quaternion()) : null;
        applySpineDelta(bone, -angle, 0, 0);
        const nextClear = lowest(surface, contactMargin);
        if (refine && nextClear > contactMargin + 0.002) {
          // Helm Arai Moto2/Moto3 bisa melompat 3–5 cm dari windscreen saat satu
          // langkah 0,3 rad melewati batas geometri. Cari rotasi TERKECIL yang
          // aman agar kepala tetap menunduk tanpa menembus kaca/tangki.
          let lo = 0;
          let hi = angle;
          for (let i = 0; i < 5; i++) {
            const mid = (lo + hi) * 0.5;
            setWorldQuaternion(bone, before, temporary);
            applySpineDelta(bone, -mid, 0, 0);
            if (lowest(surface, contactMargin) >= contactMargin) hi = mid;
            else lo = mid;
          }
          setWorldQuaternion(bone, before, temporary);
          applySpineDelta(bone, -hi, 0, 0);
          clear = lowest(surface, contactMargin);
          lift += hi;
        } else {
          lift += angle;
          clear = nextClear;
        }
      }
      return { clear, lift };
    };
    const clearance = { chest: Infinity, helmet: Infinity, chestLift: 0, helmetLift: 0 };
    if (surface && spine01Bone && chestGroups.length) {
      const result = resolveContact(spine01Bone, lowestChest, true, chestContactMargin(classId, hang, margin));
      clearance.chest = result.clear;
      clearance.chestLift = result.lift;
    }

    // Titik kontak dalam ruang dunia; dipakai untuk umpan balik kerb.
    const contacts = { elbows: [null, null], soles: [null, null], knees: [null, null] };
    for (let i = 0; i < 2; i++) {
      const suffix = i === 0 ? 'l' : 'r';
      const arm = arms[i];
      const leg = legs[i];
      const upper = suit.scene.getObjectByName(`upperarm_${suffix}`);
      const lower = suit.scene.getObjectByName(`lowerarm_${suffix}`);
      const hand = suit.scene.getObjectByName(`hand_${suffix}`);
      const thigh = suit.scene.getObjectByName(`thigh_${suffix}`);
      const calf = suit.scene.getObjectByName(`calf_${suffix}`);
      const foot = suit.scene.getObjectByName(`foot_${suffix}`);
      if (!upper || !lower || !hand || !thigh || !calf || !foot) continue;

      let shoulder = upper.getWorldPosition(new THREE.Vector3());
      const wrist = toWorld(arm.wrist);
      const upperLength = lengths?.upper ? lengths.upper * targetLengthScale : suitRest.rest.get(upper).length * lengthScale;
      const lowerLength = lengths?.lower ? lengths.lower * targetLengthScale : suitRest.rest.get(lower).length * lengthScale;
      // Protraksi bahu (clavicle) secara halus ke arah stang hanya bila tangan
      // hampir melewati jangkauan lengan; menjaga bahu tetap menempel alami pada dada.
      const clavicle = suit.scene.getObjectByName(`clavicle_${suffix}`);
      // Saat wheelie buka tulang selangka dari dada ke arah luar-belakang.
      // Gerakkan sendi (bukan mesh/lengan saja) sebelum IK: pergelangan tetap
      // tepat di grip dan kedua sisi membuka simetris mengikuti tinggi roda.
      if (clavicle && shoulderOpen > 0) {
        const side = i === 0 ? 1 : -1;
        const open = new THREE.Vector3(side * 0.033, 0.005, -0.04)
          .multiplyScalar(shoulderOpen).applyQuaternion(frameQuaternion);
        aimBone(clavicle, upper, shoulder.clone().add(open), temporary);
        shoulder = upper.getWorldPosition(new THREE.Vector3());
      }
      const reachNow = shoulder.distanceTo(wrist);
      // Saat mengerem lengan diizinkan meregang lebih jauh (0,96 -> 0,985 dari
      // panjang penuh) dan bahu hampir tidak ditarik maju: jarak bahu-pergelangan
      // tetap besar sehingga IK dua tulang menghasilkan siku yang jauh lebih lurus,
      // seperti pembalap yang menahan beban pengereman dengan lengan tegang.
      const maxReach = (upperLength + lowerLength) * (0.96 + 0.025 * armStretch);
      const retract = 1 - 0.85 * armStretch;
      const threshold = maxReach * (0.82 + 0.12 * armStretch);
      if (clavicle && reachNow > threshold) {
        const pull = THREE.MathUtils.clamp((reachNow - threshold) / (maxReach * 0.25), 0, 1);
        const desiredShoulder = shoulder.clone().lerp(wrist, 0.22 * pull * retract);
        aimBone(clavicle, upper, desiredShoulder, temporary);
        shoulder = upper.getWorldPosition(new THREE.Vector3());
      }
      // Saat bahu menyerong di exit, siku dapat melintasi tangki walaupun
      // telapak sudah di grip. Uji kedua ruas dan pilih koreksi pole IK terkecil;
      // pickup mengaktifkan proteksi SEBELUM bahu menyentuh tangki, sedangkan
      // counter menahannya hingga akhir exit. Entry/apex tetap memakai pole
      // semula; siku tak meloncat karena offset pole dibatasi per detik.
      // Target wrist/hand selalu socket asli, bukan dipindahkan.
      const guard = Math.max(
        THREE.MathUtils.smoothstep(Math.abs(exitPickup), 0.005, 0.12),
        THREE.MathUtils.smoothstep(Math.abs(exitCounter), 0.002, 0.08),
      );
      const safePole = surface?.rawHeight && guard > 0
        ? tankSafeArmPole(shoulder, wrist, upperLength, lowerLength, arm.pole, i === 0 ? 1 : -1,
          frameQuaternion, surface.toLocal, surface.rawHeight)
        : arm.pole;
      const armPole = stepTankSafePole(arm.pole, safePole, guard, dt, armPoleOffsets[i]);
      // Aspal berada di y = 0 dunia: siku berhenti di permukaan, tidak menembusnya.
      const elbow = liftAboveGround(
        shoulder,
        wrist,
        solve(shoulder, wrist, upperLength, lowerLength, directionToWorld(armPole), new THREE.Vector3()),
        ELBOW_CLEARANCE,
      );
      contacts.elbows[i] = elbow.clone();
      aimBone(upper, lower, elbow, temporary);
      aimBone(lower, hand, wrist, temporary);
      aimBone(hand, hand.children.find((object) => object.name === `index_01_${suffix}`), toWorld(arm.hand), temporary);
      // Lipat jari ke arah telapak agar tangan benar-benar menggenggam stang.
      const curl = new THREE.Quaternion();
      for (const [finger, angles] of FINGER_CURL) {
        for (let segment = 0; segment < 3; segment++) {
          const bone = suit.scene.getObjectByName(`${finger}_0${segment + 1}_${suffix}`);
          const rest = suitRest.rest.get(bone);
          if (!bone || !rest) continue;
          bone.quaternion.copy(rest.quaternion).multiply(curl.setFromAxisAngle(Y_AXIS, angles[segment]));
          bone.updateMatrixWorld(true);
        }
      }

      // Pinggul mengikuti pelvis apa adanya. Memindahkan thigh secara paksa
      // akan memisahkan paha dari panggul dan membuat lipatan kaki tidak wajar.
      const hip = thigh.getWorldPosition(new THREE.Vector3());
      const ankle = toWorld(leg.ankle);
      const thighLength = lengths?.thigh ? lengths.thigh * targetLengthScale : suitRest.rest.get(thigh).length * lengthScale;
      const calfLength = lengths?.calf ? lengths.calf * targetLengthScale : suitRest.rest.get(calf).length * lengthScale;
      // Orientasi boots sumber sudah rata pada bind pose; tambahkan pitch/yaw pose game.
      const footWorld = frameQuaternion.clone().multiply(leg.bootQuaternion).multiply(suitRest.rest.get(foot).worldQuaternion);

      // ---- Animasi kaki kiri menginjak tuas gigi ----
      // Pergelangan menekan turun sesaat setiap naik/turun gigi. Sudut ini masuk hitungan
      // jarak sol, jalu urutan penempatan tetap menjamin boot tidak menembus aspal.
      let shiftAxis = null;
      let shiftFlex = 0;
      if (i === 0 && gearKick && gearKick.amount > 0.001 && toeDir[i]) {
        shiftAxis = new THREE.Vector3().crossVectors(
          toeDir[i].clone().applyQuaternion(footWorld).normalize(),
          DOWN_AXIS,
        ).normalize();
        // Naik gigi: ujung boot menekan tuas ke bawah. Turun gigi: ujung boot mendorong
        // tuas balik ke atas, jadi putarannya berlawanan dan tetap terbaca jelas.
        shiftFlex = gearKick.amount * (gearKick.dir > 0 ? 0.5 : -0.34);
        footWorld.premultiply(new THREE.Quaternion().setFromAxisAngle(shiftAxis, shiftFlex * 0.22));
      }

      // Sol diukur dari mesh boots asli. Bila akan menembus aspal, pergelangan diangkat
      // searah sumbu tegak motor (bukan didorong menyamping ke dalam bodi).
      let lowest = Infinity;
      const solePoint = new THREE.Vector3();
      for (const point of soles[i]) {
        probe.copy(point).multiplyScalar(lengthScale).applyQuaternion(footWorld);
        if (probe.y < lowest) {
          lowest = probe.y;
          solePoint.copy(probe);
        }
      }
      const deficit = SOLE_CLEARANCE - (ankle.y + lowest);
      if (deficit > 0) {
        const bikeUp = new THREE.Vector3().setFromMatrixColumn(frame.matrixWorld, 1).normalize();
        ankle.addScaledVector(bikeUp, deficit / Math.max(0.35, bikeUp.y));
      }
      contacts.soles[i] = solePoint.add(ankle); // sol terendah setelah koreksi ground clearance

      // Lutut membuka selebar mungkin sampai slider menyentuh aspal, tidak lebih rendah.
      const knee = liftAboveGround(
        hip,
        ankle,
        solve(hip, ankle, thighLength, calfLength, directionToWorld(leg.pole), new THREE.Vector3()),
        KNEE_CLEARANCE,
      );
      contacts.knees[i] = knee.clone();
      // Arah tekuk lutut: dari garis pinggul-pergelangan menuju lutut. Inilah arah hadap
      // tempurung lutut; knee slider (di sisi depan-samping lutut) ikut berputar ke luar.
      const bend = knee.clone().sub(hip);
      const hipAnkle = ankle.clone().sub(hip).normalize();
      bend.addScaledVector(hipAnkle, -bend.dot(hipAnkle));
      if (bend.lengthSq() < 1e-4) bend.copy(directionToWorld(leg.pole)); // kaki lurus: pakai pole
      bend.normalize();
      aimBone(thigh, calf, knee, temporary);
      twistToFront(thigh, knee.clone().sub(hip).normalize(), bend, legFront.get(thigh), temporary);
      aimBone(calf, foot, ankle, temporary);
      twistToFront(calf, ankle.clone().sub(knee).normalize(), bend, legFront.get(calf), temporary);
      setWorldQuaternion(foot, footWorld, temporary);

      // Ujung boot (bone ball) menekan tuas: lipat ke bawah lalu kembali. Diredam saat
      // sol sudah dekat aspal supaya animasi tidak pernah menembus permukaan lintasan.
      if (shiftFlex > 0.001 && shiftAxis) {
        const ball = suit.scene.getObjectByName(`ball_${suffix}`);
        if (ball) {
          const safety = THREE.MathUtils.clamp((ankle.y + lowest - SOLE_CLEARANCE) / 0.16, 0, 1);
          if (safety > 0.001) {
            const world = ball
              .getWorldQuaternion(new THREE.Quaternion())
              .premultiply(new THREE.Quaternion().setFromAxisAngle(shiftAxis, shiftFlex * safety));
            setWorldQuaternion(ball, world, temporary);
          }
        }
      }
    }

    // Skeleton boots memangkas bagian kaki suit dan mempunyai nama/rest pose
    // yang sama. Menyalin transform lokal menjaga keduanya tetap sinkron.
    for (const name of BOOT_BONES) {
      const source = suit.scene.getObjectByName(name);
      const target = boots.scene.getObjectByName(name);
      if (!source || !target) continue;
      target.position.copy(source.position);
      target.quaternion.copy(source.quaternion);
      target.scale.copy(source.scale);
    }
    root.updateWorldMatrix(true, true);

    if (headBone) {
      // Jaga headBone TETAP terikat secara anatomis pada neck_01 (jangan pernah
      // memindahkan headBone.position agar helm tidak lepas dari kerah suit).
      // Distribusikan rotasi kepala secara halus ke neckRoot -> neck_01 -> head
      // supaya leher melengkung natural saat melihat ke apex dan counter-roll.
      if (helmetAnchor && restHelmetWorld && headQuaternion) {
        const desiredHelmetWorld = frameQuaternion.clone()
          .multiply(headQuaternion)
          .multiply(restHelmetWorld);
        const applyChain = (bone, weight) => {
          if (!bone) return;
          const currentHelmetWorld = helmetAnchor.getWorldQuaternion(new THREE.Quaternion());
          const delta = desiredHelmetWorld.clone().multiply(currentHelmetWorld.invert());
          const step = weight >= 1 ? delta : ID_Q.clone().slerp(delta, weight);
          const boneWorld = bone.getWorldQuaternion(new THREE.Quaternion());
          setWorldQuaternion(bone, step.multiply(boneWorld), temporary);
        };
        applyChain(neckRootBone, 0.22);
        applyChain(neck01Bone, 0.36);
        applyChain(headBone, 1.0);
      }
      root.updateWorldMatrix(true, true);

      // Dagu helm boleh menempel tangki saat tuck, tetapi helm/visor tidak boleh menembus
      // tangki, dash, maupun windscreen: angkat kepala dari pangkal leher bila perlu.
      const neckPivot = neck01Bone || neckRootBone;
      if (surface && helmetAnchor && neckPivot && helmetProbes.length) {
        // Clip baru dapat memindah visor melewati tepi windscreen saat wheelie
        // mendarat. Cari koreksi sudut terkecil yang benar-benar bebas kontak.
        const result = resolveContact(neckPivot, lowestHelmet, classId !== 'motogp' || Boolean(leaningAnimation));
        const held = helmetContactRelease(previousHelmetLift, result.lift, dt);
        if (held > result.lift + 0.0001) {
          // Saat roda depan mendarat, probe helm bisa berpindah dari visor ke
          // dagu/windscreen sehingga koreksi leher tiba-tiba hilang puluhan derajat.
          // Lepas maksimum 2,4 rad/s, namun hanya jika cek kontak ulang aman.
          const before = neckPivot.quaternion.clone();
          const extra = held - result.lift;
          const check = (angle) => {
            neckPivot.quaternion.copy(before);
            neckPivot.updateMatrixWorld(true);
            applySpineDelta(neckPivot, -angle, 0, 0);
            return lowestHelmet(surface);
          };
          let safe = check(extra);
          if (safe < margin - 0.001) {
            // Untuk beberapa visor Arai, titik kontak melompat di tepian
            // windscreen. Cari pelepasan terbesar yang masih bebas penetrasi.
            let lo = 0, hi = extra;
            for (let n = 0; n < 5; n++) {
              const mid = (lo + hi) / 2;
              const clear = check(mid);
              if (clear >= margin - 0.001) { lo = mid; safe = clear; }
              else hi = mid;
            }
            safe = check(lo);
            result.lift += lo;
          } else result.lift = held;
          if (result.lift > 0) result.clear = safe;
        }
        previousHelmetLift = result.lift;
        clearance.helmet = result.clear;
        clearance.helmetLift = result.lift;
        root.updateWorldMatrix(true, true);
      } else previousHelmetLift = 0;

      // Posisikan penutup kerah & batang leher di ruang lokal root agar selalu
      // menutup penuh celah antara kerah suit aktif dan bagian bawah helm.
      const invRoot = root.matrixWorld.clone().invert();
      const spineRef = spine03Bone || neckRootBone;
      const neckStartWorld = neckRootBone
        ? neckRootBone.getWorldPosition(new THREE.Vector3())
        : headBone.getWorldPosition(new THREE.Vector3());
      const spineRefWorld = spineRef
        ? spineRef.getWorldPosition(new THREE.Vector3())
        : neckStartWorld.clone();
      const helmetBaseWorld = helmetAnchor && helmetCenter
        ? helmetAnchor.localToWorld(new THREE.Vector3(helmetCenter.x, helmetCenter.y - 0.045, helmetCenter.z - 0.01))
        : headBone.getWorldPosition(new THREE.Vector3());

      // Tutup rongga kerah suit (sedikit masuk ke bahu/dada atas)
      const baseLocal = neckStartWorld.clone().applyMatrix4(invRoot);
      const spineDirLocal = neckStartWorld.clone().sub(spineRefWorld).applyQuaternion(
        root.getWorldQuaternion(new THREE.Quaternion()).invert(),
      );
      if (spineDirLocal.lengthSq() > 1e-6) {
        spineDirLocal.normalize();
        collarPlug.position.copy(baseLocal).addScaledVector(spineDirLocal, -0.025);
        collarPlug.quaternion.setFromUnitVectors(UP_AXIS, spineDirLocal);
      } else {
        collarPlug.position.copy(baseLocal);
        collarPlug.quaternion.identity();
      }

      // Batang leher manusia menjembatani dari pangkal kerah hingga masuk ke dalam helm
      const topLocal = helmetBaseWorld.clone().applyMatrix4(invRoot);
      const neckBaseLocal = collarPlug.position.clone();
      const neckVec = topLocal.clone().sub(neckBaseLocal);
      const neckLen = Math.max(0.06, neckVec.length());
      neckMesh.position.copy(neckBaseLocal);
      if (neckVec.lengthSq() > 1e-6) {
        neckMesh.quaternion.setFromUnitVectors(UP_AXIS, neckVec.clone().normalize());
      }
      neckMesh.scale.set(1, neckLen + 0.015, 1);

      const finalCenterWorld = helmetAnchor && helmetCenter
        ? helmetAnchor.localToWorld(helmetCenter.clone())
        : headBone.getWorldPosition(new THREE.Vector3());
      const finalLocal = finalCenterWorld.applyMatrix4(frame.matrixWorld.clone().invert());
      return { headPosition: finalLocal, contacts, clearance };
    }
    return { contacts, clearance };
  };

  // Kamera helm memakai subset geometri SUIT ASLI dengan bone/atlas/material yang
  // sama. Suit penuh, helm, boots dan kerah tetap ada untuk kamera luar, tetapi
  // disembunyikan hanya pada sudut pandang dari dalam helm.
  const helmetArms = [];
  const suitMeshes = [];
  suit.scene.traverse((object) => { if (object.isSkinnedMesh) suitMeshes.push(object); });
  for (const object of suitMeshes) {
    const arms = createHelmetArms(object);
    if (arms) {
      object.parent.add(arms);
      helmetArms.push(arms);
    }
  }
  const exterior = [];
  root.traverse((object) => {
    if (object.isMesh && !helmetArms.includes(object)) exterior.push({ mesh: object, visible: object.visible });
  });

  return {
    root,
    pose,
    leaningClipLoaded: Boolean(leaningAnimation),
    leaningClip: leaningAnimation, // kurva pelvis & target lutut untuk IK motor yang sama
    leaningPosturesLoaded: { braking: Boolean(brakingAnimation), accelerating: Boolean(acceleratingAnimation) },
    resetContact() {
      previousHelmetLift = 0;
      for (const offset of armPoleOffsets) offset.set(0, 0, 0);
    },
    seatContact,
    paintable,
    helmetArms,
    exterior,
    dispose() {
      const geometries = new Set();
      const textures = new Set();
      root.traverse((object) => {
        if (object.geometry && !object.geometry.userData.shared) geometries.add(object.geometry);
        for (const material of [].concat(object.material || [])) {
          if (material.map && !material.map.userData.shared) textures.add(material.map);
        }
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const map of textures) map.dispose();
    },
  };
}
