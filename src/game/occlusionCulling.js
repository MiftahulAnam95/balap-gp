import * as THREE from 'three';

const EDGE_MARGIN = 0.18; // m; jangan memotong siluet dinding/atap ketika kamera bergerak
export const SHADOW_TREE_LAYER = 2; // kamera utama dan kamera refleksi tidak melihat mesh salinan

/** Frustum bayangan memakai kelompok pohon lebih kecil hanya saat tier turun.
 * Keduanya memiliki transform yang sama; hanya SATU kelompok yang castShadow. */
export function configureTreeShadowCulling(shadowCamera, coarseTrees, fine) {
  if (fine) shadowCamera.layers.enable(SHADOW_TREE_LAYER);
  else shadowCamera.layers.disable(SHADOW_TREE_LAYER);
  for (const tree of coarseTrees) tree.castShadow = !fine;
}

/** Hanya kotak beton padat tanpa lubang (bukan pagar, kerumunan, atau atap).
 * matrix lingkungan hanya memutar sumbu Y; muka kotak menjadi empat quad tegak. */
export function opaqueBoxWalls(geometry, matrix) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const walls = [];
  const add = (ax, az, bx, bz) => {
    const a = new THREE.Vector3(ax, min.y, az).applyMatrix4(matrix);
    const b = new THREE.Vector3(bx, min.y, bz).applyMatrix4(matrix);
    walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, bottom: a.y, top: a.y + max.y - min.y });
  };
  for (const z of [min.z, max.z]) add(min.x, z, max.x, z);
  for (const x of [min.x, max.x]) add(x, min.z, x, max.z);
  return walls;
}

/** Sebuah AABB seluruhnya di balik SATU muka dinding padat bila semua delapan
 * sudutnya berada di belakang muka itu dan ray-nya jatuh di dalam quad.
 * Proyeksi perspektif kotak konveks ke bidang juga konveks: semua sudut di
 * dalam quad => tidak ada bagian di tengah yang bisa terlihat. Tanpa GPU query,
 * readPixels, atau dugaan dari beberapa titik yang bisa melewatkan celah. */
export function wallOccludesBox(camera, wall, bounds) {
  const ux = wall.bx - wall.ax;
  const uz = wall.bz - wall.az;
  const len2 = ux * ux + uz * uz;
  if (len2 < 1) return false;
  const nx = -uz;
  const nz = ux;
  const from = (camera.x - wall.ax) * nx + (camera.z - wall.az) * nz;
  if (Math.abs(from) < Math.sqrt(len2) * 0.7) return false; // kamera menyentuh/melintasi dinding
  const marginU = EDGE_MARGIN / Math.sqrt(len2);
  for (let ix = 0; ix < 2; ix++) {
    const x = ix ? bounds.max.x : bounds.min.x;
    for (let iy = 0; iy < 2; iy++) {
      const y = iy ? bounds.max.y : bounds.min.y;
      for (let iz = 0; iz < 2; iz++) {
        const z = iz ? bounds.max.z : bounds.min.z;
        const to = (x - wall.ax) * nx + (z - wall.az) * nz;
        if (from * to >= 0) return false; // objek tidak sepenuhnya di belakang bidang
        const t = from / (from - to);
        if (t <= 0 || t >= 1) return false;
        const px = camera.x + (x - camera.x) * t;
        const pz = camera.z + (z - camera.z) * t;
        const py = camera.y + (y - camera.y) * t;
        const u = ((px - wall.ax) * ux + (pz - wall.az) * uz) / len2;
        if (u <= marginU || u >= 1 - marginU || py <= wall.bottom + EDGE_MARGIN || py >= wall.top - EDGE_MARGIN)
          return false;
      }
    }
  }
  return true;
}

/** Culling hanya untuk bagian dunia yang statis dan tidak menghasilkan bayangan.
 * Frustum culling bawaan Three tetap berlaku pada setiap sel/segmen yang tersisa. */
export class StaticOcclusionCuller {
  constructor(root, walls, objects) {
    root.updateMatrixWorld(true);
    this.walls = walls;
    this.candidates = objects.map((object) => {
      if (object.isInstancedMesh) {
        if (!object.boundingBox) object.computeBoundingBox();
      } else if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      const bounds = (object.isInstancedMesh ? object.boundingBox : object.geometry.boundingBox)
        .clone().applyMatrix4(object.matrixWorld);
      return { object, bounds };
    });
    this.enabled = false;
    this.frustum = new THREE.Frustum();
    this.projection = new THREE.Matrix4();
  }

  update(camera, enabled) {
    if (!enabled) {
      if (this.enabled) for (const { object } of this.candidates) object.visible = true;
      this.enabled = false;
      return;
    }
    this.enabled = true;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { object, bounds } of this.candidates) {
      // Jangan uji sel di luar frustum: Three sudah menanganinya. Yang dekat
      // lensa juga tidak dihapus saat chase/helmet cam bergeser melintasi tembok.
      if (!this.frustum.intersectsBox(bounds) || bounds.distanceToPoint(camera.position) < 25) {
        object.visible = true;
        continue;
      }
      object.visible = true;
      for (const wall of this.walls) {
        if (!wallOccludesBox(camera.position, wall, bounds)) continue;
        object.visible = false;
        break;
      }
    }
  }
}

/** Potong aspal yang satu mesh sepanjang 4 km menjadi sektor berindeks.
 * Salin normal/warna/UV dari mesh utuh (termasuk di jahitan) supaya tidak ada
 * garis atau reset pola; Three dapat meng-frustum-cull tiap sektor sendiri. */
export function splitTrackRibbon(geometry, columns, rowsPerSector) {
  const position = geometry.attributes.position;
  const rows = position?.count / columns;
  if (!geometry.index || !position || !Number.isInteger(rows) || rowsPerSector < 1)
    throw new Error('Ribbon harus berindeks dengan jumlah kolom yang benar');
  const groups = new Map();
  const index = geometry.index;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    const row = Math.floor(Math.min(a, b, c) / columns);
    const section = Math.floor(row / rowsPerSector);
    if (!groups.has(section)) groups.set(section, []);
    groups.get(section).push(a, b, c);
  }
  const result = [];
  for (const [section, indices] of groups) {
    const from = section * rowsPerSector;
    const to = Math.min(rows - 1, from + rowsPerSector);
    const start = from * columns;
    const end = (to + 1) * columns;
    const mesh = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const array = attribute.array.slice(start * attribute.itemSize, end * attribute.itemSize);
      mesh.setAttribute(name, new THREE.BufferAttribute(array, attribute.itemSize, attribute.normalized));
    }
    mesh.setIndex(indices.map((n) => n - start));
    result.push(mesh);
  }
  return result;
}
