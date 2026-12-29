import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import modelUrl from '../../bahan 3d/motor/ducati/ducati.gltf?url';
import binaryUrl from '../../bahan 3d/motor/ducati/chassis104.bin?url';
import liveryUrl from '../../bahan 3d/motor/ducati/texture/livery001_d.png?url';
import brakeUrl from '../../bahan 3d/motor/ducati/texture/brake001_d.png?url';
import cockpitUrl from '../../bahan 3d/motor/ducati/texture/cockpit001_d.png?url';
import chainUrl from '../../bahan 3d/motor/ducati/texture/chain1_001_d.png?url';

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Material opaque memakai alpha 0 sebagai penanda motor untuk motion blur. */
function opaqueMaterial(name, options = {}) {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.5,
    metalness: 0.1,
    ...options,
  });
  material.name = name;
  material.vertexColors = false;
  material.blending = THREE.NoBlending;
  material.opacity = 0;
  return material;
}

function glassMaterial(name, opacity) {
  const material = new THREE.MeshPhysicalMaterial({
    color: 0x9fc5d8,
    transparent: true,
    opacity,
    roughness: 0.08,
    metalness: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  material.name = name;
  material.vertexColors = false;
  material.blending = THREE.NormalBlending;
  return material;
}

function materialFor(name, textures) {
  if (name === 'mat_livery001') {
    const material = new THREE.MeshPhysicalMaterial({
      map: textures.livery,
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
    });
    material.name = name;
    material.vertexColors = false;
    material.blending = THREE.NoBlending;
    material.opacity = 0;
    return material;
  }
  if (name === 'mat_glass001') return glassMaterial(name, 0.28);
  if (name === 'mat_innerglass001') return glassMaterial(name, 0.18);

  const palette = {
    mat_cockpit001: { map: textures.cockpit, color: 0xffffff, roughness: 0.36, metalness: 0.18 },
    mat_tyre001_001: { color: 0x111214, roughness: 0.82, metalness: 0.05 },
    mat_lights001: { color: 0xfff0c2, emissive: 0xffc766, emissiveIntensity: 1.4, roughness: 0.2 },
    mat_brake001: { map: textures.brake, color: 0xffffff, roughness: 0.28, metalness: 0.85, emissive: 0xff3a08, emissiveIntensity: 0 },
    // Warna yang diminta untuk bagian mechanic pada aset Ducati.
    mat_mechanics001: { color: 0x262626, roughness: 0.52, metalness: 0.35 },
    mat_rim001: { color: 0x8f9298, roughness: 0.28, metalness: 0.9 },
    mat_chain1_001: { map: textures.chain, color: 0xffffff, roughness: 0.32, metalness: 0.9 },
    mat_gauge001: { color: 0x10141a, roughness: 0.4, metalness: 0.15 },
  };
  return opaqueMaterial(name, palette[name] ?? { color: 0x555555 });
}

function boneWithRest(scene, name, extra = {}) {
  const bone = scene.getObjectByName(name);
  return bone ? { bone, rest: bone.quaternion.clone(), ...extra } : null;
}

/**
 * Muat model Ducati asli beserta texture livery, brake, cockpit, dan chain.
 * Koordinat aset: +x depan, +y atas, sumbu roda = z. Game: +z depan, +y atas.
 */
export async function loadDucatiAsset() {
  const manager = new THREE.LoadingManager();
  // glTF tidak memuat URI texture secara otomatis; BIN tetap dirujuk dari gltf.
  manager.setURLModifier((url) => {
    if (url.includes('chassis104.bin')) return binaryUrl;
    if (url.includes('livery001_d.png')) return liveryUrl;
    if (url.includes('brake001_d.png')) return brakeUrl;
    if (url.includes('cockpit001_d.png')) return cockpitUrl;
    if (url.includes('chain1_001_d.png')) return chainUrl;
    return url;
  });
  const loader = new GLTFLoader(manager);
  const textureLoader = new THREE.TextureLoader();
  const [gltf, livery, brake, cockpit, chain] = await Promise.all([
    loader.loadAsync(modelUrl),
    ...[liveryUrl, brakeUrl, cockpitUrl, chainUrl].map((url) => textureLoader.loadAsync(url)),
  ]);
  const textures = { livery, brake, cockpit, chain };
  for (const texture of Object.values(textures)) {
    texture.colorSpace = THREE.SRGBColorSpace;
    // Tekstur glTF memakai konvensi UV yang berbeda dari TextureLoader default.
    texture.flipY = false;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
  }

  const root = new THREE.Group();
  root.name = 'DucatiMotor';
  root.rotation.y = -Math.PI / 2;
  root.add(gltf.scene);

  const materials = new Map();
  const oldMaterials = new Set();
  let brakeMaterial = null;
  gltf.scene.traverse((object) => {
    if (!object.isMesh) return;
    const source = Array.isArray(object.material) ? object.material[0] : object.material;
    if (source) oldMaterials.add(source);
    const name = source?.name ?? 'mat_unknown';
    if (!materials.has(name)) materials.set(name, materialFor(name, textures));
    const material = materials.get(name);
    object.material = material;
    object.geometry.deleteAttribute('color');
    object.userData.ducatiAsset = true;
    object.castShadow = !material.transparent;
    object.receiveShadow = true;
    object.frustumCulled = false;
    if (material.transparent) object.renderOrder = 2;
    if (name === 'mat_brake001') brakeMaterial = material;
  });
  for (const material of oldMaterials) material.dispose();

  const wheels = [
    boneWithRest(gltf.scene, 'BONE_B_VIS_WHEEL', { front: false }),
    boneWithRest(gltf.scene, 'BONE_F_VIS_WHEEL', { front: true }),
  ].filter(Boolean);
  const steering = [
    boneWithRest(gltf.scene, 'BONE_HANDLE'),
    boneWithRest(gltf.scene, 'BONE_F_SUSP'),
  ].filter(Boolean);
  const rotation = new THREE.Quaternion();
  const sockets = {
    rider: gltf.scene.getObjectByName('SOCKET_RIDER'),
    leftFoot: gltf.scene.getObjectByName('SOCKET_LEFT_FOOT'),
    rightFoot: gltf.scene.getObjectByName('SOCKET_RIGHT_FOOT'),
    leftGrip: gltf.scene.getObjectByName('BONE_L_GRIP'),
    rightGrip: gltf.scene.getObjectByName('BONE_R_GRIP'),
  };

  return {
    root,
    sockets,
    brakeMaterial,
    /** Roda berputar sekitar sumbu lokal z; setir mengikuti sumbu fork lokal y. */
    pose(wheelF, wheelR, steer) {
      for (const wheel of wheels) {
        const angle = -((wheel.front ? wheelF : wheelR) % (Math.PI * 2));
        wheel.bone.quaternion.copy(wheel.rest).multiply(rotation.setFromAxisAngle(Z_AXIS, angle));
      }
      for (const part of steering) {
        part.bone.quaternion.copy(part.rest).multiply(rotation.setFromAxisAngle(Y_AXIS, steer));
      }
    },
    dispose() {
      const geometries = new Set();
      const textures = new Set();
      root.traverse((object) => object.geometry && geometries.add(object.geometry));
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials.values()) {
        if (material.map) textures.add(material.map);
        material.dispose();
      }
      for (const texture of textures) texture.dispose();
    },
  };
}
