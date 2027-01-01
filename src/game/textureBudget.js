/** Atlas 2K/4K untuk lima motor dan lima rider mudah menghabiskan ratusan MB
 * memori GPU. Pada ponsel, atlas 1K sudah melebihi detail layar saat balapan;
 * desktop tetap memakai aset resolusi penuh (maksimum 2K per atlas). */
export function textureLimit(width, height, coarsePointer) {
  return coarsePointer && Math.min(width, height) < 600 ? 1024 : 2048;
}

/** Kecilkan gambar sebelum pertama kali diunggah ke GPU, bukan setelahnya. */
export function capTexture(texture, maxEdge) {
  const image = texture.image;
  if (!image?.width || !image?.height || Math.max(image.width, image.height) <= maxEdge) return false;
  const scale = maxEdge / Math.max(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext('2d');
  if (!context) return false;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  texture.image = canvas;
  texture.needsUpdate = true;
  return true;
}
