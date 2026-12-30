import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { cloneSkinned } from './assetClone.js';
import modelUrl from '../../bahan 3d/motor/ducati/ducati.gltf?url';
import binaryUrl from '../../bahan 3d/motor/ducati/chassis104.bin?url';
import liveryUrl from '../../bahan 3d/motor/ducati/texture/livery001_d.png?url';
import brakeUrl from '../../bahan 3d/motor/ducati/texture/brake001_d.png?url';
import cockpitUrl from '../../bahan 3d/motor/ducati/texture/cockpit001_d.png?url';
import chainUrl from '../../bahan 3d/motor/ducati/texture/chain1_001_d.png?url';

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * Tekstur halus ban slick gelap agar putaran roda terbaca jelas saat melaju
 * tanpa mengubah tampilan ban balap hitam asli.
 * Konvensi UV aset: u melintasi lebar ban (sidewall -> crown -> sidewall), v mengelilingi ban.
 */
function createSlickTyreTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Dasar karet hitam gelap sedikit hangat di bahu ban
  ctx.fillStyle = '#121316';
  ctx.fillRect(0, 0, size, size);

  // Gradien sangat halus untuk membedakan crown kontak & bahu/sidewall
  const g = ctx.createLinearGradient(0, 0, size, 0);
  g.addColorStop(0.0, '#181a1f');
  g.addColorStop(0.18, '#14161a');
  g.addColorStop(0.5, '#0f1013');
  g.addColorStop(0.82, '#14161a');
  g.addColorStop(1.0, '#181a1f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Garis alur/tanda compound melingkar sangat tipis + variasi tekstur karet halus
  for (let i = 0; i < 420; i++) {
    const x = (i * 73) % size;
    const y = (i * 197) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, y, 3, 18);
  }

  // Marka kecil khas ban slick balap di sidewall (2 posisi berseberangan 180°)
  for (const y of [size * 0.25, size * 0.75]) {
    for (const x of [size * 0.08, size * 0.92]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(x < size * 0.5 ? -Math.PI / 2 : Math.PI / 2);
      // Segmen lengkung putih/abu redup di dinding ban agar rotasi ban terlihat nyata
      ctx.fillStyle = 'rgba(210, 214, 222, 0.55)';
      ctx.fillRect(-38, -5, 76, 10);
      ctx.fillStyle = 'rgba(225, 192, 58, 0.45)';
      ctx.fillRect(-16, 7, 32, 4);
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.flipY = false;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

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
    mat_tyre001_001: { map: textures.tyre, color: 0xffffff, roughness: 0.82, metalness: 0.04 },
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
let shared = null;

/**
 * glTF (8,5 MB) dan tekstur (livery 4096 px) dimuat & di-decode SATU kali untuk seluruh
 * motor di lintasan. Tiap motor hanya meng-clone hierarki + skeleton; geometri dan tekstur
 * dipakai bersama. Tanpa ini enam motor berarti enam salinan tekstur di VRAM.
 */
function loadShared() {
  shared ??= loadSharedOnce().catch((error) => {
    shared = null; // kegagalan jaringan boleh dicoba lagi oleh motor berikutnya
    throw error;
  });
  return shared;
}

async function loadSharedOnce() {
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
  const tyre = createSlickTyreTexture();
  const textures = { livery, brake, cockpit, chain, tyre };
  for (const [key, texture] of Object.entries(textures)) {
    if (key === 'tyre') continue;
    texture.colorSpace = THREE.SRGBColorSpace;
    // Tekstur glTF memakai konvensi UV yang berbeda dari TextureLoader default.
    texture.flipY = false;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
  }
  return { template: gltf.scene, textures };
}

export async function loadDucatiAsset() {
  const { template, textures } = await loadShared();
  // Skeleton (roda, setir) harus milik motor ini sendiri, jadi clone lewat SkeletonUtils.
  const gltf = { scene: cloneSkinned(template) };

  const root = new THREE.Group();
  root.name = 'DucatiMotor';
  root.rotation.y = -Math.PI / 2;
  root.add(gltf.scene);

  const materials = new Map();
  const oldMaterials = new Set();
  let brakeMaterial = null;
  // Kumpulkan mesh ban (depan + belakang) agar BikeModel.alignGroundContact bisa
  // menghitung titik terendah ban yang sungguhan terlihat — bukan ban prosedural yang
  // disembunyikan saat aset Ducati aktif.
  const tyres = [];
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
    if (name === 'mat_tyre001_001') tyres.push(object);
  });
  for (const material of oldMaterials) material.dispose();

  const wheels = [
    boneWithRest(gltf.scene, 'BONE_B_VIS_WHEEL', { front: false }),
    boneWithRest(gltf.scene, 'BONE_F_VIS_WHEEL', { front: true }),
  ].filter(Boolean);

  // Titik ban untuk kontak aspal. Mesh ban di-skin ke bone roda (bukan anak bone di
  // scene graph), jadi depan/belakang ditentukan dari bone ber-bobot terbesar.
  // Titik disimpan di ruang lokal bone: posisi dunia = bone.matrixWorld x titik,
  // otomatis mengikuti putaran roda, setir, dan rebah.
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
  // BONE_F_SUSP adalah child dari BONE_HANDLE, jadi cukup memutar BONE_HANDLE
  // agar garpu depan, spatbor, dan roda depan tidak berputar ganda.
  const steering = [
    boneWithRest(gltf.scene, 'BONE_HANDLE'),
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
    tyreContacts,
    brakeMaterial,
    liveryMaterial: materials.get('mat_livery001'),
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
      // Geometri & tekstur milik bersama (lihat loadShared); hanya material milik motor ini.
      for (const material of materials.values()) material.dispose();
    },
  };
}
