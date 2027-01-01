/** Upload atlas yang sudah didekode sewaktu layar persiapan balapan terbuka,
 * bukan pada frame pertama di trek bersama motor terpilih/seluruh motor AI. */
export function prewarmModelTextures(renderer, model, warmed = new Set()) {
  const visit = (object) => {
    if (!object?.visible) return;
    for (const material of [].concat(object.material ?? [])) {
      const texture = material?.map;
      if (!texture || warmed.has(texture)) continue;
      renderer.initTexture(texture);
      warmed.add(texture);
    }
    for (const child of object.children ?? []) visit(child);
  };
  visit(model.motorAsset?.root);
  visit(model.assetRider?.root);
  if (renderer.getContext?.()?.isContextLost?.())
    throw new Error('WebGL kehilangan konteks saat memuat tekstur motor. Coba lagi atau muat ulang game.');
  return warmed;
}
