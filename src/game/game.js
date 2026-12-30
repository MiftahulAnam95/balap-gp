import * as THREE from 'three';
import { createTrack, startDistance } from './track.js';
import { BikePhysics } from './physics.js';
import { LapTimer } from './lapTimer.js';
import { buildEnvironment, SUN_DIR } from './environment.js';
import { BikeModel } from './bikeModel.js';
import { CameraRig } from './cameraRig.js';
import { PostFX } from './postfx.js';
import { GameAudio } from './audio.js';
import { KerbContact } from './kerbContact.js';
import { KerbHaptics } from './kerbHaptics.js';
import { Input } from './input.js';
import { ReplaySystem } from './replay.js';
import { PhotoMode } from './photoMode.js';
import { findRider } from './riders.js';
import { SurfaceFX, surfaceHeight } from './surfaceFx.js';

const STEP = 1 / 120;
const FIELDS = ['x', 'z', 'course', 'slip', 'v', 'lean', 'suspF', 'suspR', 'wheelie', 'wheelF', 'wheelR', 'accel', 'yawRate', 'legWave'];
const LIVE_STATE_KEYS = [
  'x', 'z', 'course', 'slip', 'v', 'lean', 'leanRate', 'steer',
  'throttle', 'brakeF', 'brakeR', 'gear', 'rpm', 'shiftTimer', 'shiftHold',
  'accel', 'latAccel', 'yawRate', 'suspF', 'suspFv', 'suspR', 'suspRv',
  'wheelie', 'wheelspin', 'discHeat', 'wheelF', 'wheelR', 'surface',
  'wallTouch', 'prevD', 'time',
];
const { lerp, clamp } = THREE.MathUtils;

/** @typedef {'menu'|'running'|'paused'|'replay'} Phase */

export class Game {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{onPhase:(p:Phase)=>void, onLap:(e:object)=>void, onMute:(m:boolean)=>void, onHud:(d:object)=>void}} cb
   * @param {{trackId?:string, riderId?:string}} [initial]
   */
  constructor(canvas, cb, { trackId = 'tanjung', riderId } = {}) {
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
    this.buildTrack(trackId);

    const sun = (this.sun = new THREE.DirectionalLight(0xffe6c4, 3.5));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.near = 1;
    sc.far = 260;
    this.scene.add(sun, sun.target);
    this.scene.add(new THREE.HemisphereLight(0xbcd6f0, 0x6b7152, 0.55));

    this.bike = new BikeModel();
    this.bike.setRider(findRider(riderId));
    this.scene.add(this.bike.root);
    this.fx = new SurfaceFX(this.scene, this.track); // kerikil, rumput, dan debu dari ban
    this.rig = new CameraRig(this.camera);
    this.post = new PostFX(renderer);
    this.audio = new GameAudio();
    this.kerbContact = new KerbContact(this.track);
    this.kerbHaptics = new KerbHaptics();
    this.photo = null;
    this.input = new Input(
      (a) => this.action(a),
      () => this.photo ? 'photo' : this.phase,
    );

    this.prev = {};
    this.view = {};
    this.savedLive = null;
    this.returnPhase = 'paused';
    this.acc = 0;
    this.last = 0;
    this.frames = 0;
    this.slowTime = 0;
    this.placeOnGrid();

    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    this.onHide = () => {
      if (!document.hidden) return;
      if (this.phase === 'running') this.pause();
      else if (this.phase === 'replay') this.setReplayPlaying(false);
    };
    document.addEventListener('visibilitychange', this.onHide);
    this.onBlur = () => {
      if (this.phase === 'running') this.pause();
    };
    window.addEventListener('blur', this.onBlur);
    // Ctrl+W tidak bisa diblokir halaman web; minimal minta konfirmasi saat sedang membalap / menonton replay.
    this.onUnload = (e) => {
      if (this.phase === 'running' || this.phase === 'replay') {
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

  resize(scale = this.post.scale) {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.mobileLandscape = w > h && (matchMedia('(pointer: coarse)').matches || (h <= 540 && w <= 1024));
    const closeUp = this.phase === 'replay' && this.mobileLandscape;
    const maxRatio = closeUp ? clamp(Math.sqrt(1250000 / (w * h)), 1.5, 2) : 1.5;
    const pr = Math.min(window.devicePixelRatio || 1, maxRatio);
    this.renderer.setDrawingBufferSize(w, h, pr);
    this.minScale = closeUp ? clamp(1 / pr, 0.82, 1) : 0.55;
    this.post.setSize(this.canvas.width, this.canvas.height, Math.max(scale, this.minScale));
    this.post.valid = false;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.photo) this.photo.dirty = true;
    if (this.phase === 'replay') this.replay.justCut = true;
  }

  buildTrack(id) {
    this.trackId = id;
    this.track = createTrack(id);
    if (this.kerbContact) this.kerbContact.track = this.track;
    this.env = buildEnvironment(this.track, this.renderer, this.scene);
    this.physics = new BikePhysics(this.track);
    this.fx?.setTrack(this.track);
    this.timer = new LapTimer(this.track.length, id);
    if (this.replay) this.replay.setTrack(this.track);
    else this.replay = new ReplaySystem(this.track);
  }

  /** Ganti sirkuit saat di menu: dunia lama dibuang lalu dibangun ulang. */
  setTrack(id) {
    if (id === this.trackId || this.phase !== 'menu') return;
    this.env.root.removeFromParent();
    disposeTree(this.env.root);
    this.env.dispose();
    this.buildTrack(id);
    this.placeOnGrid();
    this.rig.snap = true;
  }

  setRider(id) {
    this.bike.setRider(findRider(id));
  }

  // ---------------------------------------------------------------- Alur permainan
  setPhase(p) {
    if (this.phase === p) return;
    if (p !== 'running') this.kerbHaptics.stop();
    const replayChanged = this.phase === 'replay' || p === 'replay';
    this.phase = p;
    if (replayChanged) {
      // Resolusi adaptif replay tidak boleh menurunkan kualitas sesi balap (atau sebaliknya).
      this.frames = this.slowTime = 0;
      if (p === 'replay') this.raceScale = this.post.scale;
      this.resize(p === 'replay' && this.mobileLandscape ? 1 : this.raceScale);
    }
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
    this.rig.setLook(null);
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

  get hasReplay() {
    return this.replay.hasReplay;
  }

  /** Mulai sesi Time Attack dari awal: posisi, lap, best lap, rekaman replay, dan total waktu. */
  newSession() {
    this.photo = null;
    this.savedLive = null;
    this.fx.clear();
    this.placeOnGrid();
    this.timer.reset(this.physics.loc.s);
    this.replay.reset();
    this.input.clear();
    this.rig.snap = true;
    this.rig.setLook(null);
    this.cb.onReplayChange?.();
  }

  restart() {
    this.newSession();
    if (this.phase === 'paused' || this.phase === 'replay') {
      this.audio.resume();
      this.setPhase('running');
    }
  }

  // ---------------------------------------------------------------- Replay TV Mode
  enterReplay(lapId) {
    if (!this.replay.hasReplay || this.phase === 'replay' || this.phase === 'menu') return false;
    this.returnPhase = this.phase;
    const p = this.physics;
    const snap = { loc: { ...p.loc }, prev: { ...this.prev }, acc: this.acc, camMode: this.rig.mode, pose: { ...this.bike.pose } };
    for (const k of LIVE_STATE_KEYS) snap[k] = p[k];
    this.savedLive = snap;

    this.input.clear();
    this.rig.setLook(null);
    this.audio.start();
    this.audio.resume();
    this.replay.startPlayback();
    if (lapId) this.replay.selectLap(lapId);
    this.fx.clear();
    this.post.valid = false;
    this.setPhase('replay');
    this.cb.onReplayChange?.();
    return true;
  }

  exitReplay(resumeRace = false) {
    if (this.phase !== 'replay') return;
    this.photo = null;
    const snap = this.savedLive;
    if (snap) {
      const p = this.physics;
      for (const k of LIVE_STATE_KEYS) p[k] = snap[k];
      Object.assign(p.loc, snap.loc);
      Object.assign(this.prev, snap.prev);
      Object.assign(this.bike.pose, snap.pose);
      this.acc = snap.acc;
      this.rig.mode = snap.camMode;
      this.savedLive = null;
    }
    this.rig.snap = true;
    this.rig.setLook(null);
    this.post.valid = false;
    this.input.clear();

    // Sinkronkan posisi model motor langsung ke state balap asli
    const p = this.physics;
    const a = this.acc / STEP;
    const v = this.view;
    for (const k of FIELDS) v[k] = lerp(this.prev[k], p[k], a);
    v.speed = v.v;
    v.steer = p.steer;
    v.throttle = p.throttle;
    v.brake = p.brakeF;
    v.disc = p.discHeat;
    v.legSide = p.legSide;
    v.surface = p.surface;
    v.slide = p.rearSlide;
    this.bike.root.position.set(v.x, 0, v.z);
    this.bike.root.rotation.y = v.course - v.slip;
    this.fx.clear();
    this.bike.groundY = surfaceHeight(p.surface);
    this.bike.update(0, v);
    const first = this.rig.mode === 'first';
    if (first !== this.wasFirst) {
      this.bike.setFirstPerson(first);
      this.wasFirst = first;
    }
    this.rig.update(STEP, v, this.bike);
    this.updateSun(v, 16);

    if (resumeRace) {
      this.audio.resume();
      this.setPhase('running');
    } else {
      this.audio.suspend();
      this.setPhase('paused');
    }
  }

  setReplayPlaying(playing) {
    if (this.phase !== 'replay' || this.photo) return;
    this.replay.playing = playing;
    if (playing) this.audio.resume();
    else this.audio.suspend();
    this.cb.onReplayChange?.();
  }

  setReplaySpeed(speed) {
    this.replay.speed = speed;
    this.cb.onReplayChange?.();
  }

  setReplayCamera(mode) {
    this.replay.setCameraMode(mode);
    this.post.valid = false;
    this.cb.onReplayChange?.();
  }

  cycleReplayCamera() {
    this.replay.cycleCamera(1);
    this.post.valid = false;
    this.cb.onReplayChange?.();
  }

  selectReplayLap(id) {
    this.replay.selectLap(id);
    this.post.valid = false;
    this.setReplayPlaying(this.replay.playing);
  }

  seekReplay(time) {
    this.replay.seek(time);
    this.post.valid = false;
  }

  toggleReplayHud() {
    this.replay.hideHud = !this.replay.hideHud;
    this.cb.onReplayChange?.();
  }

  enterPhotoMode() {
    if (this.phase !== 'replay' || !this.replay.activeLap || this.photo) return;
    const rp = this.replay;
    this.photo = new PhotoMode(this.camera, rp);
    this.photoScale = this.post.scale;
    rp.playing = false;
    this.audio.suspend();
    this.input.clear();
    // Jika baru menggeser timeline, pasang sampel pilihan sebelum membekukan pose.
    if (rp.justCut) this.updateReplayBike(1);
    this.updateSun(rp.sample, 2);
    if (this.wasFirst) {
      this.bike.setFirstPerson(false);
      this.wasFirst = false;
    }
    this.post.setScale(1);
    this.post.valid = false;
    this.cb.onReplayChange?.();
  }

  exitPhotoMode() {
    if (!this.photo) return;
    const resume = this.photo.resume && !document.hidden;
    this.photo = null;
    this.post.setScale(Math.max(this.minScale, this.photoScale));
    this.post.valid = false;
    this.last = 0;
    this.setReplayPlaying(resume);
  }

  setPhotoDolly(enabled, auto = false) {
    if (!this.photo) return;
    this.photo.dolly = enabled;
    this.photo.auto = enabled && auto;
    this.cb.onReplayChange?.();
  }

  async capturePhoto() {
    if (!this.photo) throw new Error('Mode foto tidak aktif');
    this.photo.update(0, this.camera.aspect);
    return this.post.capture(this.scene, this.photo.camera);
  }

  placeOnGrid() {
    this.kerbHaptics.stop();
    this.physics.placeAt(startDistance(this.track), 0);
    this.snapshot();
  }

  /** R: kembalikan motor ke tengah lintasan di titik terdekat. Waktu lap terus berjalan. */
  resetBike() {
    this.kerbHaptics.stop();
    const { s } = this.physics.loc;
    this.physics.placeAt(s, 0);
    this.timer.sync(this.physics.loc.s);
    this.snapshot();
    this.rig.snap = true;
    this.rig.setLook(null);
  }

  setAuto(auto) {
    this.physics.auto = auto;
  }

  setMuted(m) {
    this.audio.setMuted(m);
    this.cb.onMute(m);
  }

  action(a) {
    if (this.phase === 'replay') {
      if (a === 'photo') return this.photo ? this.exitPhotoMode() : this.enterPhotoMode();
      if (this.photo) return;
      if (a === 'pause') return this.exitReplay(false);
      if (a === 'replayExit') return this.exitReplay(this.returnPhase === 'running');
      if (a === 'replayTogglePlay') return this.setReplayPlaying(!this.replay.playing);
      if (a === 'camera') return this.cycleReplayCamera();
      if (a === 'replayBack') return this.seekReplay(this.replay.time - 3);
      if (a === 'replayForward') return this.seekReplay(this.replay.time + 3);
      if (a === 'speed05') return this.setReplaySpeed(0.5);
      if (a === 'speed10') return this.setReplaySpeed(1);
      if (a === 'speed20') return this.setReplaySpeed(2);
      if (a === 'toggleHud') return this.toggleReplayHud();
      if (a === 'mute') return this.setMuted(!this.audio.muted);
      return;
    }
    if (a === 'pause') return this.phase === 'paused' ? this.resume() : this.pause();
    if (this.phase !== 'running') return;
    if (a === 'up') this.physics.shift(1, true);
    else if (a === 'down') this.physics.shift(-1, true);
    else if (a === 'camera') this.rig.toggle();
    else if (a === 'replay') {
      if (!this.enterReplay()) this.cb.onReplayLocked?.();
    } else if (a === 'reset') this.resetBike();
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
      if (ev) {
        if (ev.type === 'start') {
          this.replay.startLap(1);
          this.replay.recordStep(p, this.timer.lapTime, true);
        } else if (ev.type === 'lap') {
          this.replay.finishLap(p, ev);
          this.cb.onReplayChange?.();
        }
        this.cb.onLap(ev);
      } else if (this.timer.running) {
        this.replay.recordStep(p, this.timer.lapTime);
      }
      this.acc -= STEP;
    }
    let shift = null;
    for (const e of p.events) {
      this.audio.event(e);
      if (e.type === 'up' || e.type === 'down') shift = e;
    }
    if (shift) this.bike.gearShift(shift.type === 'up' ? 1 : -1);
    p.events.length = 0;
  }

  updateReplayBike(dt) {
    const s = this.replay.sample;
    const { root } = this.bike;
    root.position.set(s.x, 0, s.z);
    root.rotation.y = s.course - s.slip;
    this.bike.groundY = THREE.MathUtils.damp(this.bike.groundY, surfaceHeight(s.surface), 25, dt);
    this.bike.update(dt, s);
  }

  frame(now) {
    const raw = this.last ? (now - this.last) / 1000 : STEP;
    this.last = now;
    const dt = clamp(raw, 0, 0.1);

    if (this.photo) {
      // Hanya kamera yang bergerak. Tidak ada pembaruan waktu, pose, atau audio.
      if (this.photo.update(dt, this.camera.aspect)) {
        const { camera } = this.photo;
        this.post.render(this.scene, camera, dt, 0, camera.focus);
        this.cb.onHud(this);
      }
      return;
    }

    if (this.phase === 'replay') {
      if (this.replay.playing) this.adaptQuality(raw);
      const shiftEv = this.replay.stepPlayback(dt);
      if (shiftEv) {
        this.audio.event(shiftEv);
        if (shiftEv.type === 'up' || shiftEv.type === 'down') this.bike.gearShift(shiftEv.type === 'up' ? 1 : -1);
      }
      const s = this.replay.sample;
      const playbackDt = this.replay.playing ? dt * this.replay.speed : 0;
      if (playbackDt || this.replay.justCut) this.updateReplayBike(playbackDt || 1);
      this.fx.update(playbackDt, s, Math.floor(s.s / this.track.ds) % this.track.N);
      const first = this.replay.mode === 'first';
      if (first !== this.wasFirst) {
        this.bike.setFirstPerson(first);
        this.wasFirst = first;
      }
      const { cut } = this.replay.updateCamera(playbackDt, this.camera, this.rig, this.bike, this.mobileLandscape);
      if (first) this.bike.updateDash(s.rpm, s.gear, s.v * 3.6);
      const ext = this.replay.mode === 'tv' || this.replay.mode === 'heli' || this.replay.mode === 'dolly';
      this.updateSun(s, ext ? 4 : 14);
      if (this.replay.playing) {
        const kerb = this.kerbContact.read(this.bike, s);
        this.audio.update(s, {
          doppler: this.replay.audioMod.doppler,
          gain: this.replay.audioMod.gain,
          external: ext,
          kerb: kerb.active,
        });
      }
      if (cut || this.wasPhase !== 'replay') this.post.valid = false;
      this.wasPhase = 'replay';
      const blur = playbackDt && !cut && !this.mobileLandscape && this.replay.mode !== 'dolly'
        ? clamp((s.v * this.replay.speed - 12) / 45, 0, 1) : 0;
      this.post.render(this.scene, this.camera, dt, blur);
      this.cb.onHud(this);
      return;
    }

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
    v.disc = p.discHeat;
    v.legSide = p.legSide;
    v.surface = p.surface;
    v.slide = p.rearSlide;

    if (this.phase !== 'paused') {
      const { root } = this.bike;
      root.position.set(v.x, 0, v.z);
      root.rotation.y = v.course - v.slip;
      this.bike.groundY = THREE.MathUtils.damp(this.bike.groundY, surfaceHeight(p.surface), 25, dt);
      this.bike.update(dt, v);
      v.wheelspin = p.wheelspin;
      v.slide = p.rearSlide;
      v.brakeR = p.brakeR;
      this.fx.update(running ? dt : 0, v, p.loc.i);
      const first = this.rig.mode === 'first' && running;
      if (first !== this.wasFirst) {
        this.bike.setFirstPerson(first);
        this.wasFirst = first;
      }
      if (running) {
        this.rig.setLook(this.input.look);
        this.rig.update(dt, v, this.bike);
      } else {
        this.rig.setLook(null);
        this.rig.showcase(dt, v);
      }
      if (first) this.bike.updateDash(p.rpm, p.gear, v.speed * 3.6);
      this.updateSun(v, running ? 16 : 0);
    }
    if (running) {
      const kerb = this.kerbContact.read(this.bike, p);
      this.kerbHaptics.update(kerb.active, p.v, dt);
      this.audio.update(p, { kerb: kerb.active });
    }
    const blur = running ? clamp((v.v - 12) / 45, 0, 1) : 0;
    if (this.wasPhase !== this.phase) this.post.valid = false;
    this.wasPhase = this.phase;
    this.post.render(this.scene, this.camera, dt, blur);
    this.cb.onHud(this);
  }

  updateSun(v, ahead) {
    const shadow = this.sun.shadow;
    const area = this.photo ? 18 : 46;
    if (shadow.camera.right !== area) {
      shadow.camera.left = shadow.camera.bottom = -area;
      shadow.camera.right = shadow.camera.top = area;
      shadow.camera.updateProjectionMatrix();
      shadow.bias = this.photo ? -0.00008 : -0.0004;
      shadow.normalBias = this.photo ? 0.006 : 0.025;
      // Model beku: orbit/dolly memakai ulang satu peta bayangan yang lebih rapat.
      shadow.autoUpdate = !this.photo;
      shadow.needsUpdate = true;
    }
    // bayangan mengikuti motor, dikunci ke grid texel agar tepinya tidak berkedip
    const x = v.x + Math.sin(v.course) * ahead;
    const z = v.z + Math.cos(v.course) * ahead;
    const texel = 2 * area / shadow.mapSize.x;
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
    const closeUp = this.phase === 'replay' && this.mobileLandscape;
    if (avg > 1 / (closeUp ? 34 : 50) && this.post.scale > this.minScale) {
      this.post.setScale(Math.max(this.minScale, this.post.scale - 0.12));
    } else if (avg < 1 / 58 && this.post.scale < 1) {
      // Pulihkan resolusi perlahan bila frame rate sudah lega (balapan & replay).
      this.post.setScale(Math.min(1, this.post.scale + 0.05));
    }
  }

  dispose() {
    this.kerbHaptics.stop();
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('beforeunload', this.onUnload);
    document.removeEventListener('visibilitychange', this.onHide);
    document.removeEventListener('fullscreenchange', this.onFs);
    this.input.dispose();
    this.audio.dispose();
    this.post.dispose();
    this.fx.dispose();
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

function disposeTree(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  root.traverse((o) => {
    if (o.geometry) geometries.add(o.geometry);
    if (o.isInstancedMesh) o.dispose();
    for (const m of [].concat(o.material || [])) {
      if (m.map) textures.add(m.map);
      if (m.bumpMap) textures.add(m.bumpMap);
      materials.add(m);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
}

const UP = new THREE.Vector3(0, 1, 0);
const R1 = new THREE.Vector3();
const R2 = new THREE.Vector3();
