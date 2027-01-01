import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { cloneSkinned } from './assetClone.js';

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Opaque memakai alpha 0 sebagai penanda motor untuk pass motion blur. */
function opaqueMaterial(name, options = {}) {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.5, metalness: 0.1, ...options,
  });
  material.name = name;
  material.vertexColors = false;
  material.blending = THREE.NoBlending;
  material.opacity = 0;
  return material;
}

function glassMaterial(name, opacity) {
  const material = new THREE.MeshPhysicalMaterial({
    color: 0x9fc5d8, transparent: true, opacity,
    roughness: 0.08, metalness: 0, side: THREE.DoubleSide, depthWrite: false,
  });
  material.name = name;
  material.vertexColors = false;
  material.blending = THREE.NormalBlending;
  return material;
}

function materialFor(name, textures, tyreNames) {
  if (name === 'mat_livery001') {
    const material = new THREE.MeshPhysicalMaterial({
      map: textures.livery, color: 0xffffff, roughness: 0.28,
      metalness: 0.09, clearcoat: 1, clearcoatRoughness: 0.08,
    });
    material.name = name;
    material.vertexColors = false;
    material.blending = THREE.NoBlending;
    material.opacity = 0;
    return material;
  }
  if (name === 'mat_glass001') return glassMaterial(name, 0.28);
  if (name === 'mat_innerglass001') return glassMaterial(name, 0.18);
  if (tyreNames.has(name))
    return opaqueMaterial(name, { map: textures.tyre, color: 0xffffff, roughness: 0.9, metalness: 0 });

  const palette = {
    mat_cockpit001: { map: textures.cockpit, color: 0xffffff, roughness: 0.36, metalness: 0.18 },
    mat_lights001: { color: 0xfff0c2, emissive: 0xffc766, emissiveIntensity: 1.4, roughness: 0.2 },
    // Piringan tetap bermaterial logam; tidak ada lampu/pijar ketika pengereman.
    mat_brake001: { map: textures.brake, color: 0xffffff, roughness: 0.28, metalness: 0.85 },
    mat_mechanics001: { map: textures.mechanics, color: 0xffffff, roughness: 0.52, metalness: 0.35 },
    mat_rim001: { map: textures.rim, color: 0xffffff, roughness: 0.28, metalness: 0.9 },
    mat_chain1_001: { map: textures.chain, color: 0xffffff, roughness: 0.32, metalness: 0.9 },
  };
  return opaqueMaterial(name, palette[name] ?? { color: 0x555555 });
}

function boneWithRest(scene, name, extra = {}) {
  const bone = scene.getObjectByName(name);
  return bone ? { bone, rest: bone.quaternion.clone(), ...extra } : null;
}

/**
 * Model MotoGP, Kalex Moto2, dan Honda Moto3 berorientasi +x depan, roda berporos z.
 * Binary glTF dan atlas ada di folder terpisah; setiap model dimuat satu kali, lalu
 * hierarchy/skeleton di-clone agar animasi tiap motor mandiri tanpa menggandakan VRAM.
 */
export function createBikeAssetLoader({ name, modelUrl, binaryUrl, binaryName, textureUrls, tyreMaterials, repeat = {}, virtualSockets = {}, maxTextureSize = {} }) {
  let shared = null;
  const tyreNames = new Set(tyreMaterials);

  const loadShared = () => {
    shared ??= loadSharedOnce().catch((error) => {
      shared = null; // kegagalan jaringan boleh dicoba lagi
      throw error;
    });
    return shared;
  };

  async function loadSharedOnce() {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => url.includes(binaryName) ? binaryUrl : url);
    const loader = new GLTFLoader(manager);
    const textureLoader = new THREE.TextureLoader();
    const entries = Object.entries(textureUrls);
    const [gltf, ...images] = await Promise.all([
      loader.loadAsync(modelUrl),
      ...entries.map(async ([kind, url]) => {
        const texture = await textureLoader.loadAsync(url);
        texture.userData.sourceUrl = url; // atlas tetap terlacak sesudah image di-resize
        const image = texture.image;
        const max = maxTextureSize[kind];
        if (max && Math.max(image.width, image.height) > max) {
          // Lima livery & atlas mekanis 4K sekaligus memerlukan >850 MB VRAM.
          // Canvas 2K tetap memakai karya/UV rider yang sama, tetapi hanya 1/4
          // memori GPU per atlas. Resize begitu foto siap untuk menekan peak RAM.
          const scale = max / Math.max(image.width, image.height);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(image.width * scale);
          canvas.height = Math.round(image.height * scale);
          const context = canvas.getContext('2d');
          if (context) {
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            texture.image = canvas;
            texture.needsUpdate = true;
          }
        }
        return texture;
      }),
    ]);
    const textures = Object.fromEntries(entries.map(([kind], i) => [kind, images[i]]));
    for (const [kind, texture] of Object.entries(textures)) {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false; // UV glTF, bukan konvensi TextureLoader default
      texture.anisotropy = 8;
      // Sebagian MotoGP, Kalex, dan Honda Moto3 memakai UV U 1..2 untuk
      // livery, V 1..2 untuk cockpit. Tanpa Repeat fairing terkunci di tepi atlas.
      if (repeat[kind]?.includes('s')) texture.wrapS = THREE.RepeatWrapping;
      if (repeat[kind]?.includes('t')) texture.wrapT = THREE.RepeatWrapping;
      texture.needsUpdate = true;
      texture.userData.shared = true;
    }
    // UV ban memutar keliling roda; ulangi arah V agar tepi atlas tidak tertarik.
    textures.tyre.wrapT = THREE.RepeatWrapping;
    return { template: gltf.scene, textures };
  }

  const loadBikeAsset = async () => {
    const { template, textures } = await loadShared();
    const scene = cloneSkinned(template);
    const root = new THREE.Group();
    root.name = name;
    root.rotation.y = -Math.PI / 2; // +x aset -> +z game, +z aset -> -x game
    root.add(scene);

    const materials = new Map();
    const oldMaterials = new Set();
    const tyres = [];
    scene.traverse((object) => {
      if (!object.isMesh) return;
      const source = Array.isArray(object.material) ? object.material[0] : object.material;
      if (source) oldMaterials.add(source);
      const materialName = source?.name ?? 'mat_unknown';
      if (materialName === 'mat_gauge001') {
        // Tiap glTF memiliki mesh khusus layar instrumen. Sembunyikan hanya
        // layarnya, bukan fairing/kaca kokpit atau komponen motor lainnya.
        object.visible = false;
        return;
      }
      if (!materials.has(materialName)) materials.set(materialName, materialFor(materialName, textures, tyreNames));
      const material = materials.get(materialName);
      object.material = material;
      object.geometry.deleteAttribute('color');
      object.userData.motorAsset = true;
      object.castShadow = !material.transparent;
      object.receiveShadow = true;
      object.frustumCulled = false; // bind pose bbox tidak mencakup gerakan skeleton
      if (material.transparent) object.renderOrder = 2;
      if (tyreNames.has(materialName)) tyres.push(object);
    });
    for (const material of oldMaterials) material.dispose();

    const wheels = [
      boneWithRest(scene, 'BONE_B_VIS_WHEEL', { front: false }),
      boneWithRest(scene, 'BONE_F_VIS_WHEEL', { front: true }),
    ].filter(Boolean);
    const steering = boneWithRest(scene, 'BONE_HANDLE');
    const rightGrip = boneWithRest(scene, 'BONE_R_GRIP');
    // Grip kanan berputar pada sumbu setang (+z lokal BONE_HANDLE). Konversi ke
    // ruang bone grip saat bind pose; tidak memutar rem atau setang kiri.
    const throttleAxis = rightGrip ? Z_AXIS.clone().applyQuaternion(rightGrip.rest.clone().invert()) : null;
    const rotation = new THREE.Quaternion();

    // Mesh ban skinned, bukan anak bone: simpan vertex di ruang bone berbobot
    // terbesar, sehingga kontak aspal tetap akurat saat roda berputar & motor rebah.
    const tyreContacts = { front: [], rear: [] };
    const point = new THREE.Vector3();
    for (const mesh of tyres) {
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      const byBone = new Map();
      for (let i = 0; i < position.count; i++) {
        let main = 0;
        for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, main)) main = k;
        const index = skinIndex.getComponent(i, main);
        if (!byBone.has(index)) byBone.set(index, []);
        point.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(mesh.skeleton.boneInverses[index]);
        byBone.get(index).push(point.x, point.y, point.z);
      }
      for (const [index, points] of byBone) {
        const bone = mesh.skeleton.bones[index];
        const list = /^BONE_F_/.test(bone.name) ? tyreContacts.front : tyreContacts.rear;
        list.push({ bone, points: new Float32Array(points) });
      }
    }

    // Ducati dan Yamaha punya socket duduk/kaki; model lain memakai socket
    // virtual sesuai geometri masing-masing, bukan koordinat Ducati.
    const sockets = {
      rider: scene.getObjectByName('SOCKET_RIDER'),
      leftFoot: scene.getObjectByName('SOCKET_LEFT_FOOT'),
      rightFoot: scene.getObjectByName('SOCKET_RIGHT_FOOT'),
      leftGrip: scene.getObjectByName('BONE_L_GRIP'),
      rightGrip: scene.getObjectByName('BONE_R_GRIP'),
    };
    for (const [key, position] of Object.entries(virtualSockets)) {
      const socket = new THREE.Object3D();
      socket.name = `VIRTUAL_${key.toUpperCase()}`;
      socket.position.set(...position); // ruang lokal glTF (+x depan, +/-z samping)
      scene.add(socket);
      sockets[key] = socket;
    }

    return {
      root, sockets, tyreContacts,
      liveryMaterial: materials.get('mat_livery001'),
      /** Roda dan setang mengikuti fisika; grip kanan ikut putaran gas rider. */
      pose(wheelF, wheelR, steer, throttleAngle = 0) {
        for (const wheel of wheels) {
          const angle = -((wheel.front ? wheelF : wheelR) % (Math.PI * 2));
          wheel.bone.quaternion.copy(wheel.rest).multiply(rotation.setFromAxisAngle(Z_AXIS, angle));
        }
        if (steering) steering.bone.quaternion.copy(steering.rest).multiply(rotation.setFromAxisAngle(Y_AXIS, steer));
        if (rightGrip) rightGrip.bone.quaternion.copy(rightGrip.rest).multiply(rotation.setFromAxisAngle(throttleAxis, throttleAngle));
      },
      dispose() {
        // Hanya material per instance. Geometri/tekstur dipakai bersama semua motor.
        for (const material of materials.values()) material.dispose();
      },
    };
  };
  // Prefetch menu cukup mendekode template/atlas, tanpa membuat skeleton dan
  // material tambahan sampai rider benar-benar dipilih atau masuk grid.
  loadBikeAsset.preload = loadShared;
  return loadBikeAsset;
}
