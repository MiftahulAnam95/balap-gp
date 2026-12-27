// Langit HDRI prosedural: tekstur equirectangular 2048×1024 yang digambar dari kode
// (gradien langit, awan sprite, glow matahari sesuai arah cahaya, tanah di bawah
// horizon) untuk dipakai sebagai background sekaligus sumber pencahayaan IBL (PMREM).
import * as THREE from 'three';

function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** UV equirect three.js untuk sebuah arah dunia (u wrap-around, v dari bawah). */
export function equirectUvForDirection(dir: THREE.Vector3): { u: number; v: number } {
  const u = Math.atan2(dir.z, dir.x) / (Math.PI * 2) + 0.5;
  const v = Math.asin(Math.max(-1, Math.min(1, dir.y))) / Math.PI + 0.5;
  return { u, v };
}

export function makeHdriSkyTexture(sunDir: THREE.Vector3, width = 2048, height = 1024): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d')!;
  const rand = mulberry(20261227);
  const horizonY = height * 0.5;

  // gradien vertikal: zenit → horizon (selaras warna fog game) → tanah
  const grad = g.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#1856b8');
  grad.addColorStop(0.34, '#5b9bd9');
  grad.addColorStop(0.5, '#bcd4ea');
  grad.addColorStop(0.545, '#ccd9cf');
  grad.addColorStop(0.64, '#5a6b4a');
  grad.addColorStop(1, '#22301e');
  g.fillStyle = grad;
  g.fillRect(0, 0, width, height);

  // sprite awan lembut (dipakai berulang dengan skala/alpha berbeda)
  const sprite = document.createElement('canvas');
  sprite.width = 256;
  sprite.height = 128;
  const sg = sprite.getContext('2d')!;
  const sgrad = sg.createRadialGradient(128, 64, 4, 128, 64, 124);
  sgrad.addColorStop(0, 'rgba(255,255,255,0.85)');
  sgrad.addColorStop(0.55, 'rgba(255,255,255,0.32)');
  sgrad.addColorStop(1, 'rgba(255,255,255,0)');
  sg.fillStyle = sgrad;
  sg.save();
  sg.scale(1, 0.5);
  sg.fillRect(0, 0, 256, 256);
  sg.restore();

  // lapisan awan di langit atas (lebih padat & gelap di bawahnya)
  for (let i = 0; i < 240; i++) {
    const w = 130 + rand() * 340;
    const hh = w * (0.16 + rand() * 0.14);
    const x = rand() * width;
    const y = horizonY - 30 - rand() * horizonY * 0.82;
    g.globalAlpha = 0.1 + rand() * 0.16;
    g.drawImage(sprite, x - w / 2, y - hh / 2, w, hh);
    g.globalAlpha = 0.05 + rand() * 0.08;
    g.drawImage(sprite, x - w / 2, y + hh * 0.22, w, hh * 0.8);
  }
  g.globalAlpha = 1;

  // tambalan tanah gelap di bawah horizon untuk variasi pantulan bawah
  for (let i = 0; i < 90; i++) {
    const w = 160 + rand() * 420;
    const hh = w * 0.3;
    const x = rand() * width;
    const y = horizonY + 24 + rand() * (height - horizonY - 60);
    g.globalAlpha = 0.08 + rand() * 0.12;
    g.fillStyle = rand() > 0.5 ? '#33422a' : '#4a4230';
    g.beginPath();
    g.ellipse(x, y, w / 2, hh / 2, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // glow + disk matahari tepat pada arah cahaya (dibungkus di seam u)
  const { u, v } = equirectUvForDirection(sunDir);
  const sunX = u * width;
  const sunY = (1 - v) * height;
  for (const ox of [-width, 0, width]) {
    const glow = g.createRadialGradient(sunX + ox, sunY, 4, sunX + ox, sunY, 300);
    glow.addColorStop(0, 'rgba(255,246,214,0.95)');
    glow.addColorStop(0.18, 'rgba(255,238,190,0.55)');
    glow.addColorStop(1, 'rgba(255,238,190,0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(sunX + ox, sunY, 300, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#fffbe8';
  g.beginPath();
  g.arc(sunX, sunY, 17, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
