import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import suitModelUrl from '../../bahan 3d/suit/suit001_male.gltf?url';
import suitBinaryUrl from '../../bahan 3d/suit/suit001_male.bin?url';
import suitTextureUrl from '../../bahan 3d/suit/texture/BASE_suit hand - Default Texture.png?url';
import bootsModelUrl from '../../bahan 3d/boots/boots024.gltf?url';
import bootsBinaryUrl from '../../bahan 3d/boots/boots024.bin?url';
import bootsTextureUrl from '../../bahan 3d/boots/texture/Boots.png?url';
import helmetModelUrl from '../../bahan 3d/helmet/helmet078.gltf?url';
import helmetBinaryUrl from '../../bahan 3d/helmet/helmet078.bin?url';
import helmetTextureUrl from '../../bahan 3d/helmet/texture/mat_helmet000 - Default Texture.png?url';
import visorModelUrl from '../../bahan 3d/helmet/visorClosed078.gltf?url';
import visorBinaryUrl from '../../bahan 3d/helmet/visorClosed078.bin?url';
import visorTextureUrl from '../../bahan 3d/helmet/texture/mat_visor000 - Default Texture.png?url';

function loadTexture(loader, url) {
  return loader.loadAsync(url).then((texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    // Seluruh aset glTF di repo memakai konvensi UV glTF.
    texture.flipY = false;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  });
}

/** Hanya mengganti material/texture; geometri dan skeleton tidak diubah. */
function prepareScene(scene, map) {
  const oldMaterials = new Set();
  const materials = new Map();
  scene.traverse((object) => {
    if (!object.isMesh) return;
    const source = Array.isArray(object.material) ? object.material[0] : object.material;
    if (source) {
      oldMaterials.add(source);
      if (!materials.has(source)) {
        const material = source.clone();
        material.name = source.name;
        material.map = map;
        material.color.set(0xffffff);
        material.vertexColors = false;
        material.transparent = false;
        material.blending = THREE.NoBlending;
        // Alpha nol tetap menjadi penanda objek pada pass motion blur.
        material.opacity = 0;
        material.depthWrite = true;
        material.needsUpdate = true;
        materials.set(source, material);
      }
      object.material = materials.get(source);
    }
    object.userData.riderAsset = true;
    object.castShadow = true;
    object.receiveShadow = true;
    object.frustumCulled = false;
  });
  for (const material of oldMaterials) material.dispose();
  return [...materials.values()];
}

/**
 * Muat suit, boots, helm, dan visor apa adanya.
 * Tidak ada retarget, perubahan bind pose, atau deformasi skeleton.
 * pose() hanya memindahkan/merotasi root agar rider mengikuti motor.
 */
export async function loadRiderAssets() {
  const manager = new THREE.LoadingManager();
  const urls = new Map([
    ['suit001_male.bin', suitBinaryUrl],
    ['boots024.bin', bootsBinaryUrl],
    ['helmet078.bin', helmetBinaryUrl],
    ['visorClosed078.bin', visorBinaryUrl],
    ['BASE_suit', suitTextureUrl],
    ['Boots.png', bootsTextureUrl],
    ['mat_helmet000', helmetTextureUrl],
    ['mat_visor000', visorTextureUrl],
  ]);
  manager.setURLModifier((url) => {
    for (const [key, value] of urls) if (url.includes(key)) return value;
    return url;
  });
  const loader = new GLTFLoader(manager);
  const textureLoader = new THREE.TextureLoader();
  const [suit, boots, helmet, visor, suitTexture, bootsTexture, helmetTexture, visorTexture] = await Promise.all([
    loader.loadAsync(suitModelUrl),
    loader.loadAsync(bootsModelUrl),
    loader.loadAsync(helmetModelUrl),
    loader.loadAsync(visorModelUrl),
    loadTexture(textureLoader, suitTextureUrl),
    loadTexture(textureLoader, bootsTextureUrl),
    loadTexture(textureLoader, helmetTextureUrl),
    loadTexture(textureLoader, visorTextureUrl),
  ]);

  const materials = [
    ...prepareScene(suit.scene, suitTexture),
    ...prepareScene(boots.scene, bootsTexture),
    ...prepareScene(helmet.scene, helmetTexture),
    ...prepareScene(visor.scene, visorTexture),
  ];

  const root = new THREE.Group();
  root.name = 'AssetRider';
  root.add(suit.scene, boots.scene);

  // Bone helmet suit mempunyai orientasi bind pose yang sesuai dengan aset helm.
  // Menempelkan helm tidak mengubah transform bone suit tersebut.
  const helmetAnchor = suit.scene.getObjectByName('helmet');
  if (helmetAnchor) helmetAnchor.add(helmet.scene, visor.scene);
  else root.add(helmet.scene, visor.scene);

  // Anchor pinggul hanya untuk menempatkan root; bukan retarget atau IK.
  suit.scene.updateMatrixWorld(true);
  const restHipCenter = new THREE.Vector3();
  for (const name of ['thigh_l', 'thigh_r']) {
    const bone = suit.scene.getObjectByName(name);
    if (bone) restHipCenter.add(bone.getWorldPosition(new THREE.Vector3()));
  }
  restHipCenter.multiplyScalar(0.5);
  const restHead = suit.scene.getObjectByName('head')?.getWorldPosition(new THREE.Vector3())
    ?? restHipCenter.clone().add(new THREE.Vector3(0, 0.6, 0));
  const yAxis = new THREE.Vector3(0, 1, 0);

  const pose = ({ torsoPosition, torsoQuaternion, headPosition, look = 0, steer = 0 }) => {
    if (!torsoPosition || !torsoQuaternion) return;

    // Semua animasi tetap berupa transformasi rigid root. Tidak ada bone yang
    // di-retarget dan tidak ada vertex/skeleton yang dideformasi.
    const rootQuaternion = torsoQuaternion.clone();
    const yaw = -look * 0.16 - steer * 0.12;
    if (Math.abs(yaw) > 1e-5) {
      rootQuaternion.multiply(new THREE.Quaternion().setFromAxisAngle(yAxis, yaw));
    }

    const hipCenter = torsoPosition.clone().add(new THREE.Vector3(0, -0.01, 0.02).applyQuaternion(rootQuaternion));
    const rootPosition = hipCenter.sub(restHipCenter.clone().applyQuaternion(rootQuaternion));

    // Target kepala dari pose sebelumnya dipakai sebagai anchor tambahan.
    // Sebagian koreksi dipindahkan ke root agar tuck/brake/lean tetap terbaca,
    // sementara pinggul tetap menjadi anchor utama di atas motor.
    if (headPosition) {
      const predictedHead = restHead.clone().applyQuaternion(rootQuaternion).add(rootPosition);
      const correction = headPosition.clone().sub(predictedHead);
      const maxCorrection = 0.18;
      if (correction.length() > maxCorrection) correction.setLength(maxCorrection);
      rootPosition.addScaledVector(correction, 0.35);
    }

    root.quaternion.copy(rootQuaternion);
    root.position.copy(rootPosition);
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
      for (const texture of textures) texture.dispose();
    },
  };
}
