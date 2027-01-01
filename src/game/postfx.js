import * as THREE from 'three';

function makeTarget(width, height, samples) {
  const depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
  return new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples, depthTexture });
}

/**
 * Satu pass akhir: motion blur ringan berbasis reproyeksi kedalaman, tone mapping, vignette.
 * Piksel motor ditandai alpha 0 sehingga tidak ikut kabur dan tidak bocor ke aspal.
 */
export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.scale = 1;
    this.rt = makeTarget(4, 4, 4);
    this.prev = new THREE.Matrix4();
    this.cur = new THREE.Matrix4();
    this.inv = new THREE.Matrix4();
    this.valid = false;
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: this.rt.depthTexture },
        reproject: { value: new THREE.Matrix4() },
        amount: { value: 0 },
        lens: { value: new THREE.Vector4(0, 0, 0, 0) },
        panSpan: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tColor; uniform sampler2D tDepth;
        uniform mat4 reproject; uniform float amount;
        uniform vec4 lens;
        uniform float panSpan;
        void main(){
          vec4 base = texture2D(tColor, vUv);
          vec3 c = base.rgb;
          if (panSpan > .0001) {
            // Rana panning: hanya latar bergerak menyamping. Alpha 0 menandai
            // motor/rider; abaikan sampel yang melewati siluet agar motor tidak
            // berbayang ataupun warnanya bocor ke latar.
            float subjectMask = clamp(base.a, 0., 1.);
            if (subjectMask > .01) {
              vec3 sum = base.rgb * subjectMask;
              float weight = subjectMask;
              for (int i = 0; i < 20; i++) {
                float t = (float(i) + .5) / 20. - .5;
                vec2 uv = clamp(vUv + vec2(t * panSpan, 0.), vec2(0.), vec2(1.));
                vec4 sampleColor = texture2D(tColor, uv);
                float k = clamp(sampleColor.a, 0., 1.);
                sum += sampleColor.rgb * k;
                weight += k;
              }
              c = mix(base.rgb, sum / max(weight, .001), smoothstep(.08, .93, subjectMask));
            }
          } else if (lens.x > 0.) {
            float blur = smoothstep(lens.x, lens.y, texture2D(tDepth, vUv).x);
            if (blur > .005) {
              vec2 dir = vec2(1.,0.);
              for (int i = 0; i < 12; i++) {
                dir = mat2(-.73737, .67549, -.67549, -.73737) * dir;
                vec2 offset = lens.zw * dir * sqrt((float(i) + .5) / 12.) * blur;
                c += texture2D(tColor, vUv + offset).rgb;
              }
              c /= 13.;
            }
          } else if (amount > 0.001 && base.a > 0.5) {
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
          // Warna filmis setelah ACES, sebelum konversi sRGB: aspal sedikit lebih
          // dalam, tetapi motor/rider punya pemisahan highlight-bayangan lebih kuat.
          // Alpha pada render target = 0 untuk motor/rider; interpolasi di tepi
          // siluet supaya grade tidak membuat garis/halo saat blur dan foto panning.
          vec3 film = clamp(gl_FragColor.rgb, 0., 1.);
          float subject = 1. - smoothstep(.08, .92, base.a);
          float lightness = dot(film, vec3(.2126, .7152, .0722));
          float shadowDetail = smoothstep(.015, .1, lightness);
          film += (film - .5) * (4. * film * (1. - film)) * (.12 + .08 * subject) * shadowDetail;
          float neutral = dot(film, vec3(.2126, .7152, .0722));
          // Merah suit/fairing tetap dalam gamut: saturasi berlebihan memotong
          // kanal hijau/biru sampai nol dan menghilangkan detail teksturnya.
          film = mix(vec3(neutral), film, 1.05 - .15 * subject);
          float shade = 1. - smoothstep(.08, .6, neutral);
          float gleam = smoothstep(.55, .95, neutral);
          film *= vec3(1. - .015 * shade + .018 * gleam,
                       1. - .005 * shade + .004 * gleam,
                       1. + .012 * shade - .012 * gleam);
          gl_FragColor.rgb = clamp(film, 0., 1.);
          #include <colorspace_fragment>
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(w, h, scale = this.scale) {
    this.w = w;
    this.h = h;
    this.scale = scale;
    this.rt.setSize(Math.max(2, Math.round(w * scale)), Math.max(2, Math.round(h * scale)));
  }

  setScale(s) {
    this.setSize(this.w, this.h, s);
  }

  setSamples(samples) {
    if (this.rt.samples === samples) return;
    // RenderTarget multisample menyimpan attachment dan depth texture bersama.
    // Mutasi samples + dispose pada target yang sama dapat meninggalkan FBO
    // incomplete setelah berpindah mode foto/menu: buat pasangan texture baru.
    const old = this.rt;
    this.rt = makeTarget(old.width, old.height, samples);
    this.material.uniforms.tColor.value = this.rt.texture;
    this.material.uniforms.tDepth.value = this.rt.depthTexture;
    old.dispose(); // Three juga melepas depth texture milik target.
    // CubeCamera/PMREM dan target MSAA berganti-ganti di menu/foto; pastikan
    // cache binding framebuffer dan color mask Three.js mulai dari keadaan bersih.
    this.renderer.resetState();
    this.valid = false;
  }

  /** Render ulang scene 3D pada resolusi foto, termasuk efek panning yang dipilih. */
  async capture(scene, camera, panning = 0, focus = camera.focus) {
    const r = this.renderer;
    if (r.getContext().isContextLost()) throw new Error('WebGL tidak aktif');
    const { x: w, y: h } = r.getSize(new THREE.Vector2());
    const ratio = r.getPixelRatio();
    const longEdge = Math.max(w, h);
    const factor = Math.min(Math.max(ratio, 1920 / longEdge), 2560 / longEdge, Math.sqrt(2400000 / (w * h)));
    const width = Math.round(w * factor);
    const height = Math.round(h * factor);
    const resized = width !== this.rt.width || height !== this.rt.height;
    const reflection = this.reflection?.visible ? this.reflection.getRenderTarget() : null;
    const reflectionSize = reflection ? [reflection.width, reflection.height] : null;
    const reflectiveWidth = Math.min(1152, Math.round(width * 0.6));
    const reflectiveHeight = Math.min(648, Math.round(height * 0.6));
    const reflectionResized = reflection && (reflection.width !== reflectiveWidth || reflection.height !== reflectiveHeight);
    try {
      if (reflection) this.reflection.forceUpdate = true;
      if (reflectionResized) reflection.setSize(reflectiveWidth, reflectiveHeight);
      if (resized) {
        r.setDrawingBufferSize(width, height, 1);
        this.rt.setSize(width, height);
      }
      this.render(scene, camera, 0, 0, focus, panning);
      // Tunggu salinan PNG selesai sebelum mengubah ukuran drawing buffer.
      // Dengan begitu foto yang disimpan tidak tertukar frame pratinjau.
      return await new Promise((resolve, reject) => {
        r.domElement.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Gagal membuat PNG')), 'image/png');
      });
    } finally {
      if (reflectionResized) {
        reflection.setSize(...reflectionSize);
        this.reflection.forceUpdate = true;
      }
      if (resized) {
        r.setDrawingBufferSize(w, h, ratio);
        this.setSize(this.w, this.h);
        this.render(scene, camera, 0, 0, focus, panning);
      }
      this.valid = false;
    }
  }

  render(scene, camera, dt, blur, focus = 0, panning = 0) {
    const r = this.renderer;
    camera.updateMatrixWorld();
    this.cur.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const u = this.material.uniforms;
    u.panSpan.value = THREE.MathUtils.clamp(panning, 0, 1) * 0.035;
    if (focus > 0) {
      // Hanya latar foto yang dilembutkan. Seluruh motor berada di depan batas fokus.
      const depth = (d) => (1 - camera.near / d) / (1 - camera.near / camera.far);
      u.lens.value.set(depth(focus + 1.4), depth(focus + 12), 0.0045 / camera.aspect, 0.0045);
    } else u.lens.value.x = 0;
    if (this.valid && blur > 0) {
      u.reproject.value.multiplyMatrices(this.prev, this.inv.copy(this.cur).invert());
      // panjang blur mengikuti waktu rana tetap, bukan frame rate
      u.amount.value = (blur * 0.0105) / Math.max(dt, 0.004);
    } else u.amount.value = 0;
    this.prev.copy(this.cur);
    this.valid = true;
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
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
