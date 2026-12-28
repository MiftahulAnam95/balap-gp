import * as THREE from 'three';
import { createTrack } from './track.js';
import { BikePhysics } from './physics.js';
import { LapTimer } from './lapTimer.js';
import { buildEnvironment, SUN_DIR } from './environment.js';
import { BikeModel } from './bikeModel.js';
import { CameraRig } from './cameraRig.js';
import { PostFX } from './postfx.js';
import { GameAudio } from './audio.js';
import { Input } from './input.js';

const STEP = 1 / 120;
const START_OFFSET = 26; // meter sebelum garis start
const FIELDS = ['x', 'z', 'course', 'slip', 'v', 'lean', 'suspF', 'suspR', 'wheelie', 'wheelF', 'wheelR', 'accel', 'yawRate'];
const { lerp, clamp } = THREE.MathUtils;

/** @typedef {'menu'|'running'|'paused'} Phase */

export class Game {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{onPhase:(p:Phase)=>void, onLap:(e:object)=>void, onMute:(m:boolean)=>void, onHud:(d:object)=>void}} cb
   */
  constructor(canvas, cb) {
    this.canvas = canvas;
    this.cb = cb;
    this.phase = 'menu';
    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.12, 4200);
    this.track = createTrack();
    this.env = buildEnvironment(this.track, renderer, this.scene);

    const sun = (this.sun = new THREE.DirectionalLight(0xffe6c4, 3.5));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -46;
    sc.right = sc.top = 46;
    sc.near = 1;
    sc.far = 260;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun, sun.target);
    this.scene.add(new THREE.HemisphereLight(0xbcd6f0, 0x6b7152, 0.55));

    this.bike = new BikeModel();
    this.scene.add(this.bike.root);
    this.physics = new BikePhysics(this.track);
    this.timer = new LapTimer(this.track.length);
    this.rig = new CameraRig(this.camera);
    this.post = new PostFX(renderer);
    this.audio = new GameAudio();
    this.input = new Input(
      (a) => this.action(a),
      () => this.phase === 'running',
    );

    this.prev = {};
    this.view = {};
    this.acc = 0;
    this.last = 0;
    this.frames = 0;
    this.slowTime = 0;
    this.placeOnGrid();

    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    this.onHide = () => document.hidden && this.pause();
    document.addEventListener('visibilitychange', this.onHide);
    this.onBlur = () => this.pause();
    window.addEventListener('blur', this.onBlur);
    // Ctrl+W tidak bisa diblokir halaman web; minimal minta konfirmasi saat sedang membalap.
    this.onUnload = (e) => {
      if (this.phase === 'running') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', this.onUnload);
    this.onFs = () => {
      if (document.fullscreenElement) navigator.keyboard?.lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ControlLeft', 'ControlRight']).catch(() => {});
      else this.pause();
    };
    document.addEventListener('fullscreenchange', this.onFs);

    this.resize();
    this.renderer.compile(this.scene, this.camera);
    this.loop = (t) => {
      this.raf = requestAnimationFrame(this.loop);
      this.frame(t);
    };
    this.raf = requestAnimationFrame(this.loop);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio();
    this.post.setSize(w * pr, h * pr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- Alur permainan
  setPhase(p) {
    if (this.phase === p) return;
    this.phase = p;
    this.cb.onPhase(p);
  }

  start() {
    this.audio.start();
    this.newSession();
    this.setPhase('running');
  }

  pause() {
    if (this.phase !== 'running') return;
    this.input.clear();
    this.rig.setSwipeLook(0);
    this.audio.suspend();
    this.setPhase('paused');
  }

  resume() {
    if (this.phase !== 'paused') return;
    this.audio.resume();
    this.setPhase('running');
  }

  toMenu() {
    this.input.clear();
    this.audio.suspend();
    this.newSession();
    this.setPhase('menu');
  }

  /** Mulai sesi Time Attack dari awal: posisi, lap, best lap, dan total waktu. */
  newSession() {
    this.placeOnGrid();
    this.timer.reset(this.physics.loc.s);
    this.input.clear();
    this.rig.snap = true;
    this.rig.setLook(null);
    this.rig.setSwipeLook(0);
  }

  restart() {
    this.newSession();
    if (this.phase === 'paused') this.resume();
  }

  placeOnGrid() {
    this.physics.placeAt(this.track.length - START_OFFSET, 0);
    this.snapshot();
  }

  /** R: kembalikan motor ke tengah lintasan di titik terdekat. Waktu lap terus berjalan. */
  resetBike() {
    const { s } = this.physics.loc;
    this.physics.placeAt(s, 0);
    this.timer.sync(this.physics.loc.s);
    this.snapshot();
    this.rig.snap = true;
  }

  setAuto(auto) {
    this.physics.auto = auto;
  }

  setTouchControl(control, active) {
    this.input.setVirtualHold(control, active);
  }

  setCameraSwipe(angle) {
    this.rig.setSwipeLook(angle);
  }

  setMuted(m) {
    this.audio.setMuted(m);
    this.cb.onMute(m);
  }

  action(a) {
    if (a === 'pause') return this.phase === 'paused' ? this.resume() : this.pause();
    if (this.phase !== 'running') return;
    if (a === 'up') this.physics.shift(1, true);
    else if (a === 'down') this.physics.shift(-1, true);
    else if (a === 'camera') this.rig.toggle();
    else if (a === 'reset') this.resetBike();
    else if (a === 'mute') this.setMuted(!this.audio.muted);
  }

  // ---------------------------------------------------------------- Loop
  snapshot() {
    for (const k of FIELDS) this.prev[k] = this.physics[k];
    this.acc = 0;
  }

  simulate(dt) {
    this.acc += dt;
    const p = this.physics;
    while (this.acc >= STEP) {
      for (const k of FIELDS) this.prev[k] = p[k];
      p.step(STEP, this.input.read());
      const ev = this.timer.update(STEP, p.loc.s);
      if (ev) this.cb.onLap(ev);
      this.acc -= STEP;
    }
    for (const e of p.events) this.audio.event(e);
    p.events.length = 0;
  }

  frame(now) {
    const raw = this.last ? (now - this.last) / 1000 : STEP;
    this.last = now;
    const dt = clamp(raw, 0, 0.1);
    const running = this.phase === 'running';
    if (running) this.simulate(dt);
    if (running) this.adaptQuality(raw);

    // interpolasi antar langkah fisika: gerak mulus di refresh rate berapa pun
    const p = this.physics;
    const a = this.acc / STEP;
    const v = this.view;
    for (const k of FIELDS) v[k] = lerp(this.prev[k], p[k], a);
    v.speed = v.v;
    v.steer = p.steer;
    v.throttle = p.throttle;
    v.brake = p.brakeF;
    v.rearBrake = p.brakeR;
    v.disc = p.discHeat;

    if (this.phase !== 'paused') {
      const { root } = this.bike;
      root.position.set(v.x, 0, v.z);
      root.rotation.y = v.course - v.slip;
      this.bike.update(dt, v);
      const first = this.rig.mode === 'first' && running;
      // Tegakkan visibilitas setiap frame; jangan biarkan rider tetap hidden
      // setelah pergantian model atau perubahan state kamera.
      this.bike.setFirstPerson(first);
      this.wasFirst = first;
      if (running) {
        this.rig.setLook(this.input.look);
        this.rig.update(dt, v, this.bike);
      } else this.rig.showcase(dt, v);
      if (first) this.bike.updateDash(p.rpm, p.gear, v.speed * 3.6);
      this.updateSun(v, running ? 16 : 0);
    }
    if (running) this.audio.update(p);
    const blur = running ? clamp((v.v - 12) / 45, 0, 1) : 0;
    if (this.wasRunning !== running) this.post.valid = false;
    this.wasRunning = running;
    this.post.render(this.scene, this.camera, dt, blur);
    this.cb.onHud(this);
  }

  updateSun(v, ahead) {
    // bayangan mengikuti motor, dikunci ke grid texel agar tepinya tidak berkedip
    const x = v.x + Math.sin(v.course) * ahead;
    const z = v.z + Math.cos(v.course) * ahead;
    const texel = 92 / 2048;
    const right = R1.crossVectors(UP, SUN_DIR).normalize();
    const up = R2.crossVectors(SUN_DIR, right);
    const px = Math.round((x * right.x + z * right.z) / texel) * texel;
    const py = Math.round((x * up.x + z * up.z) / texel) * texel;
    const pz = x * SUN_DIR.x + z * SUN_DIR.z;
    const t = this.sun.target.position;
    t.set(0, 0, 0).addScaledVector(right, px).addScaledVector(up, py).addScaledVector(SUN_DIR, pz);
    this.sun.position.copy(t).addScaledVector(SUN_DIR, 120);
  }

  /** Turunkan resolusi render bertahap bila perangkat tidak sanggup menjaga frame rate. */
  adaptQuality(raw) {
    if (raw > 0.25) return;
    this.frames++;
    this.slowTime += raw;
    if (this.slowTime < 1.2) return;
    const avg = this.slowTime / this.frames;
    this.frames = 0;
    this.slowTime = 0;
    if (avg > 1 / 50 && this.post.scale > 0.55) this.post.setScale(Math.max(0.55, this.post.scale - 0.12));
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('beforeunload', this.onUnload);
    document.removeEventListener('visibilitychange', this.onHide);
    document.removeEventListener('fullscreenchange', this.onFs);
    this.input.dispose();
    this.audio.dispose();
    this.post.dispose();
    this.env.dispose();
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      if (o.isInstancedMesh) o.dispose();
      for (const m of [].concat(o.material || [])) {
        m.map?.dispose();
        m.bumpMap?.dispose();
        m.dispose();
      }
    });
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const R1 = new THREE.Vector3();
const R2 = new THREE.Vector3();
