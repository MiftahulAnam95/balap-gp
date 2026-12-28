import * as THREE from 'three';

/**
 * Material transparan di dalam root motor/rider harus tetap memantulkan warna
 * seperti biasa, tetapi alpha-nya tidak boleh mengubah mask motion blur.
 * Alpha nol pada material opaque sudah cukup; material kaca/panel yang
 * transparan perlu blending RGB normal dengan faktor alpha nol.
 */
function motionMaskMaterials(scene) {
  const materials = new Set();
  const visit = (object, inMaskRoot = false) => {
    const masked = inMaskRoot || object.userData?.motionMaskRoot === true;
    if (masked && object.isMesh) {
      for (const material of [].concat(object.material || [])) {
        if (material?.transparent) materials.add(material);
      }
    }
    for (const child of object.children) visit(child, masked);
  };
  visit(scene);
  return [...materials];
}

function renderWithMotionMask(renderer, scene, camera) {
  const saved = [];
  for (const material of motionMaskMaterials(scene)) {
    const premultiplied = material.premultipliedAlpha;
    let src;
    let dst;
    let equation = THREE.AddEquation;
    if (material.blending === THREE.CustomBlending) {
      src = material.blendSrc;
      dst = material.blendDst;
      equation = material.blendEquation;
    } else if (material.blending === THREE.AdditiveBlending) {
      src = premultiplied ? THREE.OneFactor : THREE.SrcAlphaFactor;
      dst = THREE.OneFactor;
    } else if (material.blending === THREE.NormalBlending) {
      src = premultiplied ? THREE.OneFactor : THREE.SrcAlphaFactor;
      dst = THREE.OneMinusSrcAlphaFactor;
    } else continue;
    saved.push({
      material,
      blending: material.blending,
      blendEquation: material.blendEquation,
      blendSrc: material.blendSrc,
      blendDst: material.blendDst,
      blendEquationAlpha: material.blendEquationAlpha,
      blendSrcAlpha: material.blendSrcAlpha,
      blendDstAlpha: material.blendDstAlpha,
    });
    material.blending = THREE.CustomBlending;
    material.blendEquation = equation;
    material.blendSrc = src;
    material.blendDst = dst;
    material.blendEquationAlpha = THREE.AddEquation;
    material.blendSrcAlpha = THREE.ZeroFactor;
    material.blendDstAlpha = THREE.ZeroFactor;
  }
  try {
    renderer.render(scene, camera);
  } finally {
    for (const state of saved) {
      const material = state.material;
      material.blending = state.blending;
      material.blendEquation = state.blendEquation;
      material.blendSrc = state.blendSrc;
      material.blendDst = state.blendDst;
      material.blendEquationAlpha = state.blendEquationAlpha;
      material.blendSrcAlpha = state.blendSrcAlpha;
      material.blendDstAlpha = state.blendDstAlpha;
    }
  }
}

/**
 * Satu pass akhir: motion blur ringan berbasis reproyeksi kedalaman, tone mapping, vignette.
 * Piksel motor ditandai alpha 0 sehingga tidak ikut kabur dan tidak bocor ke aspal.
 */
export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.scale = 1;
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: depth });
    this.prev = new THREE.Matrix4();
    this.cur = new THREE.Matrix4();
    this.inv = new THREE.Matrix4();
    this.valid = false;
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: depth },
        reproject: { value: new THREE.Matrix4() },
        amount: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tColor; uniform sampler2D tDepth;
        uniform mat4 reproject; uniform float amount;
        void main(){
          vec4 base = texture2D(tColor, vUv);
          vec3 c = base.rgb;
          if (amount > 0.001 && base.a > 0.5) {
            float z = texture2D(tDepth, vUv).x;
            vec4 clip = vec4(vUv * 2. - 1., z * 2. - 1., 1.);
            vec4 p = reproject * clip;
            vec2 vel = (vUv - (p.xy / max(p.w, 1e-5) * .5 + .5)) * amount;
            float l = length(vel);
            if (l > .035) vel *= .035 / l;
            float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
            float w = 1.;
            for (int i = 0; i < 8; i++) {
              vec4 q = texture2D(tColor, vUv + vel * ((float(i) + .5 + j) / 8. - .5));
              float k = step(.5, q.a);
              c += q.rgb * k; w += k;
            }
            c /= w;
          }
          vec2 v = vUv - .5;
          c *= 1. - dot(v, v) * .34;
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(w, h) {
    this.w = w;
    this.h = h;
    this.rt.setSize(Math.max(2, Math.round(w * this.scale)), Math.max(2, Math.round(h * this.scale)));
  }

  setScale(s) {
    this.scale = s;
    this.setSize(this.w, this.h);
  }

  render(scene, camera, dt, blur, motionBlur = true) {
    const r = this.renderer;
    camera.updateMatrixWorld();
    this.cur.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const u = this.material.uniforms;
    if (motionBlur && this.valid && blur > 0) {
      u.reproject.value.multiplyMatrices(this.prev, this.inv.copy(this.cur).invert());
      // panjang blur mengikuti waktu rana tetap, bukan frame rate
      u.amount.value = (blur * 0.0105) / Math.max(dt, 0.004);
    } else u.amount.value = 0;
    this.prev.copy(this.cur);
    this.valid = true;
    r.setRenderTarget(this.rt);
    renderWithMotionMask(r, scene, camera);
    r.setRenderTarget(null);
    r.render(this.scene, this.cam);
  }

  dispose() {
    this.rt.depthTexture.dispose();
    this.rt.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
