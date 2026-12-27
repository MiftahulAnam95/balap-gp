// Game utama: scene, pencahayaan, kamera, input, loop render, dan integrasi fisika + timing + audio.
import * as THREE from 'three';
import { Track, wrapAngle } from './track';
import { BikePhysics, BikeInput, REDLINE } from './physics';
import { RaceTiming, formatTime } from './timing';
import { BikeModel } from './bikeModel';
import { makeRandomNoiseTexture } from './noiseMaps';
import { buildScenery } from './scenery';
import { GameAudio } from './audio';

export type GameState = 'menu' | 'running' | 'paused';

export interface HudData {
  speed: number; // km/h
  rpm: number;
  gear: number;
  lap: number;
  lapTime: number;
  lastLap: number | null;
  bestLap: number | null;
  totalTime: number;
  lean: number; // derajat
  throttle: number;
  brake: number;
  started: boolean;
  x: number;
  z: number;
  yaw: number;
  fps: number;
  distToLine: number; // jarak ke garis start (sebelum timer dimulai)
}

export interface HudHandle {
  update(d: HudData): void;
  message(text: string, kind: 'info' | 'best' | 'warn'): void;
}

export interface GameCallbacks {
  onState?: (s: GameState) => void;
  onCamera?: (firstPerson: boolean) => void;
  onMute?: (m: boolean) => void;
  onAutoGear?: (a: boolean) => void;
}

const RECORD_KEY = 'motogp-time-attack-record';
const LEFT_KEYS = ['KeyA', 'ArrowLeft'];
const RIGHT_KEYS = ['KeyD', 'ArrowRight'];
const THROTTLE_KEYS = ['KeyW', 'ArrowUp'];
const BRAKE_KEYS = ['KeyS', 'ArrowDown'];
const CAMERA_KEYS = new Set(['KeyI', 'KeyJ', 'KeyL']);
const GAME_KEYS = new Set([
  ...LEFT_KEYS,
  ...RIGHT_KEYS,
  ...THROTTLE_KEYS,
  ...BRAKE_KEYS,
  ...CAMERA_KEYS,
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'KeyE',
  'KeyQ',
  'KeyC',
  'KeyR',
  'KeyM',
  'KeyF',
  'KeyG',
]);

const SUN_DIR = new THREE.Vector3(0.42, 0.72, -0.38).normalize();
const UP = new THREE.Vector3(0, 1, 0);
const _t = new THREE.Vector3();
const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uTop, pow(h, 0.5));
  float s = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(s, 900.0) * 6.0 + pow(s, 24.0) * 0.35 + pow(s, 4.0) * 0.08);
  if (d.y > 0.01) {
    vec2 uv = d.xz / (d.y + 0.12) * 1.3;
    float c = fbm(uv + vec2(3.1, 1.7));
    float cov = smoothstep(0.5, 0.78, c) * smoothstep(0.01, 0.2, d.y);
    vec3 cloudCol = mix(vec3(0.72, 0.78, 0.86), vec3(1.3), smoothstep(0.55, 0.9, c));
    col = mix(col, cloudCol, cov * 0.85);
  }
  col = mix(col, uHorizon * 0.9, smoothstep(0.0, -0.08, d.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const POST_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform sampler2D uNoiseTex;
uniform mat4 uInvProj;
uniform mat4 uProj;
uniform vec2 uTexelSize;
uniform float uAoRadius;
uniform float uAoStrength;
uniform float strength;
uniform vec2 center;
varying vec2 vUv;

vec3 viewPosFromUv(vec2 uv) {
  float depth = texture2D(tDepth, uv).x;
  vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 view = uInvProj * clip;
  return view.xyz / view.w;
}

float computeAO(vec2 uv) {
  float depth = texture2D(tDepth, uv).x;
  if (depth > 0.999) return 1.0;
  vec3 centerView = viewPosFromUv(uv);
  vec3 right = viewPosFromUv(uv + vec2(uTexelSize.x, 0.0)) - centerView;
  vec3 up = viewPosFromUv(uv + vec2(0.0, uTexelSize.y)) - centerView;
  vec3 normal = normalize(cross(right, up));
  if (dot(normal, -centerView) < 0.0) normal = -normal;
  float edge = clamp(1.0 - (abs(right.z) + abs(up.z)) * 6.0, 0.25, 1.0);
  vec3 randVec = texture2D(uNoiseTex, uv * 24.0).rgb * 2.0 - 1.0;
  vec3 tangent = normalize(randVec - normal * dot(randVec, normal) + vec3(0.0001));
  vec3 bitangent = cross(normal, tangent);
  float phase = atan(randVec.y, randVec.x);
  float ao = 0.0;
  float kn = 16.0;
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    float cosT = 1.0 - (fi + 0.5) / kn;
    float sinT = sqrt(max(0.0, 1.0 - cosT * cosT));
    float phi = fi * 2.399963 + phase;
    vec3 dir = tangent * (cos(phi) * sinT) + bitangent * (sin(phi) * sinT) + normal * cosT;
    float scale = 0.35 + 0.65 * (fi / kn);
    vec3 sampleView = centerView + dir * (uAoRadius * scale);
    vec4 proj = uProj * vec4(sampleView, 1.0);
    vec2 suv = proj.xy / proj.w * 0.5 + 0.5;
    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
    vec3 sceneView = viewPosFromUv(suv);
    float rangeCheck = smoothstep(0.0, 1.0, uAoRadius / max(0.001, abs(centerView.z - sceneView.z)));
    float occluded = sceneView.z >= sampleView.z + 0.03 ? 1.0 : 0.0;
    ao += occluded * rangeCheck;
  }
  return 1.0 - uAoStrength * clamp(ao / kn, 0.0, 1.0) * edge;
}

void main() {
  vec2 d = vUv - center;
  float dist = length(d * vec2(1.0, 0.8));
  float amt = strength * smoothstep(0.14, 0.72, dist);
  vec3 col = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 8; i++) {
    float t = float(i) / 7.0;
    float w = 1.0 - 0.5 * t;
    col += texture2D(tDiffuse, vUv - d * amt * t).rgb * w;
    wsum += w;
  }
  gl_FragColor = vec4((col / wsum) * computeAO(vUv), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Game {
  readonly track: Track;
  readonly phys = new BikePhysics();
  readonly timing = new RaceTiming();
  readonly audio = new GameAudio();
  state: GameState = 'menu';
  firstPerson = false;

  private readonly container: HTMLElement;
  private readonly hud: HudHandle;
  private readonly cb: GameCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6000);
  private readonly sun: THREE.DirectionalLight;
  private readonly sky: THREE.Mesh;
  private readonly bike = new BikeModel();
  private readonly rt: THREE.WebGLRenderTarget;
  private readonly postScene = new THREE.Scene();
  private readonly postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly postMat: THREE.ShaderMaterial;
  private readonly codes = new Set<string>();
  private raf = 0;
  private last = 0;
  private resetHold = 0;
  private camYaw = 0;
  private camDist = 5;
  private camYawOffset = 0; // offset orbit kamera dari tombol J/L; kembali ke 0 saat dilepas
  private camFov = 60;
  private menuAngle = 2.4;
  private shake = 0;
  private fps = 60;
  private wrongWay = 0;
  private limHint = 0;
  private limRecent = 0;
  private readonly input: BikeInput = { throttle: 0, brake: 0, rearBrake: 0, steer: 0 };

  constructor(container: HTMLElement, track: Track, hud: HudHandle, cb: GameCallbacks = {}) {
    this.container = container;
    this.track = track;
    this.hud = hud;
    this.cb = cb;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    container.appendChild(renderer.domElement);

    // ---------- langit & lingkungan ----------
    const horizon = new THREE.Color(0xbcd4ea);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color(0x2a6fd6) },
        uHorizon: { value: horizon },
        uSunDir: { value: SUN_DIR },
        uSunColor: { value: new THREE.Color(1.0, 0.93, 0.8) },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), skyMat);
    this.sky.renderOrder = -1000;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(horizon, 350, 3300);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(this.sky.geometry, skyMat));
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(950, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x3d5a34 }),
    );
    disc.position.y = -3;
    envScene.add(disc);
    this.scene.environment = pmrem.fromScene(envScene, 0, 0.1, 2500).texture;
    this.scene.environmentIntensity = 0.6;
    pmrem.dispose();

    // ---------- pencahayaan ----------
    const hemi = new THREE.HemisphereLight(0xcfe2ff, 0x56663f, 0.8);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0dc, 3.1);
    this.sun = sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -55;
    sc.right = 55;
    sc.top = 55;
    sc.bottom = -55;
    sc.near = 10;
    sc.far = 330;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.05;
    this.scene.add(sun, sun.target);

    // ---------- sirkuit & motor ----------
    buildScenery(this.scene, this.track);
    this.scene.add(this.bike.root);
    this.phys.placeOnTrack(this.track, this.track.gridS, 0);
    this.camYaw = this.phys.yaw;

    // ---------- post-processing: motion blur ringan ----------
    const floatOK =
      renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    this.rt = new THREE.WebGLRenderTarget(4, 4, {
      samples: 4,
      type: floatOK ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      depthTexture: new THREE.DepthTexture(4, 4),
    });
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.rt.texture },
        tDepth: { value: this.rt.depthTexture },
        uNoiseTex: { value: makeRandomNoiseTexture(256, 999) },
        uInvProj: { value: new THREE.Matrix4() },
        uProj: { value: new THREE.Matrix4() },
        uTexelSize: { value: new THREE.Vector2(1 / 1024, 1 / 1024) },
        uAoRadius: { value: 0.4 },
        uAoStrength: { value: 0.55 },
        strength: { value: 0 },
        center: { value: new THREE.Vector2(0.5, 0.56) },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: POST_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat);
    quad.frustumCulled = false;
    this.postScene.add(quad);

    // ---------- event ----------
    this.timing.events = {
      onStart: () => this.hud.message('TIMER DIMULAI', 'info'),
      onLap: (t, lap, best) => {
        const rec = this.getRecord();
        const isRecord = rec === null || t < rec;
        if (isRecord) this.saveRecord(t);
        this.hud.message(
          best ? `BEST LAP  ${formatTime(t)}${isRecord ? '  •  REKOR BARU' : ''}` : `LAP ${lap}  ${formatTime(t)}`,
          best ? 'best' : 'info',
        );
        this.audio.chime(best);
      },
      onInvalid: () => this.hud.message('CHECKPOINT TERLEWAT — LAP TIDAK DIHITUNG', 'warn'),
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    document.addEventListener('visibilitychange', this.onVisibility);
    (window as unknown as { __game?: Game }).__game = this; // untuk debugging
    this.onResize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ================= API publik =================
  getRecord(): number | null {
    try {
      const v = parseFloat(localStorage.getItem(RECORD_KEY) || '');
      return isFinite(v) && v > 0 ? v : null;
    } catch {
      return null;
    }
  }

  private saveRecord(t: number) {
    try {
      localStorage.setItem(RECORD_KEY, String(t));
    } catch {
      /* abaikan */
    }
  }

  clearRecord() {
    try {
      localStorage.removeItem(RECORD_KEY);
    } catch {
      /* abaikan */
    }
  }

  start() {
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.audio.init();
    this.audio.setPaused(false);
    this.setState('running');
  }

  togglePause() {
    if (this.state === 'running') {
      this.setState('paused');
      this.audio.setPaused(true);
    } else if (this.state === 'paused') {
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.setState('running');
      this.audio.setPaused(false);
    }
  }

  /** Reset posisi motor ke tengah lintasan (timer tetap berjalan). */
  resetBike() {
    const s = this.phys.s;
    this.phys.placeOnTrack(this.track, s, 0);
    this.camYaw = this.phys.yaw;
    this.hud.message('POSISI MOTOR DIRESET', 'info');
    if (this.state === 'paused') this.togglePause();
  }

  /** Mulai ulang sesi Time Attack dari awal. */
  resetSession() {
    this.phys.placeOnTrack(this.track, this.track.gridS, 0);
    this.timing.reset();
    this.camYaw = this.phys.yaw;
    this.camYawOffset = 0;
    this.shake = 0;
    this.hud.message('SESI TIME ATTACK DIMULAI ULANG', 'info');
    if (this.state === 'paused') this.togglePause();
  }

  toggleCamera() {
    this.firstPerson = !this.firstPerson;
    this.bike.setRiderVisible(!this.firstPerson);
    this.cb.onCamera?.(this.firstPerson);
  }

  toggleMute() {
    this.audio.setMuted(!this.audio.muted);
    this.cb.onMute?.(this.audio.muted);
  }

  setAutoGear(v: boolean) {
    this.phys.autoGear = v;
    this.cb.onAutoGear?.(v);
  }

  toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else {
      const el = this.container.parentElement || this.container; // akar game agar HUD tetap tampil
      const req = el.requestFullscreen?.() as unknown as Promise<void> | undefined;
      if (req && typeof req.then === 'function') {
        req
          .then(() => {
            // mengunci tombol agar Ctrl+W tidak menutup tab saat menurunkan gigi
            const kb = (navigator as unknown as { keyboard?: { lock?: (k: string[]) => Promise<void> } }).keyboard;
            void kb?.lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyC', 'Space']).catch(() => {});
          })
          .catch(() => {});
      }
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.rt.depthTexture?.dispose();
    this.rt.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ================= event =================
  private setState(s: GameState) {
    this.state = s;
    this.codes.clear();
    this.cb.onState?.(s);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    // di menu hanya tombol kamera (I/J/K/L) yang diterima; sisanya untuk tombol Mulai
    if (this.state === 'menu' && !CAMERA_KEYS.has(e.code)) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.codes.add(e.code);
    switch (e.code) {
      case 'KeyC':
        this.toggleCamera();
        break;
      case 'KeyR':
        this.resetHold = performance.now();
        break;
      case 'Escape':
        this.togglePause();
        break;
      case 'KeyM':
        this.toggleMute();
        break;
      case 'KeyF':
        this.toggleFullscreen();
        break;
      case 'KeyG':
        this.setAutoGear(!this.phys.autoGear);
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
      case 'KeyE':
        if (this.state === 'running') this.phys.shiftUp();
        break;
      case 'ControlLeft':
      case 'ControlRight':
      case 'KeyQ':
        if (this.state === 'running') this.phys.shiftDown();
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (this.state !== 'menu' && GAME_KEYS.has(e.code)) e.preventDefault();
    this.codes.delete(e.code);
    if (e.code === 'KeyR') {
      if (this.resetHold > 0 && performance.now() - this.resetHold < 600) this.resetBike();
      this.resetHold = 0;
    }
  };

  private onBlur = () => {
    this.codes.clear();
    this.resetHold = 0;
  };

  private onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (this.state !== 'menu') {
      e.preventDefault();
      e.returnValue = '';
    }
  };

  private onVisibility = () => {
    if (document.hidden && this.state === 'running') this.togglePause();
  };

  private onResize = () => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    const pr = this.renderer.getPixelRatio();
    this.rt.setSize(Math.round(w * pr), Math.round(h * pr));
    this.postMat.uniforms.uTexelSize.value.set(1 / Math.max(1, this.rt.width), 1 / Math.max(1, this.rt.height));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  private any(keys: string[]): boolean {
    for (const k of keys) if (this.codes.has(k)) return true;
    return false;
  }

  // ================= loop =================
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (dt <= 0) return;
    this.fps += (1 / dt - this.fps) * 0.05;
    if (this.resetHold > 0 && now - this.resetHold > 1000) {
      this.resetHold = -1;
      this.resetSession();
    }
    if (this.state === 'running') this.step(dt);
    this.updateVisuals(dt, now / 1000);
    this.render();
  };

  private step(dt: number) {
    const inp = this.input;
    inp.throttle = this.any(THROTTLE_KEYS) ? 1 : 0;
    inp.brake = this.any(BRAKE_KEYS) ? 1 : 0;
    inp.rearBrake = this.codes.has('Space') ? 1 : 0;
    inp.steer = (this.any(LEFT_KEYS) ? 1 : 0) - (this.any(RIGHT_KEYS) ? 1 : 0);
    // sub-step agar fisika stabil pada frame rate berapa pun
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    const p = this.phys;
    for (let i = 0; i < steps; i++) {
      const sPrev = p.s;
      p.update(h, inp, this.track);
      this.timing.step(sPrev, p.s, this.track.length, h);
    }
    if (p.gearChanged) {
      this.audio.shift(p.gearChanged > 0);
      p.gearChanged = 0;
    }
    if (p.wallHit > 0) {
      this.audio.bump(p.wallHit);
      this.shake = Math.min(1, p.wallHit / 18);
      p.wallHit = 0;
    }
    // petunjuk saat putaran penuh pada gigi manual
    this.limRecent = p.limiter ? 0.5 : Math.max(0, this.limRecent - dt); // tahan agar tidak berkedip
    if (this.limRecent > 0 && !p.autoGear) this.limHint += dt;
    else this.limHint = this.limHint > 0 ? Math.max(0, this.limHint - dt * 0.5) : Math.min(0, this.limHint + dt);
    if (this.limHint > 1) {
      this.hud.message('PUTARAN MAKSIMUM — NAIK GIGI (SHIFT / E)', 'warn');
      this.limHint = -3;
    }
    // peringatan arah salah
    const ti = p.trackIdx;
    const along = Math.sin(p.yaw) * this.track.tx[ti] + Math.cos(p.yaw) * this.track.tz[ti];
    if (along < -0.3 && p.v > 3) {
      this.wrongWay += dt;
      if (this.wrongWay > 1.2) {
        this.hud.message('ARAH SALAH', 'warn');
        this.wrongWay = 0;
      }
    } else {
      this.wrongWay = 0;
    }
  }

  private setFov(target: number, dt: number) {
    this.camFov += (target - this.camFov) * (1 - Math.exp(-dt * 4));
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Putaran kamera bebas: J/L ditahan untuk mengorbit kiri/kanan, masing-masing
   * maksimal setengah putaran (π) dari posisi default; begitu dilepas, offset
   * meluruh kembali ke 0 (kamera default). I ditahan untuk nengok ke belakang.
   */
  private updateCameraKeys(dt: number) {
    if (this.state === 'menu') return;
    const yawRate = 1.9;
    const left = this.codes.has('KeyJ');
    const right = this.codes.has('KeyL');
    if (right) this.camYawOffset = clamp(this.camYawOffset + yawRate * dt, -Math.PI, Math.PI);
    if (left) this.camYawOffset = clamp(this.camYawOffset - yawRate * dt, -Math.PI, Math.PI);
    if (!left && !right) this.camYawOffset *= Math.exp(-4.5 * dt);
  }

  private get lookingBack() {
    return this.codes.has('KeyI');
  }

  private updateCamera(dt: number, t: number) {
    this.updateCameraKeys(dt);
    const p = this.phys;
    const cam = this.camera;
    const sp = Math.min(1, p.v / 95);
    if (this.state === 'menu') {
      this.menuAngle += dt * 0.2;
      if (this.codes.has('KeyL')) this.menuAngle += 1.9 * dt;
      if (this.codes.has('KeyJ')) this.menuAngle -= 1.9 * dt;
      cam.position.set(p.x + Math.sin(this.menuAngle) * 5.4, 1.55, p.z + Math.cos(this.menuAngle) * 5.4);
      cam.up.set(0, 1, 0);
      cam.lookAt(p.x, 0.8, p.z);
      cam.near = 0.2;
      this.setFov(46, dt);
      return;
    }
    const rough = p.surface === 1 ? 0.006 : p.surface >= 2 ? 0.022 : 0;
    const jit = (Math.sin(t * 61) + Math.sin(t * 97)) * 0.5;
    this.shake *= Math.exp(-dt * 6);
    const shakeAmp = (sp * sp * 0.005 + rough * Math.min(1, p.v / 20)) * jit + this.shake * 0.07 * Math.sin(t * 70);

    if (this.firstPerson) {
      const h = 1.23;
      const zc = 0.3;
      const sl = Math.sin(p.leanVis);
      const lx = -h * sl;
      const ly = h * Math.cos(p.leanVis);
      const cy = Math.cos(p.yaw);
      const sy = Math.sin(p.yaw);
      cam.position.set(p.x + lx * cy + zc * sy, ly + p.heave + shakeAmp, p.z - lx * sy + zc * cy);
      // J/L melirik kanan/kiri, I ditahan untuk nengok ke belakang dari kokpit
      cam.rotation.set(
        -0.07,
        p.yaw + Math.PI - p.leanVis * 0.3 - this.camYawOffset + (this.lookingBack ? Math.PI : 0),
        -p.leanVis * 0.85,
        'YZX',
      );
      cam.near = 0.08;
      this.setFov(74 + sp * 12, dt);
      return;
    }

    // third-person: mengikuti arah motor dengan sedikit jeda, bergeser ke luar tikungan;
    // J/L (camYawOffset) memutar orbit kamera, I ditahan untuk nengok ke belakang (offset π)
    const targetYaw = p.yaw - p.leanVis * 0.2 + this.camYawOffset + (this.lookingBack ? Math.PI : 0);
    this.camYaw += wrapAngle(targetYaw - this.camYaw) * (1 - Math.exp(-dt * 5.5));
    const stretch = clamp(p.ax * 0.035, -0.35, 0.45);
    this.camDist += (4.5 + sp * 1.2 + stretch - this.camDist) * (1 - Math.exp(-dt * 3.5));
    const height = 1.7 + sp * 0.12;
    const fx = Math.sin(this.camYaw);
    const fz = Math.cos(this.camYaw);
    const lx = fz;
    const lz = -fx;
    const shift = p.leanVis * 0.7;
    const ahead = 3.5 + sp * 5;
    cam.position.set(p.x - fx * this.camDist + lx * shift, height + shakeAmp, p.z - fz * this.camDist + lz * shift);
    cam.up.set(0, 1, 0);
    cam.lookAt(p.x + fx * ahead + lx * shift * 0.35, 0.9, p.z + fz * ahead + lz * shift * 0.35);
    cam.rotateZ(-p.leanVis * 0.1);
    cam.near = 0.3;
    this.setFov(60 + sp * 17, dt);
  }

  private updateVisuals(dt: number, t: number) {
    const p = this.phys;
    const running = this.state !== 'menu';
    this.bike.update(dt, {
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      lean: p.leanVis,
      pitch: p.pitch,
      heave: p.heave + Math.sin(t * 95) * 0.0012,
      steerAngle: p.steerAngle,
      brake: p.brake,
      throttle: p.throttle,
      brakeHeat: p.brakeHeat,
      wheelAngleF: p.wheelAngleF,
      wheelAngleR: p.wheelAngleR,
    });
    if (this.state !== 'paused') this.updateCamera(dt, t);

    // bayangan mengikuti motor (di-snap ke texel agar tidak berkedip)
    const texel = 110 / 2048;
    _r.crossVectors(UP, SUN_DIR).normalize();
    _u.crossVectors(SUN_DIR, _r);
    _t.set(p.x, 0, p.z);
    const px = _t.dot(_r);
    const py = _t.dot(_u);
    const pz = _t.dot(SUN_DIR);
    _t.set(0, 0, 0)
      .addScaledVector(_r, Math.round(px / texel) * texel)
      .addScaledVector(_u, Math.round(py / texel) * texel)
      .addScaledVector(SUN_DIR, pz);
    this.sun.target.position.copy(_t);
    this.sun.position.copy(_t).addScaledVector(SUN_DIR, 160);
    this.sun.target.updateMatrixWorld();
    this.sky.position.copy(this.camera.position);

    if (running) {
      this.audio.update({
        rpm: p.rpm,
        throttle: p.throttle,
        speed: p.v,
        brake: p.brake,
        slide: p.slide,
        offroad: p.surface >= 2 ? 1 : 0,
        limiter: p.limiter,
      });
    }
    const tm = this.timing;
    this.hud.update({
      speed: Math.abs(p.v) * 3.6,
      rpm: p.rpm,
      gear: p.gear,
      lap: tm.lap,
      lapTime: tm.lapTime,
      lastLap: tm.lastLap,
      bestLap: tm.bestLap,
      totalTime: tm.totalTime,
      lean: Math.abs(p.leanVis) * (180 / Math.PI),
      throttle: p.throttle,
      brake: Math.max(p.brake, p.rearBrake * 0.5),
      started: tm.started,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      fps: this.fps,
      distToLine: tm.started ? 0 : (this.track.length - p.s) % this.track.length,
    });
    const sp = Math.min(1, p.v / 95);
    this.postMat.uniforms.strength.value = this.state === 'running' ? sp * sp * 0.055 : 0;
  }

  private render() {
    const r = this.renderer;
    // matriks proyeksi terbaru untuk rekonstruksi posisi view pada SSAO
    (this.postMat.uniforms.uProj.value as THREE.Matrix4).copy(this.camera.projectionMatrix);
    (this.postMat.uniforms.uInvProj.value as THREE.Matrix4).copy(this.camera.projectionMatrixInverse);
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.camera);
    r.setRenderTarget(null);
    r.render(this.postScene, this.postCam);
  }
}

export { REDLINE };
