import * as THREE from 'three';
import { normalizeClass } from './classes.js';

/**
 * Satu rider nyata = satu motor pabrikan, livery motor, dan empat atlas perlengkapan.
 * Setiap rider menentukan suit sesuai sponsor dan model helm/visor/boots sendiri.
 * Moto2/Moto3 tetap memakai Kalex/Honda, suit Alpinestars, serta helm Arai.
 */
export const RIDERS = [
  { id: 'marquez', name: 'Marc Márquez', number: 93, bike: 'ducati', suit: 'alpinestars', helmet: 'shoei', boots: 'alpinestars', main: '#bd191d', accent: '#f4f2ec', paint: false, classId: 'motogp' },
  { id: 'quartararo', name: 'Fabio Quartararo', number: 20, bike: 'yamaha', suit: 'alpinestars', helmet: 'hjc', boots: 'alpinestars', main: '#1459a0', accent: '#f4f2ec', paint: false, classId: 'motogp' },
  { id: 'mir', name: 'Joan Mir', number: 36, bike: 'honda', suit: 'dainese', helmet: 'kabuto', boots: 'dainese', main: '#bb212d', accent: '#f4f2ec', paint: false, classId: 'motogp' },
  { id: 'bezzecchi', name: 'Marco Bezzecchi', number: 72, bike: 'aprilia', suit: 'dainese', helmet: 'agv', boots: 'dainese', main: '#252a30', accent: '#d02e42', paint: false, classId: 'motogp' },
  { id: 'acosta', name: 'Pedro Acosta', number: 37, bike: 'ktm', suit: 'alpinestars', helmet: 'alpinestars', boots: 'alpinestars', main: '#f06c21', accent: '#f4f2ec', paint: false, classId: 'motogp' },
];

export const MOTO2_RIDERS = [
  { id: 'mario', name: 'Mario Aji', number: 64, suit: 'alpinestars', main: '#b30716', accent: '#d6bd51', paint: false, classId: 'moto2' },
];

export const MOTO3_RIDERS = [
  { id: 'veda', name: 'Veda Ega Pratama', number: 9, suit: 'alpinestars', main: '#b30716', accent: '#22529c', paint: false, classId: 'moto3' },
];

export const ridersForClass = (classId) => ({ motogp: RIDERS, moto2: MOTO2_RIDERS, moto3: MOTO3_RIDERS })[normalizeClass(classId)];
export const findRider = (id, classId = 'motogp') => {
  const riders = ridersForClass(classId);
  return riders.find((r) => r.id === id) ?? riders[0];
};

// Area pada atlas asli yang memuat identitas rider: [u0, v0, u1, v1] (v ke bawah, flipY = false).
const DECAL_RECT = {
  livery: [0.4885, 0.5445, 0.5455, 0.5735],
  suit: [0.478, 0.5385, 0.549, 0.5475],
};

/** Cat rider: satu set uniform dipakai bersama oleh motor, suit, helm, dan boots. */
export class RiderPaint {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 128;
    this.decal = new THREE.CanvasTexture(this.canvas);
    this.decal.colorSpace = THREE.SRGBColorSpace;
    this.decal.flipY = false;
    this.uniforms = {
      uPaint: { value: 0 },
      uPaintMain: { value: new THREE.Vector3() },
      uPaintAccent: { value: new THREE.Vector3() },
      uPaintDecal: { value: this.decal },
    };
  }

  set(rider) {
    const u = this.uniforms;
    u.uPaint.value = rider.paint ? 1 : 0;
    // Pencocokan warna dilakukan di ruang sRGB, jadi nilai hex dipakai apa adanya.
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    u.uPaintMain.value.fromArray(rgb(rider.main));
    u.uPaintAccent.value.fromArray(rgb(rider.accent));
    const x = this.canvas.getContext('2d');
    x.fillStyle = rider.main;
    x.fillRect(0, 0, 256, 128);
    x.fillStyle = rider.accent;
    x.font = '800 118px "Plus Jakarta Sans Variable", Arial, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(String(rider.number), 128, 70);
    this.decal.needsUpdate = true;
  }

  /** @param {'livery'|'suit'|'helmet'|'boots'} kind */
  attach(material, kind) {
    const rect = DECAL_RECT[kind];
    const decal = !rect ? '' : `
      vec2 duv = (vMapUv - vec2(${rect[0]}, ${rect[1]})) / vec2(${(rect[2] - rect[0]).toFixed(5)}, ${(rect[3] - rect[1]).toFixed(5)});
      if (all(greaterThan(duv, vec2(0.0))) && all(lessThan(duv, vec2(1.0))))
        diffuseColor.rgb = ${kind === 'livery' ? 'texture2D(uPaintDecal, duv).rgb' : 'pow(uPaintMain, vec3(2.2))'};`;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uPaint;
          uniform vec3 uPaintMain;
          uniform vec3 uPaintAccent;
          uniform sampler2D uPaintDecal;`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          if (uPaint > 0.5) {
            vec3 c = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
            float hi = max(c.r, max(c.g, c.b));
            float lo = min(c.r, min(c.g, c.b));
            float chroma = hi - lo;
            // Hanya rona merah..emas (kanal merah dominan) yang diganti; logo lain tetap.
            float warm = step(hi, c.r + 0.0001) * smoothstep(0.14, 0.24, chroma);
            float hue = (c.g - c.b) / max(chroma, 0.0001) * 60.0;
            float red = warm * smoothstep(-24.0, -16.0, hue) * (1.0 - smoothstep(16.0, 22.0, hue));
            float gold = warm * smoothstep(16.0, 22.0, hue) * (1.0 - smoothstep(43.0, 48.0, hue));
            vec3 tinted = c;
            tinted = mix(tinted, uPaintMain * clamp(hi / 0.66, 0.0, 1.25), red);
            tinted = mix(tinted, uPaintAccent * clamp(hi / 0.72, 0.0, 1.08), gold);
            diffuseColor.rgb = pow(clamp(tinted, 0.0, 1.0), vec3(2.2));${decal}
          }`);
    };
    material.customProgramCacheKey = () => `rider-paint-${kind}`;
    material.needsUpdate = true;
  }

  dispose() {
    this.decal.dispose();
  }
}
