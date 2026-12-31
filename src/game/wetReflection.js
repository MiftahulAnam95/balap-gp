import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Kamera dicerminkan oleh Reflector Three.js: yang terlihat di genangan ialah
// langit, pitwall, motor, rider, dan tribun dari sudut kamera cermin, bukan
// tekstur langit statis atau sekadar aspal berkilau. Hanya pita aspal diberi air.
export const WET_REFLECTION_SHADER = {
  name: 'WetRoadReflection',
  uniforms: Reflector.ReflectorShader.uniforms,
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vReflection;
    varying vec3 vWorld;
    void main() {
      vReflection = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec4 vReflection;
    varying vec3 vWorld;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x),
                 mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
    }
    void main() {
      // Genangan bertepi tidak teratur; aspal di antaranya masih lembap dan
      // memantulkan sedikit cahaya. Koordinat dunia mencegah pola bergeser
      // saat kamera atau motor bergerak. Riak mengganggu proyeksi air sedikit.
      vec2 p = vWorld.xz;
      float broad = noise(p * .055);
      float detail = noise(p * .31 + vec2(4.8, 9.2));
      float puddle = smoothstep(.42, .66, broad * .73 + detail * .27);
      float ripple = noise(p * 1.7) - .5;
      vec4 uv = vReflection;
      uv.xy += vec2(ripple, noise(p * 1.7 + 13.6) - .5) * .0018 * uv.w;
      vec3 reflected = texture2DProj(tDiffuse, uv).rgb;
      vec3 toEye = normalize(cameraPosition - vWorld);
      float grazing = 1. - abs(toEye.y);
      float wetness = .14 + puddle * .47;
      float alpha = wetness * (.72 + .28 * grazing);
      alpha *= 1. - .78 * smoothstep(100., 260., distance(cameraPosition, vWorld));
      gl_FragColor = vec4(reflected, alpha);
    }
  `,
};

export const REFLECTION_LAYER = 1;

/** Render target resolusi rendah: hanya digambar saat Wet Race. */
export function createWetReflection(geometry) {
  // Reflector mengasumsikan normal lokal +Z. Pita dari environment ada di XZ;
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
  let frame = 0;
  let lastCamera = null;
  reflector.onBeforeRender = (renderer, scene, camera) => {
    frame++;
    if (!reflector.forceUpdate && camera === lastCamera && frame % 3 !== 1) return;
    lastCamera = camera;
    renderMirror.call(reflector, renderer, scene, camera);
  };
  return reflector;
}
