import * as THREE from 'three';

// Suit glTF adalah SATU SkinnedMesh untuk seluruh tubuh. Mengubah visible pada
// bone tangan tidak menyembunyikan segitiga dada/kepala; buat draw call terpisah
// memakai vertex asli, atlas asli, dan skeleton yang sama dengan suit balapan.
const ARM_BONE = /^(?:lowerarm|hand|index|middle|ring|pinky|thumb)_/;
const MIN_ARM_WEIGHT = 0.64;

/** Ambil hanya segitiga lengan bawah + sarung tangan rider dari suit ber-skeleton. */
export function createHelmetArms(source) {
  if (!source?.isSkinnedMesh) return null;
  const { geometry, skeleton } = source;
  const { position, skinIndex, skinWeight } = geometry.attributes;
  if (!position || !skinIndex || !skinWeight || !skeleton?.bones?.length) return null;

  const weights = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    for (let k = 0; k < 4; k++) {
      if (ARM_BONE.test(skeleton.bones[skinIndex.getComponent(i, k)]?.name ?? '')) {
        weights[i] += skinWeight.getComponent(i, k);
      }
    }
  }
  const indices = [];
  const sourceIndex = geometry.index;
  for (let i = 0, n = sourceIndex?.count ?? position.count; i + 2 < n; i += 3) {
    const a = sourceIndex ? sourceIndex.getX(i) : i;
    const b = sourceIndex ? sourceIndex.getX(i + 1) : i + 1;
    const c = sourceIndex ? sourceIndex.getX(i + 2) : i + 2;
    // Semua sudut harus menjadi bagian lengan: tidak ada segitiga torso/helm
    // yang masih bisa muncul di depan lensa saat rider menunduk/menoleh.
    if (Math.min(weights[a], weights[b], weights[c]) >= MIN_ARM_WEIGHT) indices.push(a, b, c);
  }
  if (!indices.length) return null; // suit rusak/tanpa skin: gunakan fallback prosedural

  const armsGeometry = geometry.clone();
  armsGeometry.setIndex(indices);
  armsGeometry.clearGroups(); // grup material suit utuh tidak sesuai index subset
  const arms = new THREE.SkinnedMesh(armsGeometry, source.material);
  arms.name = 'HelmetSuitArms';
  arms.bindMode = source.bindMode;
  arms.bind(skeleton, source.bindMatrix);
  arms.bindMatrixInverse.copy(source.bindMatrixInverse);
  arms.position.copy(source.position);
  arms.quaternion.copy(source.quaternion);
  arms.scale.copy(source.scale);
  arms.frustumCulled = false; // bbox bind pose tidak mengikuti pose/gerak kamera
  arms.castShadow = false; // bayangan rider sudah berasal dari suit penuh di mode luar
  arms.receiveShadow = source.receiveShadow;
  arms.userData.riderAsset = true;
  arms.visible = false;
  return arms;
}
