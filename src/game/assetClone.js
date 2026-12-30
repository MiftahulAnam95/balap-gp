import { clone } from 'three/addons/utils/SkeletonUtils.js';

/**
 * Clone hierarki ber-skeleton untuk motor/rider tambahan. Geometri, material sumber, dan
 * tekstur tetap dipakai bersama; yang baru hanya node dan tulangnya.
 *
 * SkeletonUtils.clone memberi SETIAP SkinnedMesh skeleton sendiri. Pada aset aslinya banyak
 * mesh berbagi satu skeleton, jadi di sini pembagian itu dipulihkan: satu bone texture dan
 * satu pembaruan matriks tulang per skeleton, bukan per mesh.
 */
export function cloneSkinned(source) {
  const copy = clone(source);
  const from = [];
  const to = [];
  source.traverse((o) => o.isSkinnedMesh && from.push(o));
  copy.traverse((o) => o.isSkinnedMesh && to.push(o));
  const shared = new Map();
  from.forEach((mesh, i) => {
    const first = shared.get(mesh.skeleton);
    if (first) to[i].skeleton = first;
    else shared.set(mesh.skeleton, to[i].skeleton);
  });
  return copy;
}
