import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Kamera dicerminkan oleh Reflector Three.js: yang terlihat di genangan ialah
// langit, pitwall, motor, rider, dan tribun dari sudut kamera cermin, bukan
// tekstur langit statis atau sekadar aspal berkilau. Hanya area genangan yang
// menerima mesh cermin; aspal di antaranya cukup lembap tanpa lapisan refleksi.
export const WET_REFLECTION_SHADER = {
  name: 'WetRoadReflection',
  uniforms: Reflector.ReflectorShader.uniforms,
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vReflection;
    varying vec3 vWorld;
    varying vec2 vPuddleUv;
    void main() {
      vReflection = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vPuddleUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec4 vReflection;
    varying vec3 vWorld;
    varying vec2 vPuddleUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x),
                 mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
    }
    void main() {
      // UV radial melembutkan tepi tiap genangan; noise dunia memecah simetri
      // tanpa memindahkan air ketika kamera bergerak. Aspal di luar mesh ini
      // tidak mengambil warna dari kamera cermin.
      vec2 p = vWorld.xz;
      float radial = length(vPuddleUv * 2. - 1.);
      float edge = radial + (noise(p * .42) - .5) * .11;
      float puddle = 1. - smoothstep(.32, .96, edge);
      if (puddle < .004) discard;
      vec4 uv = vReflection;
      uv.xy += vec2(noise(p * 1.7) - .5, noise(p * 1.7 + 13.6) - .5) * .00085 * uv.w;
      // Langit mendung dapat melampaui putih pada target HDR. Air tipis di
      // aspal menyerap cahaya: pertahankan bentuk pantulan tanpa cakram kapur.
      vec3 reflected = texture2DProj(tDiffuse, uv).rgb * vec3(.53, .61, .68);
      float grazing = 1. - abs(normalize(cameraPosition - vWorld).y);
      float alpha = puddle * (.15 + .17 * grazing);
      alpha *= 1. - .62 * smoothstep(95., 240., distance(cameraPosition, vWorld));
      gl_FragColor = vec4(reflected, alpha);
    }
  `,
};

export const REFLECTION_LAYER = 1;

/** Render target resolusi rendah: hanya digambar saat Wet Race. */
export function createWetReflection(geometry) {
  // Reflector mengasumsikan normal lokal +Z. Geometri genangan ada di XZ;
  // putar balik geometrinya dan letakkan plane cerminnya di y=0,008 m.
  geometry.rotateX(Math.PI / 2);
  const mobile = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
  const reflector = new Reflector(geometry, {
    shader: WET_REFLECTION_SHADER,
    textureWidth: mobile ? 384 : 576,
    textureHeight: mobile ? 216 : 324,
    multisample: 0,
    clipBias: 0.002,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = 0.008;
  reflector.material.transparent = true;
  reflector.material.depthWrite = false;
  reflector.material.side = THREE.FrontSide;
  reflector.visible = false;
  reflector.name = 'WetRoadReflection';
  reflector.userData.noSight = true;
  // Cermin hanya menggambar motor, bangunan, pitwall, dan langit. Rumput,
  // aspal, pepohonan instanced, dan gravel tak perlu dirender kedua kali.
  const getCamera = reflector.getReflectionCamera;
  reflector.getReflectionCamera = (camera) => {
    const mirrored = getCamera.call(reflector, camera);
    mirrored.layers.set(REFLECTION_LAYER);
    return mirrored;
  };
  // Bayangan air ditahan paling lama dua frame. Pantulan tetap memakai hasil
  // render kamera cermin sungguhan, bukan viewport penuh dua kali tiap frame.
  // Ganti kamera (foto/replay) atau unduh PNG selalu meminta frame segar.
  const renderMirror = reflector.onBeforeRender;
  reflector.updateInterval = 3;
  let frame = 0;
  let lastCamera = null;
  reflector.onBeforeRender = (renderer, scene, camera) => {
    frame++;
    if (!reflector.forceUpdate && camera === lastCamera && frame % reflector.updateInterval !== 1) return;
    lastCamera = camera;
    renderMirror.call(reflector, renderer, scene, camera);
  };
  return reflector;
}
