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
import { ReplayRecorder, ReplayPlayer } from './replay.js';

const STEP = 1 / 120;
const START_OFFSET = 26; // meter sebelum garis start
const FIELDS = ['x', 'z', 'course', 'slip', 'v', 'lean', 'suspF', 'suspR', 'wheelie', 'wheelF', 'wheelR', 'accel', 'yawRate'];
const { lerp, clamp } = THREE.MathUtils;

/** @typedef {'menu'|'running'|'paused'|'replay'|'photo'} Phase */

function copyPose(pose) {
  const copy = {};
  for (const [key, value] of Object.entries(pose)) copy[key] = Array.isArray(value) ? [...value] : value;
  return copy;
}

export class Game {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{onPhase:(p:Phase)=>void, onLap:(e:object)=>void, onMute:(m:boolean)=>void, onHud:(d:object)=>void, onReplayAvailability?:(available:boolean)=>void}} cb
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
    // Shadow dinamik motor cukup mahal pada replay. Blob shadow menjaga
    // motor tetap menyatu dengan lintasan tanpa menambah beban shadow map.
    const replayShadow = (this.replayShadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.15, 24),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false }),
    ));
    replayShadow.rotation.x = -Math.PI / 2;
    replayShadow.position.y = 0.035;
    replayShadow.visible = false;
    this.scene.add(replayShadow);
    this.physics = new BikePhysics(this.track);
    this.timer = new LapTimer(this.track.length);
    this.replay = new ReplayRecorder(this.track.length);
    this.replayPlayer = new ReplayPlayer();
    this.replayAvailable = false;
    this.pausedState = null;
    this.rig = new CameraRig(this.camera);
    this.post = new PostFX(renderer);
    this.audio = new GameAudio();
    this.input = new Input(
      (a) => this.action(a),
      () => this.phase === 'running',
    );
    this.onPhotoWheel = (event) => {
      if (this.phase !== 'photo') return;
      event.preventDefault();
      this.zoomPhoto(event.deltaY);
    };
    this.canvas.addEventListener('wheel', this.onPhotoWheel, { passive: false });

    this.prev = {};
    this.view = {};
    this.acc = 0;
    this.last = 0;
    this.frames = 0;
    this.slowTime = 0;
    this.placeOnGrid();
    this.replay.reset(this.physics.loc.s);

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
    const previous = this.phase;
    if (previous === 'replay' && p !== 'replay') this.restoreReplayQuality();
    this.phase = p;
    if (previous !== 'replay' && p === 'replay') this.applyReplayQuality();
    this.cb.onPhase(p);
  }

  /** Profil render khusus replay; gameplay tetap memakai kualitas semula. */
  applyReplayQuality() {
    if (this.replayQuality) return;
    const quality = {
      shadowAutoUpdate: this.renderer.shadowMap.autoUpdate,
      postScale: this.post.scale,
      bikeShadow: [],
    };
    this.replayQuality = quality;
    // Shadow lingkungan tetap diperbarui agar tidak stale saat TV camera
    // bergerak; hanya shadow motor diganti blob shadow agar tidak ghost.
    this.bike.root.traverse((object) => {
      if (!object.isMesh) return;
      quality.bikeShadow.push([object, object.castShadow]);
      object.castShadow = false;
    });
    this.replayShadow.visible = true;
    this.replayShadow.position.set(this.view.x, 0.035, this.view.z);
    this.post.setScale(Math.min(quality.postScale, 0.65));
  }

  restoreReplayQuality() {
    const quality = this.replayQuality;
    if (!quality) return;
    for (const [object, castShadow] of quality.bikeShadow) object.castShadow = castShadow;
    this.renderer.shadowMap.autoUpdate = quality.shadowAutoUpdate;
    this.renderer.shadowMap.needsUpdate = true;
    this.post.setScale(quality.postScale);
    this.replayShadow.visible = false;
    this.replayQuality = null;
  }

  notifyReplay() {
    const available = this.replay.canReplay;
    if (available === this.replayAvailable) return;
    this.replayAvailable = available;
    this.cb.onReplayAvailability?.(available);
  }

  get canReplay() {
    return this.replay.canReplay;
  }

  get tvCameraLabel() {
    return this.rig.tvCameraLabel;
  }

  /** Simpan state jeda sebelum kamera/pose dipakai oleh replay atau foto. */
  capturePausedState() {
    this.pausedState = {
      view: { ...this.view },
      pose: copyPose(this.bike.pose),
      firstPerson: this.bike.firstPerson,
      rootPosition: this.bike.root.position.clone(),
      rootRotation: this.bike.root.rotation.clone(),
      cameraPosition: this.camera.position.clone(),
      cameraQuaternion: this.camera.quaternion.clone(),
      cameraUp: this.camera.up.clone(),
      cameraFov: this.camera.fov,
      rig: {
        mode: this.rig.mode,
        yaw: this.rig.yaw,
        dist: this.rig.dist,
        fov: this.rig.fov,
        look: this.rig.look,
        lookWant: this.rig.lookWant,
        swipeLook: this.rig.swipeLook,
        orbit: this.rig.orbit,
        snap: this.rig.snap,
        target: this.rig.target.clone(),
      },
    };
  }

  restorePausedState() {
    const state = this.pausedState;
    if (!state) return;
    Object.assign(this.view, state.view);
    this.bike.pose = copyPose(state.pose);
    this.bike.root.position.copy(state.rootPosition);
    this.bike.root.rotation.copy(state.rootRotation);
    this.bike.root.updateMatrixWorld(true);
    // preservePose mencegah update(0) menimpa pegas pose yang sedang dijeda.
    this.bike.update(0, this.view, true);
    this.bike.setFirstPerson(state.firstPerson);
    this.camera.position.copy(state.cameraPosition);
    this.camera.quaternion.copy(state.cameraQuaternion);
    this.camera.up.copy(state.cameraUp);
    this.camera.fov = state.cameraFov;
    this.camera.updateProjectionMatrix();
    const rig = state.rig;
    this.rig.mode = rig.mode;
    this.rig.yaw = rig.yaw;
    this.rig.dist = rig.dist;
    this.rig.fov = rig.fov;
    this.rig.look = rig.look;
    this.rig.lookWant = rig.lookWant;
    this.rig.swipeLook = rig.swipeLook;
    this.rig.orbit = rig.orbit;
    this.rig.snap = rig.snap;
    this.rig.target.copy(rig.target);
    this.pausedState = null;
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
    this.capturePausedState();
    this.setPhase('paused');
  }

  resume() {
    if (this.phase !== 'paused') return;
    this.pausedState = null;
    this.audio.resume();
    this.setPhase('running');
  }

  /** Replay hanya dapat dibuka dari jeda setelah lap sah tersimpan. */
  startReplay() {
    if (this.phase !== 'paused' || !this.replay.canReplay) return false;
    this.capturePausedState();
    if (!this.replayPlayer.load(this.replay.lastLap)) return false;
    this.input.clear();
    // Replay dibuka dari klik pengguna, sehingga konteks WebAudio boleh
    // dilanjutkan dan mesin serta angin mengikuti state rekaman.
    this.audio.resume();
    // Timeline lap tetap terpisah dari physics; presentasinya siaran TV,
    // bukan chase cam gameplay.
    this.rig.startTv(this.track);
    this.rig.setLook(null);
    this.rig.setSwipeLook(0);
    this.last = 0;
    this.post.valid = false;
    this.setPhase('replay');
    return true;
  }

  stopReplay() {
    if (this.phase !== 'replay') return;
    this.replayPlayer.playing = false;
    this.restorePausedState();
    this.audio.suspend();
    this.post.valid = false;
    this.setPhase('paused');
  }

  toggleReplay() {
    if (this.phase !== 'replay') return;
    this.replayPlayer.toggle();
    if (this.replayPlayer.playing) this.audio.resume();
    else this.audio.suspend();
  }

  restartReplay() {
    if (this.phase !== 'replay') return;
    this.replayPlayer.restart();
    this.audio.resume();
    this.rig.resetTv();
  }

  seekReplay(time) {
    if (this.phase !== 'replay') return;
    this.replayPlayer.seek(time);
    if (this.replayPlayer.playing) this.audio.resume();
    else this.audio.suspend();
    this.rig.resetTv();
  }

  /** Mode foto juga dibuka dari jeda dan tidak mengubah physics/timer. */
  startPhotoMode() {
    if (this.phase !== 'paused') return false;
    this.capturePausedState();
    this.input.clear();
    this.audio.suspend();
    this.rig.startPhoto(this.view);
    this.setPhase('photo');
    return true;
  }

  stopPhotoMode() {
    if (this.phase !== 'photo') return;
    this.restorePausedState();
    this.setPhase('paused');
  }

  orbitPhoto(dx, dy) {
    if (this.phase === 'photo') this.rig.orbitPhoto(dx, dy);
  }

  zoomPhoto(delta) {
    if (this.phase === 'photo') this.rig.zoomPhoto(delta);
  }

  resetPhotoCamera() {
    if (this.phase === 'photo') this.rig.resetPhoto(this.view);
  }

  /** Canvas saja yang diambil, sehingga HUD/DOM tidak ikut dalam PNG. */
  capturePhoto() {
    if (this.phase !== 'photo') return null;
    try {
      this.rig.updatePhoto(0, this.view);
      this.bike.root.position.set(this.view.x, 0, this.view.z);
      this.bike.root.rotation.y = this.view.course - this.view.slip;
      this.bike.update(0, this.view, true);
      this.bike.setFirstPerson(false);
      // Render ulang dalam task yang sama agar drawing buffer masih tersedia
      // ketika toDataURL membaca canvas.
      this.post.render(this.scene, this.camera, 0, 0);
      return this.canvas.toDataURL('image/png');
    } catch (error) {
      console.error('Gagal mengambil foto PNG.', error);
      return null;
    }
  }

  downloadPhoto() {
    const data = this.capturePhoto();
    if (!data) return false;
    const link = document.createElement('a');
    link.href = data;
    link.download = `tanjung-angin-foto-${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
  }

  toMenu() {
    if (this.phase === 'replay' || this.phase === 'photo') this.restorePausedState();
    this.input.clear();
    this.audio.suspend();
    this.newSession();
    this.setPhase('menu');
  }

  /** Mulai sesi Time Attack dari awal: posisi, lap, best lap, dan total waktu. */
  newSession() {
    this.placeOnGrid();
    this.timer.reset(this.physics.loc.s);
    this.replay.reset(this.physics.loc.s);
    this.replayPlayer.stop();
    this.pausedState = null;
    this.notifyReplay();
    this.input.clear();
    this.rig.snap = true;
    this.rig.setLook(null);
    this.rig.setSwipeLook(0);
  }

  restart() {
    const resumeAfterReset = this.phase === 'running' || this.phase === 'paused' || this.phase === 'replay' || this.phase === 'photo';
    if (this.phase === 'replay' || this.phase === 'photo') this.restorePausedState();
    this.newSession();
    if (this.phase === 'replay' || this.phase === 'photo') this.setPhase('paused');
    if (resumeAfterReset && this.phase === 'paused') this.resume();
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
    this.replay.resetCurrentLap(this.physics.loc.s);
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
    if (a === 'pause') {
      if (this.phase === 'running') this.pause();
      else if (this.phase === 'paused') this.resume();
      else if (this.phase === 'replay') this.stopReplay();
      else if (this.phase === 'photo') this.stopPhotoMode();
      return;
    }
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
      this.replay.update(p, STEP, ev);
      if (ev) this.cb.onLap(ev);
      this.notifyReplay();
      this.acc -= STEP;
    }
    for (const e of p.events) this.audio.event(e);
    p.events.length = 0;
  }

  updatePhysicsView() {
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
  }

  updateReplayView(dt) {
    const frame = this.replayPlayer.update(dt);
    if (!frame) return;
    Object.assign(this.view, frame);
    const v = this.view;
    this.replayShadow.position.set(v.x, 0.035, v.z);
    v.speed = v.v;
    v.steer = frame.steer;
    v.throttle = frame.throttle;
    v.brake = frame.brakeF;
    v.rearBrake = frame.brakeR;
    v.disc = frame.discHeat;
  }

  frame(now) {
    const raw = this.last ? (now - this.last) / 1000 : STEP;
    this.last = now;
    const dt = clamp(raw, 0, 0.1);
    const running = this.phase === 'running';
    const replaying = this.phase === 'replay';
    const photo = this.phase === 'photo';
    // Saat ada hitch, replay dibatasi maksimal sekitar 1–2 sampel per frame.
    // Sedikit melambat lebih baik daripada melompati bagian lap yang terlihat glitch.
    const replayDt = replaying ? clamp(raw, 0, 0.05) : dt;
    if (running) this.simulate(dt);
    if (running) this.adaptQuality(raw);

    // Interpolasi state fisika hanya untuk balapan/menu. Replay memakai
    // sampel tersimpan; pause/foto mempertahankan state yang sedang dijeda.
    if (running || this.phase === 'menu') this.updatePhysicsView();
    if (replaying) this.updateReplayView(replayDt);
    const p = this.physics;
    const v = this.view;

    if (this.phase !== 'paused') {
      const { root } = this.bike;
      root.position.set(v.x, 0, v.z);
      root.rotation.y = v.course - v.slip;
      // Foto memakai pose jeda apa adanya. Replay menggunakan state yang
      // direkam langsung agar tidak terseret pegas yang bergantung pada FPS.
      this.bike.update(photo ? 0 : replaying ? replayDt : dt, v, photo, replaying);
      const first = this.rig.mode === 'first' && running;
      // Tegakkan visibilitas setiap frame; jangan biarkan rider tetap hidden
      // setelah pergantian model atau perubahan state kamera.
      this.bike.setFirstPerson(first);
      this.wasFirst = first;
      if (running) {
        this.rig.setLook(this.input.look);
        this.rig.update(dt, v, this.bike);
      } else if (replaying) {
        this.rig.updateTv(replayDt, v);
      } else if (photo) {
        this.rig.updatePhoto(dt, v);
      } else this.rig.showcase(dt, v);
      if (first) this.bike.updateDash(p.rpm, p.gear, v.speed * 3.6);
      this.updateSun(v, running || replaying ? 16 : 0);
    }
    if (running) this.audio.update(p);
    else if (replaying) {
      this.audio.update(v, true);
      if (!this.replayPlayer.playing) this.audio.suspend();
    }
    const blur = running ? clamp((v.v - 12) / 45, 0, 1) : 0;
    if (this.wasRunning !== running) this.post.valid = false;
    this.wasRunning = running;
    // TV replay memakai gambar bersih tanpa motion blur/reprojection.
    this.post.render(this.scene, this.camera, dt, blur, !replaying);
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
    this.restoreReplayQuality();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('beforeunload', this.onUnload);
    document.removeEventListener('visibilitychange', this.onHide);
    document.removeEventListener('fullscreenchange', this.onFs);
    this.canvas.removeEventListener('wheel', this.onPhotoWheel);
    this.input.dispose();
    this.audio.dispose();
    this.replayPlayer.stop();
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
