// Partikel debu di belakang roda belakang: titik-titik lembut dengan ukuran &
// alpha per-partikel (shader kustom), lahir di bidang kontak ban, terdorong ke
// belakang relatif motor, membesar, lalu memudar. Pool tetap (ring buffer).
import * as THREE from 'three';

const PARTICLE_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  gl_PointSize = clamp( aSize * 620.0 / max( 0.1, -mv.z ), 0.0, 300.0 );
  gl_Position = projectionMatrix * mv;
}`;

const PARTICLE_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length( gl_PointCoord - vec2( 0.5 ) );
  float a = smoothstep( 0.5, 0.06, d ) * vAlpha;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( vec3( 0.80, 0.76, 0.68 ), a );
}`;

export class DustParticles {
  readonly points: THREE.Points;
  private readonly capacity: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size0: Float32Array;
  private readonly size1: Float32Array;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private cursor = 0;
  private accumulator = 0;

  constructor(capacity = 460) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.age = new Float32Array(capacity).fill(Infinity);
    this.life = new Float32Array(capacity).fill(1);
    this.size0 = new Float32Array(capacity);
    this.size1 = new Float32Array(capacity);
    for (let i = 0; i < capacity; i++) this.pos[i * 3 + 1] = -100;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(capacity), 1);
    this.alphaAttr = new THREE.BufferAttribute(new Float32Array(capacity), 1);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);

    const mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  private spawn(emitPos: THREE.Vector3, bikeVel: THREE.Vector3, forward: THREE.Vector3): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    const i3 = i * 3;
    const latX = -forward.z;
    const latZ = forward.x;
    const along = (Math.random() - 0.5) * 0.3;
    const side = (Math.random() - 0.5) * 0.34;
    this.pos[i3] = emitPos.x + forward.x * along + latX * side;
    this.pos[i3 + 1] = 0.05 + Math.random() * 0.06;
    this.pos[i3 + 2] = emitPos.z + forward.z * along + latZ * side;
    const kick = 0.5 + Math.random() * 1.6;
    this.vel[i3] = bikeVel.x * 0.12 - forward.x * kick + latX * (Math.random() - 0.5) * 1.1;
    this.vel[i3 + 1] = 0.3 + Math.random() * 0.75;
    this.vel[i3 + 2] = bikeVel.z * 0.12 - forward.z * kick + latZ * (Math.random() - 0.5) * 1.1;
    this.age[i] = 0;
    this.life[i] = 0.7 + Math.random() * 0.85;
    this.size0[i] = 0.32 + Math.random() * 0.3;
    this.size1[i] = this.size0[i] * (2.4 + Math.random() * 1.7);
  }

  update(
    dt: number,
    emitPos: THREE.Vector3,
    bikeVel: THREE.Vector3,
    forward: THREE.Vector3,
    rate: number,
  ): void {
    if (dt <= 0) return;
    this.accumulator += rate * dt;
    while (this.accumulator >= 1) {
      this.accumulator -= 1;
      this.spawn(emitPos, bikeVel, forward);
    }
    const drag = Math.exp(-1.7 * dt);
    const settle = Math.min(1, 1.5 * dt);
    const sizes = this.sizeAttr.array as Float32Array;
    const alphas = this.alphaAttr.array as Float32Array;
    for (let i = 0; i < this.capacity; i++) {
      if (this.age[i] >= this.life[i]) {
        alphas[i] = 0;
        sizes[i] = 0;
        continue;
      }
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      const i3 = i * 3;
      if (t >= 1) {
        alphas[i] = 0;
        sizes[i] = 0;
        this.pos[i3 + 1] = -100;
        continue;
      }
      this.vel[i3] *= drag;
      this.vel[i3 + 2] *= drag;
      this.vel[i3 + 1] += (0.08 - this.vel[i3 + 1]) * settle;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.pos[i3 + 1] < 0.04) this.pos[i3 + 1] = 0.04;
      alphas[i] = Math.pow(Math.sin(Math.PI * t), 0.9) * 0.32;
      sizes[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * t;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }
}
