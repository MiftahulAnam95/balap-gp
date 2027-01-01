/** Upload atlas yang sudah didekode sewaktu layar persiapan balapan terbuka,
 * bukan 20+ tekstur sekaligus pada frame pertama bersama seluruh motor AI. */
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
  return warmed;
}
