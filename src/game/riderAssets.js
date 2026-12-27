import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import suitModelUrl from '../../bahan 3d/suit/suit001_male.gltf?url';
import suitBinaryUrl from '../../bahan 3d/suit/suit001_male.bin?url';
import suitTextureUrl from '../../bahan 3d/suit/texture/BASE_suit hand - Default Texture.png?url';
import bootsModelUrl from '../../bahan 3d/boots/boots024.gltf?url';
import bootsBinaryUrl from '../../bahan 3d/boots/boots024.bin?url';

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
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const FINGER_CURL = [
  ['index', [0.55, 0.75, 0.5]],
  ['middle', [0.6, 0.8, 0.55]],
  ['ring', [0.65, 0.85, 0.6]],
  ['pinky', [0.7, 0.9, 0.65]],
];

function makeMaterial(source, kind, texture) {
  const material = source.clone();
  material.name = source.name;
  material.vertexColors = false;
  material.transparent = false;
  material.blending = THREE.NoBlending;
  // Alpha nol adalah penanda objek motor/rider pada pass motion blur.
  material.opacity = 0;
  material.depthWrite = true;
  if (kind === 'suit') {
    material.map = texture;
    material.color.set(0xffffff);
    material.roughness = 0.55;
    material.metalness = 0.05;
  } else {
    material.color.set(0x8a8a8a);
    material.roughness = 0.48;
    material.metalness = 0.15;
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
 * Muat suit + boots asli dan retarget skeleton keduanya ke pose rider game.
 * Semua target yang diterima pose() berada di ruang lokal induk AssetRider.
 */
export async function loadRiderAssets() {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (url.includes('suit001_male.bin')) return suitBinaryUrl;
    if (url.includes('boots024.bin')) return bootsBinaryUrl;
    if (url.includes('BASE_suit')) return suitTextureUrl;
    return url;
  });
  const suitLoader = new GLTFLoader(manager);
  const bootsLoader = new GLTFLoader(manager);
  const [suit, boots, texture] = await Promise.all([
    suitLoader.loadAsync(suitModelUrl),
    bootsLoader.loadAsync(bootsModelUrl),
    new THREE.TextureLoader().loadAsync(suitTextureUrl),
  ]);
  texture.colorSpace = THREE.SRGBColorSpace;
  // glTF dan TextureLoader memakai konvensi UV yang berbeda.
  texture.flipY = false;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  const materials = [
    ...prepareScene(suit.scene, 'suit', texture),
    ...prepareScene(boots.scene, 'boots', null),
  ];
  const suitRest = captureRest(suit.scene);
  const root = new THREE.Group();
  root.name = 'AssetRider';
  root.scale.setScalar(ASSET_SCALE);
  root.add(suit.scene, boots.scene);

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
  let headOffset = null;

  const pose = ({ torsoPosition, torsoQuaternion, arms, legs, headPosition }) => {
    if (!torsoPosition || !torsoQuaternion || arms.length < 2 || legs.length < 2) return;

    // Reset ke bind pose agar tidak ada rotasi dari frame sebelumnya yang tersisa.
    for (const bone of suitRest.bones) {
      const rest = suitRest.rest.get(bone);
      bone.position.copy(rest.position);
      bone.quaternion.copy(rest.quaternion);
      bone.scale.copy(rest.scale);
    }

    // Titik tengah pinggul procedural menjadi anchor; skeleton aset tidak
    // hanya dipindahkan, tetapi seluruh badan mengikuti rotasi torso.
    const hipCenter = torsoPosition.clone().add(new THREE.Vector3(0, -0.01, 0.02).applyQuaternion(torsoQuaternion));
    root.quaternion.copy(torsoQuaternion);
    root.position.copy(hipCenter).sub(restHipCenter.clone().multiplyScalar(ASSET_SCALE).applyQuaternion(torsoQuaternion));
    root.updateWorldMatrix(true, true);

    const frame = root.parent || root;
    frame.updateWorldMatrix(true, false);
    frame.getWorldQuaternion(frameQuaternion);
    root.getWorldScale(rootScale);
    const lengthScale = rootScale.x || ASSET_SCALE;
    const toWorld = (point) => point.clone().applyMatrix4(frame.matrixWorld);
    const directionToWorld = (direction) => direction.clone().applyQuaternion(frameQuaternion).normalize();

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
      const upperLength = suitRest.rest.get(upper).length * lengthScale;
      const lowerLength = suitRest.rest.get(lower).length * lengthScale;
      // IK procedural menggeser bahu saat target di luar jangkauan. Terapkan
      // koreksi yang sama ke clavicle dan upperarm agar tangan tidak lepas.
      if (arm.shoulder && shoulder.distanceTo(wrist) > (upperLength + lowerLength) * 0.985) {
        const desiredShoulder = toWorld(arm.shoulder);
        const clavicle = suit.scene.getObjectByName(`clavicle_${suffix}`);
        aimBone(clavicle, upper, desiredShoulder, temporary);
        const localShoulder = desiredShoulder.applyMatrix4(upper.parent.matrixWorld.clone().invert());
        upper.position.copy(localShoulder);
        upper.updateMatrixWorld(true);
        shoulder = upper.getWorldPosition(new THREE.Vector3());
      }
      const elbow = solve(shoulder, wrist, upperLength, lowerLength, directionToWorld(arm.pole), new THREE.Vector3());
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

      const hip = thigh.getWorldPosition(new THREE.Vector3());
      const ankle = toWorld(leg.ankle);
      const thighLength = suitRest.rest.get(thigh).length * lengthScale;
      const calfLength = suitRest.rest.get(calf).length * lengthScale;
      const knee = solve(hip, ankle, thighLength, calfLength, directionToWorld(leg.pole), new THREE.Vector3());
      aimBone(thigh, calf, knee, temporary);
      aimBone(calf, foot, ankle, temporary);

      // Boots sumber sudah rata pada bind pose. Pertahankan orientasi itu,
      // lalu tambahkan pitch/yaw yang sama dengan boot procedural.
      const footWorld = frameQuaternion.clone().multiply(leg.bootQuaternion).multiply(suitRest.rest.get(foot).worldQuaternion);
      setWorldQuaternion(foot, footWorld, temporary);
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

    const head = suit.scene.getObjectByName('head');
    if (head) {
      const headLocal = head.getWorldPosition(new THREE.Vector3()).applyMatrix4(frame.matrixWorld.clone().invert());
      // Kalibrasi sekali dari helm procedural netral; offset kemudian mengikuti
      // bone kepala aset tanpa mengubah sudut pandang look-back rider.
      if (!headOffset) headOffset = headPosition ? headPosition.clone().sub(headLocal) : new THREE.Vector3(0, 0.086, 0.005);
      return { headPosition: headLocal.add(headOffset) };
    }
    return {};
  };

  return {
    root,
    pose,
    dispose() {
      const geometries = new Set();
      const textures = new Set();
      root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        for (const material of [].concat(object.material || [])) if (material.map) textures.add(material.map);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const map of textures) map.dispose();
    },
  };
}
