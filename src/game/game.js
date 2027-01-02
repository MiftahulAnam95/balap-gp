import * as THREE from 'three';
import { createTrack, startDistance } from './track.js';
import { BikePhysics } from './physics.js';
import { LapTimer } from './lapTimer.js';
import { buildEnvironment } from './environment.js';
import { RACE_CONDITIONS, normalizeCondition } from './raceConditions.js';
import { REFLECTION_LAYER } from './wetReflection.js';
import { BikeModel } from './bikeModel.js';
import { preloadMotoGPAsset } from './motogpModels.js';
import { preloadRiderAssets } from './riderAssets.js';
import { CameraRig } from './cameraRig.js';
import { MENU_STAGE } from './menuStage.js';
import { PostFX } from './postfx.js';
import { GameAudio } from './audio.js';
import { KerbContact } from './kerbContact.js';
import { KerbHaptics } from './kerbHaptics.js';
import { Input } from './input.js';
import { TrajectoryAssist, trajectoryAssistVisible } from './trajectoryAssist.js';
import { renderQuality, nextFrameQuality, graphicsQuality, normalizeGraphicsQuality } from './renderQuality.js';
import { FramePacer } from './framePacer.js';
import { prewarmModelTextures } from './prewarmTextures.js';
import { requireBikeAssets } from './bikeReadiness.js';
import { RaceReplaySystem } from './raceReplay.js';
import { replayPoseInterval } from './replayPose.js';
import { Sightline } from './sightline.js';
import { PhotoMode } from './photoMode.js';
import { activeFullscreenElement } from '../mobileFullscreen.js';
import { findRider, ridersForClass } from './riders.js';
import { normalizeClass } from './classes.js';
import { Race, RIVAL_COUNT } from './race.js';
import { SurfaceFX, surfaceHeight } from './surfaceFx.js';

const STEP = 1 / 120;
const FIELDS = ['x', 'z', 'course', 'slip', 'v', 'lean', 'leanRate', 'suspF', 'suspR', 'wheelie',
  'wheelieVelocity', 'wheelF', 'wheelR', 'accel', 'yawRate', 'legWave'];
const LIVE_STATE_KEYS = [
  'x', 'z', 'course', 'slip', 'v', 'lean', 'leanRate', 'steer',
  'throttle', 'brakeF', 'brakeR', 'gear', 'rpm', 'shiftTimer', 'shiftHold',
  'accel', 'latAccel', 'yawRate', 'engineDrag', 'frontLoad', 'suspF', 'suspFv', 'suspR', 'suspRv',
  'wheelie', 'wheelieVelocity', 'wheelieCharge', 'wheelspin', 'wheelF', 'wheelR', 'surface',
  'wallTouch', 'prevD', 'time',
];
const { lerp, clamp } = THREE.MathUtils;

/** @typedef {'menu'|'running'|'paused'|'replay'} Phase */

export class Game {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{onPhase:(p:Phase)=>void, onLap:(e:object)=>void, onMute:(m:boolean)=>void, onHud:(d:object)=>void}} cb
   * @param {{trackId?:string, riderId?:string, classId?:string, graphicsQuality?:string, trajectoryAssist?:boolean}} [initial]
   */
  constructor(canvas, cb, { trackId = 'tanjung', riderId, classId = 'motogp', graphicsQuality: quality = 'high', trajectoryAssist = false } = {}) {
    this.canvas = canvas;
    this.cb = cb;
    this.phase = 'menu';
    /** @type {'timeattack'|'race'} */
    this.mode = 'timeattack';
    this.condition = 'day'; // dipilih bersama sirkuit pada Time Attack atau Quick Race
    this.graphicsPreset = normalizeGraphicsQuality(quality);
    this.trajectoryEnabled = trajectoryAssist === true;
    this.trajectory = null; // garis baru dibuat saat diminta, bukan di semua sesi
    this.sunDirection = new THREE.Vector3().fromArray(RACE_CONDITIONS.day.sunDirection).normalize();
    this.race = null; // Quick Race yang sedang berjalan (lihat race.js)
    this.rivals = []; // model 3D motor AI: dibuat saat persiapan Quick Race, lalu dipakai ulang
    this.raceLaunchId = 0;
    this.menuPreloadId = 0;
    this.disposed = false;
    this.classId = normalizeClass(classId);
    this.riderId = findRider(riderId, this.classId).id;
    // Segmentasi geometri dibangun sekali; perangkat pointer coarse tetap sama
    // saat layar diputar. Desktop tidak menambah draw call.
    this.mobileDevice = matchMedia('(pointer: coarse)').matches ||
      ((navigator.maxTouchPoints > 0 || 'ontouchstart' in window) && Math.min(window.innerWidth, window.innerHeight) < 600);
    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.12, 4200);
    this.buildTrack(trackId);

    const day = RACE_CONDITIONS.day;
    const sun = (this.sun = new THREE.DirectionalLight(day.sunColor, day.sunIntensity));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.near = 1;
    sc.far = 260;
    this.scene.add(sun, sun.target);
    this.hemisphere = new THREE.HemisphereLight(day.skyLight, day.groundLight, day.fill);
    this.scene.add(this.hemisphere);

    this.bike = new BikeModel(findRider(this.riderId, this.classId));
    this.bike.smoothPlayerPose = true; // motor/rider/kamera pemain satu lean visual; fisika dan AI tetap asli
    this.bike.cacheVariants = true; // pilihan menu yang pernah dibuka langsung tersedia lagi
    this.bike.root.traverse((o) => o.layers.enable(REFLECTION_LAYER));
    this.sun.layers.enable(REFLECTION_LAYER);
    this.hemisphere.layers.enable(REFLECTION_LAYER);
    this.scene.add(this.bike.root);
    this.studio = buildMenuStudio();
    this.bike.root.add(this.studio);
    this.captureWorld();
    this.menuClock = 0;
    this.bike.presenting = true;
    this.applyMenuStage(true);
    this.fx = new SurfaceFX(this.scene, this.track); // kerikil, rumput, debu, dan air dari ban
    this.fx.group.traverse((o) => o.layers.enable(REFLECTION_LAYER));
    this.rig = new CameraRig(this.camera);
    this.rig.setTrack(this.track, this.sight);
    this.post = new PostFX(renderer);
    this.post.reflection = this.env.reflection;
    this.audio = new GameAudio(this.classId);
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
    this.framePacer = new FramePacer();
    this.qualityTier = 0;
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
      if (activeFullscreenElement(document)) navigator.keyboard?.lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ControlLeft', 'ControlRight']).catch(() => {});
      else this.pause();
    };
    document.addEventListener('fullscreenchange', this.onFs);
    document.addEventListener('webkitfullscreenchange', this.onFs);

    this.resize();
    this.renderer.compile(this.scene, this.camera);
    this.loop = (t) => {
      this.raf = requestAnimationFrame(this.loop);
      this.frame(t);
    };
    this.raf = requestAnimationFrame(this.loop);
    this.preloadMenuRiders();
  }

  /** Prefetch roster di desktop saja. Ponsel tidak perlu menyimpan empat model
   * dan atlas AI sewaktu pemain hanya ingin Time Attack; itu bisa berebut RAM,
   * bandwidth, dan waktu parse dengan motor terpilih. Quick Race tetap memuat
   * dan mengunggah semua peserta di layar persiapannya sebelum masuk grid. */
  preloadMenuRiders() {
    const token = ++this.menuPreloadId;
    if (this.mobileDevice || this.classId !== 'motogp') return;
    const selected = this.riderId;
    void this.bike.whenReady().then(async () => {
      const others = ridersForClass('motogp').filter((r) => r.id !== selected);
      for (let i = 0; i < others.length; i += 2) {
        if (token !== this.menuPreloadId || this.disposed || this.phase !== 'menu') return;
        await new Promise((resolve) => {
          if (window.requestIdleCallback) window.requestIdleCallback(resolve, { timeout: 700 });
          else window.setTimeout(resolve, 150);
        });
        if (token !== this.menuPreloadId || this.disposed || this.phase !== 'menu') return;
        await Promise.all(others.slice(i, i + 2).map(async (rider) => {
          try {
            await Promise.all([preloadMotoGPAsset(rider.bike), preloadRiderAssets(rider)]);
          } catch (error) {
            // Kegagalan prefetch tidak memblokir menu; saat Quick Race diminta,
            // prepareRace akan mencoba ulang dan menampilkan error bila tetap gagal.
            console.warn(`Prefetch ${rider.name} belum berhasil`, error);
          }
        }));
      }
    }).catch(() => {});
  }

  resize(scale = this.post.scale) {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const touchPhone = (navigator.maxTouchPoints > 0 || 'ontouchstart' in window) && Math.min(w, h) < 600;
    const wasMobile = this.mobileLandscape;
    this.mobileLandscape = w > h && (matchMedia('(pointer: coarse)').matches || touchPhone || (h <= 540 && w <= 1024));
    if (wasMobile !== undefined && wasMobile !== this.mobileLandscape) {
      this.qualityTier = 0;
      this.framePacer.reset();
    }
    const closeUp = this.phase === 'replay' && this.mobileLandscape;
    const { pixelRatio, minScale } = renderQuality(w, h, window.devicePixelRatio, this.mobileLandscape, closeUp, this.graphicsPreset);
    this.renderer.setDrawingBufferSize(w, h, pixelRatio);
    this.minScale = minScale;
    this.applyGraphicsQuality();
    this.post.setSize(this.canvas.width, this.canvas.height, Math.max(scale, minScale));
    this.post.valid = false;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.photo) this.photo.dirty = true;
    if (this.phase === 'replay') this.replay.justCut = true;
  }

  /** Tier adaptif 1/2 hanya untuk mobile yang tetap lambat setelah resolusi
   * minimum. Preset membatasi plafon grafis; ekspor foto tetap detail penuh. */
  applyGraphicsQuality() {
    const q = graphicsQuality(this.mobileLandscape, this.qualityTier, this.photo, this.condition, this.graphicsPreset);
    this.post.setSamples(q.samples);
    const shadow = this.sun.shadow;
    if (shadow.mapSize.x !== q.shadowSize) {
      shadow.mapSize.set(q.shadowSize, q.shadowSize);
      // Shadow target memiliki depth attachment sendiri: jangan biarkan
      // Three mengubah ukuran FBO itu in-place saat berpindah foto/kualitas.
      // Buat ulang pada render berikutnya agar tidak tersisa attachment lama.
      if (shadow.map) {
        shadow.map.dispose(); // termasuk depth texture yang dimiliki target
        shadow.map = null;
      }
      shadow.needsUpdate = true;
    }
    if (this.sun.castShadow !== q.castShadow) {
      this.sun.castShadow = q.castShadow;
      if (q.castShadow) shadow.needsUpdate = true;
    }
    this.env.setFineTreeShadows(this.sun.shadow.camera,
      this.mobileLandscape && (this.qualityTier > 0 || this.graphicsPreset === 'low') && !this.photo);
    const reflection = this.env.reflection;
    reflection.updateInterval = q.reflectionInterval;
    if (reflection.visible !== q.reflectionVisible) {
      reflection.visible = q.reflectionVisible;
      if (reflection.visible) reflection.forceUpdate = true;
    }
  }

  /** Preferensi grafis langsung mengganti DPR/FBO, MSAA, bayangan dan refleksi,
   * tanpa membangun ulang motor, lintasan, replay, maupun posisi balapan. */
  setGraphicsQuality(value) {
    const next = normalizeGraphicsQuality(value);
    if (next === this.graphicsPreset) return;
    this.graphicsPreset = next;
    this.qualityTier = 0;
    this.framePacer.reset();
    if (this.phase === 'replay') this.raceScale = 1;
    if (this.photo) this.photoScale = 1;
    this.resize(1);
    this.renderer.resetState();
  }

  /** Sinkronkan penanda dengan fase, bukan hanya preferensi: replay (termasuk pause/seek) selalu bersih. */
  syncTrajectoryAssist() {
    if (!this.trajectory) return;
    const visible = trajectoryAssistVisible(this.trajectoryEnabled, this.phase);
    const changed = this.trajectory.root.visible !== visible;
    this.trajectory.root.visible = visible;
    if (visible && changed) {
      // Setelah replay, pakai posisi dan kecepatan fisika live yang sudah dipulihkan.
      this.trajectory.update(0, this.physics.loc.s, this.physics.v, this.condition, true);
    }
    if (changed && this.post) this.post.valid = false;
  }

  setTrajectoryAssist(on) {
    this.trajectoryEnabled = on === true;
    if (this.trajectoryEnabled && !this.trajectory) {
      this.trajectory = new TrajectoryAssist(this.scene, this.track);
      this.trajectory.root.visible = false;
    }
    if (!this.trajectory) return;
    this.syncTrajectoryAssist();
    this.post.valid = false;
  }

  buildTrack(id) {
    this.trajectory?.dispose();
    this.trajectory = null;
    this.trackId = id;
    this.track = createTrack(id);
    if (this.kerbContact) this.kerbContact.track = this.track;
    this.renderer.resetState(); // cubemap/langit baru jangan mewarisi attachment target sebelumnya
    this.env = buildEnvironment(this.track, this.renderer, this.scene, this.mobileDevice);
    if (this.condition !== 'day') this.env.setCondition(this.condition);
    if (this.trajectoryEnabled) {
      this.trajectory = new TrajectoryAssist(this.scene, this.track);
      this.trajectory.root.visible = false; // menu tidak pernah menggambar penanda sebelum sesi dimulai
    }
    if (this.post) {
      this.post.reflection = this.env.reflection;
      this.applyGraphicsQuality();
    }
    this.physics = new BikePhysics(this.track, this.classId);
    // Fisika baru selalu mulai dengan transmisi otomatis: pasang lagi pilihan pemain.
    this.physics.auto = this.autoShift ?? true;
    this.lampState = undefined;
    this.fx?.setTrack(this.track);
    this.timer = new LapTimer(this.track.length, id, this.classId, this.condition);
    if (this.replay) this.replay.setTrack(this.track);
    else this.replay = new RaceReplaySystem(this.track);
    // Uji pandang kamera terhadap tembok, tribun, dan gedung sirkuit ini.
    this.sight = new Sightline(this.env.root);
    this.replay.sight = this.sight;
    this.rig?.setTrack(this.track, this.sight);
  }

  /** Atur suasana tanpa membangun ulang lintasan, fisika, atau data replay. */
  setCondition(value) {
    const condition = normalizeCondition(value);
    if (this.condition === condition) return;
    this.condition = condition;
    this.audio.setCondition(condition);
    const preset = RACE_CONDITIONS[condition];
    this.sunDirection.fromArray(preset.sunDirection).normalize();
    this.sun.color.setHex(preset.sunColor);
    this.sun.intensity = this.phase === 'menu' ? 2.1 : preset.sunIntensity;
    this.hemisphere.color.setHex(preset.skyLight);
    this.hemisphere.groundColor.setHex(preset.groundLight);
    this.hemisphere.intensity = preset.fill;
    // Langit dipanggang ke cubemap di sini. Sesudah ganti target MSAA/foto,
    // cache framebuffer GPU bisa tertinggal; reset sebelum dan sesudah bake.
    this.renderer.resetState();
    this.env.setCondition(condition);
    this.renderer.resetState();
    this.applyGraphicsQuality();
    if (this.trajectory?.root.visible)
      this.trajectory.update(0, this.physics.loc.s, this.physics.v, condition, true);
    this.worldBackground = this.env.background;
    this.worldFog = this.env.fog;
    if (this.phase === 'menu') this.applyMenuStage(true);
    this.fx.setWet(condition === 'wet');
    this.sun.shadow.needsUpdate = true;
    this.post.valid = false;
  }

  /** Ganti sirkuit saat di menu: dunia lama dibuang lalu dibangun ulang. */
  setTrack(id) {
    if (id === this.trackId || this.phase !== 'menu') return;
    this.raceLaunchId++;
    this.env.root.removeFromParent();
    disposeTree(this.env.root);
    this.env.dispose();
    this.buildTrack(id);
    this.captureWorld();
    this.placeOnGrid();
    this.rig.snap = true;
    this.applyMenuStage(true);
  }

  setClass(classId, riderId) {
    if (this.phase !== 'menu') return;
    const next = normalizeClass(classId);
    if (next === this.classId) return this.setRider(riderId);
    this.raceLaunchId++;
    this.classId = next;
    this.physics.setClass(next);
    this.audio.setClass(next);
    this.timer.setClass(next, this.physics.loc.s);
    this.replay.reset();
    this.setRider(riderId);
    this.placeOnGrid();
    this.rig.snap = true;
  }

  setRider(id) {
    if (this.phase !== 'menu') return;
    const rider = findRider(id, this.classId);
    if (rider.id !== this.riderId) this.raceLaunchId++;
    this.riderId = rider.id;
    this.bike.setRider(rider);
    this.preloadMenuRiders();
  }

  // ---------------------------------------------------------------- Alur permainan
  captureWorld() {
    this.worldBackground = this.env.background;
    this.worldFog = this.env.fog;
  }

  /** Menu memakai studio tertutup, bukan lintasan balapan. */
  applyMenuStage(on) {
    if (this.env?.root) this.env.root.visible = !on;
    this.syncTrajectoryAssist();
    if (this.studio) this.studio.visible = on;
    if (on) {
      this.scene.background = MENU_BACKDROP;
      this.scene.fog = null;
      this.sun.intensity = 2.1;
    } else if (this.worldBackground) {
      this.scene.background = this.worldBackground;
      this.scene.fog = this.worldFog;
      this.sun.intensity = RACE_CONDITIONS[this.condition].sunIntensity;
    }
  }

  setPhase(p) {
    if (this.phase === p) return;
    const from = this.phase;
    if (p !== 'running') this.kerbHaptics.stop();
    if (p !== 'menu' && this.bike?.presenting) this.bike.endPresent();
    else if (p === 'menu' && this.bike) this.bike.presenting = true;
    // Menu selalu tajam; sesi mobile dimulai sedikit lebih ringan agar detik
    // pertama tidak tersendat. Perangkat cepat akan pulih ke resolusi penuh.
    if (p === 'menu') {
      this.env.occlusion?.update(this.camera, false);
      this.qualityTier = 0;
      if (this.post.scale < 1) this.post.setScale(1);
    } else if (from === 'menu' && p === 'running') {
      this.qualityTier = 0;
      if (this.mobileLandscape) this.post.setScale(Math.max(this.minScale, 0.82));
    }
    const replayChanged = from === 'replay' || p === 'replay';
    if (p === 'replay') {
      this.raceScale = this.post.scale;
      this.raceTier = this.qualityTier;
      this.qualityTier = 0;
    } else if (from === 'replay' && p !== 'menu') this.qualityTier = this.raceTier ?? 0;
    this.phase = p;
    // Visibilitas harus memakai fase tujuan, bukan fase lama (terutama masuk/keluar replay).
    this.applyMenuStage(p === 'menu');
    // Kualitas replay tidak boleh terbawa ke balapan; foto dipisahkan lagi.
    if (replayChanged) this.resize(p === 'replay' && this.mobileLandscape ? 1 : p === 'menu' ? 1 : this.raceScale);
    else this.applyGraphicsQuality();
    this.renderer.resetState(); // target & shading sesudah transisi harus bisa digambar sejak frame pertama
    this.framePacer.reset();
    if (p === 'running') this.last = 0; // tab/jeda lama bukan langkah simulasi besar
    this.cb.onPhase(p);
  }

  /** WebAudio harus dibuat pada ketukan Mulai, bukan setelah animasi launch selesai. */
  primeAudio() {
    this.audio.start();
  }

  /** Mulai Time Attack pada kondisi yang dipilih; pemanggil lama tetap Normal. */
  start(condition = 'day') {
    this.raceLaunchId++;
    this.menuPreloadId++;
    this.primeAudio();
    this.endRace();
    this.setCondition(condition);
    this.newSession();
    this.setPhase('running');
  }

  /** Time Attack juga harus menunggu motor/rider terpilih: di ponsel lambat,
   * masuk trek sebelum atlas terpasang dapat menampilkan motor prosedural. */
  async prepareTimeAttack(onProgress) {
    if (this.phase !== 'menu' || this.disposed) throw new Error('Menu balapan sudah ditutup');
    ++this.menuPreloadId; // hentikan prefetch rider lain selama loading prioritas ini
    const player = findRider(this.riderId, this.classId);
    this.bike.setRider(player); // retry bila permintaan sebelumnya gagal
    onProgress?.(0, 1);
    await requireBikeAssets(this.bike, player.name);
    if (this.disposed || this.phase !== 'menu' || this.riderId !== player.id || this.classId !== player.classId) return;
    prewarmModelTextures(this.renderer, this.bike);
    await new Promise((resolve) => setTimeout(resolve, 0)); // beri browser kesempatan menampilkan progres
    onProgress?.(1, 1);
  }

  /** Siap dan masuk Time Attack hanya bila pilihan yang dimuat masih berlaku. */
  async startTimeAttack(condition = 'day') {
    if (this.phase !== 'menu' || this.disposed) return false;
    const launchId = ++this.raceLaunchId;
    const { classId, riderId, trackId } = this;
    await this.prepareTimeAttack();
    if (this.disposed || this.phase !== 'menu' || launchId !== this.raceLaunchId ||
        this.classId !== classId || this.riderId !== riderId || this.trackId !== trackId) return false;
    this.start(condition);
    return true;
  }

  /** Persiapkan SELURUH motor dan perlengkapan sebelum hitung mundur Quick Race.
   * Model hanya dibuat di belakang menu; tidak ada frame grid dengan fallback. */
  async prepareRace(onProgress) {
    if (this.phase !== 'menu' || this.disposed) throw new Error('Menu balapan sudah ditutup');
    ++this.menuPreloadId; // hentikan prefetch prioritas rendah; permintaan ini prioritas utama
    const player = findRider(this.riderId, this.classId);
    const rivals = ridersForClass(this.classId).filter((r) => r.id !== player.id).slice(0, RIVAL_COUNT);
    this.bike.setRider(player); // retry bila pemuatan pilihan menu sebelumnya gagal
    this.ensureRivals(rivals, false);
    const models = [{ model: this.bike, name: player.name }, ...this.rivals.slice(0, rivals.length)
      .map(({ model }, i) => ({ model, name: rivals[i].name }))];
    let loaded = 0;
    onProgress?.(loaded, models.length);
    await Promise.all(models.map(async ({ model, name }) => {
      await requireBikeAssets(model, name);
      onProgress?.(++loaded, models.length);
    }));
    // Aset sudah siap di CPU, tetapi TextureLoader belum mengunggah atlas ke
    // GPU sampai mesh pertama kali digambar. Cicil saat loading, satu motor
    // per task, agar grid tidak tersendat puluhan upload pada frame pertama.
    const warmed = new Set();
    for (const { model } of models) {
      if (this.disposed || this.phase !== 'menu') return;
      prewarmModelTextures(this.renderer, model, warmed);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  /**
   * Quick Race MotoGP: pemain + 4 AI nyata. Moto2/Moto3: Mario/Veda solo.
   * @param {{difficulty?:number, laps?:number, gridPos?:number}} [options] difficulty 0..100 (%)
   * @param {'day'|'wet'|'afternoon'} [condition] suasana visual balapan
   * @returns {Promise<boolean>} false jika pemain meninggalkan menu saat aset dimuat
   */
  async startRace(options = {}, condition = 'day') {
    if (this.phase !== 'menu' || this.disposed) return false;
    const launchId = ++this.raceLaunchId;
    const classId = this.classId;
    const riderId = this.riderId;
    const trackId = this.trackId;
    await this.prepareRace();
    if (this.disposed || this.phase !== 'menu' || launchId !== this.raceLaunchId ||
        this.classId !== classId || this.riderId !== riderId || this.trackId !== trackId) return false;
    this.primeAudio();
    this.endRace();
    this.setCondition(condition);
    const player = findRider(this.riderId, this.classId);
    const rivals = ridersForClass(this.classId).filter((r) => r.id !== player.id).slice(0, RIVAL_COUNT);
    this.mode = 'race';
    this.race = new Race(this.track, this.physics, { ...options, gridPos: rivals.length ? options.gridPos : 1, player, rivals, seed: (Math.random() * 1e9) | 0 });
    this.ensureRivals(rivals, true);
    this.newSession();
    this.setPhase('running');
    return true;
  }

  /** Batalkan permintaan start yang masih menunggu aset tanpa membuang cache yang
   * sudah diunduh (berguna saat pemain kembali ke menu). */
  cancelRacePreparation() {
    ++this.raceLaunchId;
    if (this.phase === 'menu') {
      this.ensureRivals([], false);
      this.preloadMenuRiders();
    }
  }

  /** Tinggalkan mode balapan: lawan disembunyikan, motor pemain kembali ke kendali penuh pemain. */
  endRace() {
    this.mode = 'timeattack';
    this.race = null;
    // Autopilot lap pendinginan memakai bantuan & transmisi sendiri: kembalikan milik pemain.
    this.physics.assist = true;
    this.physics.auto = this.autoShift ?? true;
    this.physics.draft = 0;
    this.audio.updateRival(null);
    for (const rival of this.rivals) {
      rival.model.root.visible = false;
      rival.model.setFirstPerson(false);
    }
  }

  ensureRivals(riders, visible = true) {
    while (this.rivals.length < riders.length) {
      const model = new BikeModel(riders[this.rivals.length]);
      model.root.visible = false; // loading tidak pernah muncul di studio atau grid
      model.root.traverse((o) => o.layers.enable(REFLECTION_LAYER));
      this.scene.add(model.root);
      this.rivals.push({ model, prev: {}, view: {}, fresh: true, dt: 0 });
    }
    this.rivals.forEach((rival, i) => {
      rival.model.root.visible = visible && i < riders.length;
      if (riders[i]) rival.model.setRider(riders[i]);
      // Model dipakai ulang antar balapan: jangan bawa pose/LOD sesi sebelumnya.
      rival.fresh = true;
      rival.dt = rival.replayDt = 0;
    });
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
    ++this.raceLaunchId;
    this.input.clear();
    this.audio.suspend();
    this.endRace();
    this.setCondition('day');
    this.newSession();
    this.setPhase('menu');
    this.preloadMenuRiders();
  }

  get hasReplay() {
    return this.race ? this.replay.hasRaceReplay : this.replay.hasReplay;
  }

  /** Mulai sesi dari awal: posisi (grid balapan atau titik Time Attack), lap, best lap, replay, waktu. */
  newSession() {
    this.photo = null;
    this.savedLive = null;
    this.fx.clear();
    if (this.race) {
      this.kerbHaptics.stop();
      this.race.reset();
      this.physics.auto = this.autoShift ?? true;
      this.snapshot();
    } else this.placeOnGrid();
    this.bike.resetAnimation();
    if (this.race) for (const rival of this.rivals) rival.model.resetAnimation();
    this.timer.setCondition(this.condition, this.physics.loc.s);
    this.timer.persist = !this.race;
    this.replay.reset();
    if (this.race) this.replay.startRaceRecording(this.race);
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
    if (this.phase === 'replay' || this.phase === 'menu') return false;
    if (this.race) {
      // Replay balapan baru dibuka setelah pemain finish dan seluruh klip selesai direkam.
      if (!this.race.player.finished || !this.replay.hasRaceReplay) return false;
    } else if (!this.replay.hasReplay) return false;
    this.returnPhase = this.phase;
    const p = this.physics;
    const snap = {
      loc: { ...p.loc }, prev: { ...this.prev }, acc: this.acc, camMode: this.rig.mode,
      pose: { ...this.bike.pose },
      bikeAnimation: {
        footClock: this.bike.footClock, seatOffset: this.bike.seatOffset,
        torsoRelief: this.bike.torsoRelief, gearKickT: this.bike.gearKickT,
        offFoot: { ...this.bike.offFoot },
      },
    };
    for (const k of LIVE_STATE_KEYS) snap[k] = p[k];
    this.savedLive = snap;

    this.input.clear();
    this.rig.setLook(null);
    this.audio.setClass(this.classId);
    this.audio.start();
    this.audio.resume();
    if (this.race) this.replay.startRacePlayback();
    else {
      this.replay.startPlayback();
      if (lapId) this.replay.selectLap(lapId);
    }
    this.rivals.forEach((rival) => { rival.replayDt = 0; });
    this.replayFocusDirty = true;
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
      Object.assign(this.bike, snap.bikeAnimation);
      this.acc = snap.acc;
      this.rig.mode = snap.camMode;
      this.savedLive = null;
    }
    this.rig.snap = true;
    this.rig.setLook(null);
    this.audio.setClass(this.classId);
    this.post.valid = false;
    this.input.clear();

    // Sinkronkan posisi model motor langsung ke state balap asli
    const p = this.physics;
    const a = this.acc / STEP;
    const v = this.view;
    for (const k of FIELDS) v[k] = lerp(this.prev[k], p[k], a);
    v.s = p.loc.s;
    v.speed = v.v;
    v.steer = p.steer;
    v.throttle = p.throttle;
    v.brake = p.brakeF;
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
    for (const rival of this.rivals) {
      rival.model.setFirstPerson(false);
      rival.fresh = true; // model replay akan di-snap ke fisika live saat muncul lagi
      rival.dt = rival.replayDt = 0;
    }
    this.rig.update(STEP, this.bike.presentationState, this.bike);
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
    const rp = this.replay;
    if (playing && rp.isRaceReplay && rp.activeLap && rp.time >= rp.activeLap.duration - 0.02) rp.seek(0);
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
    this.replayFocusDirty = true;
    this.post.valid = false;
  }

  /** Quick Race: pilih motor yang diikuti kamera replay. */
  setReplayFocus(index) {
    if (!this.replay.isRaceReplay) return;
    this.replay.setRaceFocus(index);
    const rider = this.replay.raceClip.riders[this.replay.focusIndex];
    this.audio.setClass(rider?.info?.classId ?? this.classId);
    this.rig.snap = true;
    this.replayFocusDirty = true;
    this.fx.clear();
    this.post.valid = false;
    this.cb.onReplayChange?.();
  }

  toggleReplayHud() {
    this.replay.hideHud = !this.replay.hideHud;
    this.cb.onReplayChange?.();
  }

  enterPhotoMode() {
    if (this.photo || (this.phase !== 'paused' && this.phase !== 'replay')) return;
    const replaying = this.phase === 'replay';
    const rp = this.replay;
    if (replaying && !rp.activeLap) return;
    this.photoScale = this.post.scale;
    if (replaying) {
      // Jika baru menggeser timeline, pasang sampel pilihan sebelum membekukan pose.
      if (rp.justCut) {
        if (rp.isRaceReplay) this.updateRaceReplay(0, true);
        else this.updateReplayBike(0, true);
      }
      this.photo = new PhotoMode(this.camera, rp);
      this.applyGraphicsQuality();
      rp.playing = false;
      if (this.condition === 'wet') {
        // Mode foto dapat mengorbit menjauhi lensa TV: bekukan satu volume hujan
        // di sekitar subjek, bukan di posisi kamera siaran yang mungkin jauh.
        this.fx.rain.reset();
        this.fx.rain.update(STEP, rp.sample);
      }
      this.updateSun(rp.sample, 2);
      if (rp.isRaceReplay) {
        this.bike.setFirstPerson(false);
        for (const rival of this.rivals) rival.model.setFirstPerson(false);
        this.wasFirst = false;
      } else if (this.wasFirst) {
        this.bike.setFirstPerson(false);
        this.wasFirst = false;
      }
    } else {
      // Jeda bisa dibuka sebelum ada satu pun lap rekaman. Gunakan pose motor
      // yang sedang terpasang di dunia, bukan sampel replay yang mungkin kosong.
      const p = this.physics;
      const sample = {
        x: this.bike.root.position.x, z: this.bike.root.position.z,
        course: p.course, lean: p.lean, brake: p.brakeF,
      };
      this.photo = new PhotoMode(this.camera, { sample, playing: false, mode: this.rig.mode, justCut: false });
      this.applyGraphicsQuality();
      this.photoWasFirst = this.bike.firstPerson;
      this.bike.setFirstPerson(false); // motor/rider tetap tampak dari kamera helm
      this.updateSun(sample, 2);
    }
    this.audio.suspend();
    this.input.clear();
    this.post.setScale(1);
    this.env.occlusion?.update(this.camera, false); // ekspor foto bisa dipanggil sebelum RAF berikutnya
    this.post.valid = false;
    this.cb.onReplayChange?.();
  }

  exitPhotoMode() {
    if (!this.photo) return;
    const resume = this.photo.resume && !document.hidden;
    this.photo = null;
    this.applyGraphicsQuality();
    if (this.phase === 'paused') {
      this.bike.setFirstPerson(Boolean(this.photoWasFirst));
      this.wasFirst = Boolean(this.photoWasFirst);
      this.photoWasFirst = false;
    }
    this.post.setScale(Math.max(this.minScale, this.photoScale));
    this.post.valid = false;
    this.last = 0;
    if (this.phase === 'replay') {
      this.replay.justCut = true; // pulihkan volume hujan ke lensa replay setelah foto
      this.setReplayPlaying(resume);
    } else this.cb.onReplayChange?.(); // buka kembali panel jeda tanpa menghidupkan balapan/audio
  }

  setPhotoPanning(enabled) {
    if (!this.photo) return;
    this.photo.setPanning(enabled);
    this.cb.onReplayChange?.();
  }

  async capturePhoto() {
    if (!this.photo) throw new Error('Mode foto tidak aktif');
    this.photo.update(0, this.camera.aspect);
    return this.post.capture(this.scene, this.photo.camera,
      this.photo.panning ? this.photo.panningStrength : 0,
      this.photo.panning ? 0 : this.photo.camera.focus);
  }

  placeOnGrid() {
    this.kerbHaptics.stop();
    this.physics.placeAt(startDistance(this.track), 0);
    this.bike.resetAnimation();
    this.snapshot();
    if (this.trajectory?.root.visible)
      this.trajectory.update(0, this.physics.loc.s, this.physics.v, this.condition, true);
  }

  /** R: kembalikan motor ke tengah lintasan di titik terdekat. Waktu lap terus berjalan. */
  resetBike() {
    const { race } = this;
    if (race && (!race.racing || race.player.finished)) return; // lampu start / sudah finish
    this.kerbHaptics.stop();
    const { s } = this.physics.loc;
    this.physics.placeAt(s, 0);
    this.bike.resetAnimation();
    this.timer.sync(this.physics.loc.s);
    this.snapshot();
    this.rig.snap = true;
    this.rig.setLook(null);
  }

  setAuto(auto) {
    this.autoShift = auto;
    // Autopilot lap pendinginan tetap otomatis; pilihan pemain dipasang lagi di sesi berikutnya.
    if (!this.race?.player.driver) this.physics.auto = auto;
  }

  setMuted(m) {
    this.audio.setMuted(m);
    this.cb.onMute(m);
  }

  action(a) {
    if (a === 'photo' && (this.phase === 'paused' || this.phase === 'replay')) {
      return this.photo ? this.exitPhotoMode() : this.enterPhotoMode();
    }
    if (this.photo) return;
    if (this.phase === 'replay') {
      const backToRace = Boolean(this.race?.player.finished) || this.returnPhase === 'running';
      if (a === 'pause') return this.exitReplay(backToRace);
      if (a === 'replayExit') return this.exitReplay(backToRace);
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
      if (!this.enterReplay()) this.cb.onReplayLocked?.(this.mode);
    } else if (a === 'reset') this.resetBike();
    else if (a === 'mute') this.setMuted(!this.audio.muted);
  }

  // ---------------------------------------------------------------- Loop
  snapshot() {
    for (const k of FIELDS) this.prev[k] = this.physics[k];
    if (this.race) {
      this.rivals.forEach((rival, i) => {
        const q = this.race.riders[i + 1]?.physics;
        if (q) for (const k of FIELDS) rival.prev[k] = q[k];
        rival.fresh = true; // pose langsung diperbarui pada frame berikutnya
      });
    }
    this.acc = 0;
  }

  simulate(dt) {
    this.acc += dt;
    const p = this.physics;
    const { race } = this;
    while (this.acc >= STEP) {
      for (const k of FIELDS) this.prev[k] = p[k];
      if (race) {
        for (let i = 0; i < this.rivals.length; i++) {
          const q = race.riders[i + 1]?.physics;
          if (q) for (const k of FIELDS) this.rivals[i].prev[k] = q[k];
        }
        // Race melangkahkan semua motor: pemain (input diabaikan selama lampu start dan
        // setelah finish) serta AI, lalu kontak antar-motor dan slipstream.
        race.step(STEP, this.input.read());
        if (race.state === 'racing') this.replay.recordRaceStep(race);
      } else p.step(STEP, this.input.read());
      const ev = this.timer.update(STEP, p.loc.s);
      if (race) {
        if (ev) this.cb.onLap(ev);
      } else if (ev) {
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
    if (race) {
      for (const e of race.events) {
        this.replay.markRaceEvent(e, race.clock, race);
        if (e.type === 'go') this.cb.onRace?.({ type: 'go' });
        else if (e.type === 'finish' && e.rider.isPlayer) {
          this.input.clear();
          this.rig.setLook(null);
          this.cb.onRace?.({ type: 'finish', position: e.position });
        }
      }
      race.events.length = 0;
      if (race.done && !this.replay.hasRaceReplay) {
        this.replay.finishRaceRecording(race);
        this.cb.onReplayChange?.();
      }
      this.rivals.forEach((rival, i) => {
        const r = race.riders[i + 1];
        if (r?.shift) {
          rival.model.gearShift(r.shift);
          r.shift = 0;
        }
      });
    }
    let shift = null;
    for (const e of p.events) {
      this.audio.event(e);
      if (e.type === 'up' || e.type === 'down') shift = e;
    }
    if (shift) this.bike.gearShift(shift.type === 'up' ? 1 : -1);
    p.events.length = 0;
  }

  replayModelFor(index) {
    return index <= 0 ? this.bike : this.rivals[index - 1]?.model ?? this.bike;
  }

  /** Fokus dipasang sebelum kamera (gyro/helmet memakai socket motor); AI lain
   * dipasang sesudahnya agar LOD dan visibilitas memakai bidikan TV/heli terbaru. */
  updateRaceReplay(dt, force = false, pass = 'all', cameraCut = false) {
    const rp = this.replay;
    const cam = this.camera.position;
    const fwd = this.camera.getWorldDirection(R1);
    if (pass !== 'others') this.frameNo = (this.frameNo ?? 0) + 1;
    for (let i = 0; i < rp.samples.length; i++) {
      if ((pass === 'focus' && i !== rp.focusIndex) || (pass === 'others' && i === rp.focusIndex)) continue;
      const model = this.replayModelFor(i);
      const smp = rp.samples[i];
      const { root } = model;
      const dx = smp.x - cam.x;
      const dz = smp.z - cam.z;
      const dist = Math.hypot(dx, dz);
      const ahead = dx * fwd.x + dz * fwd.z;
      const focus = i === rp.focusIndex;
      const rival = i > 0 ? this.rivals[i - 1] : null;
      const wasVisible = root.visible;
      root.visible = force || focus || dist < 30 || (dist < 450 && ahead > -4);
      if (!root.visible) {
        if (rival) rival.replayDt = 0;
        continue;
      }
      root.position.set(smp.x, 0, smp.z);
      root.rotation.y = smp.course - smp.slip;
      if (model.root.userData.replayGear !== smp.gear) {
        if (model.root.userData.replayGear !== undefined && !force) model.gearShift(smp.gear > model.root.userData.replayGear ? 1 : -1);
        model.root.userData.replayGear = smp.gear;
      }
      const fresh = force || cameraCut || !wasVisible || Boolean(rival?.fresh);
      model.groundY = THREE.MathUtils.damp(model.groundY, surfaceHeight(smp.surface), 25, fresh ? 1 : dt);
      const every = focus ? 1 : replayPoseInterval(this.camera, smp, dist, ahead);
      if (rival) rival.replayDt = fresh ? 0 : (rival.replayDt ?? 0) + dt;
      if (!fresh && (this.frameNo + i) % every !== 0) {
        // Sama dengan balapan live: frame yang melewatkan IK detail masih
        // membawa lean/suspensi fisika tiap refresh di kamera replay.
        model.syncRoll(smp, dt);
        continue;
      }
      if (rival) rival.fresh = false;
      // Model yang muncul kembali atau dipilih lewat seek/cut HARUS langsung
      // cocok dengan sampel baru; dt=1 sebelumnya meninggalkan transisi/IK
      // dari detik lain. Pose AI dalam bidikan tetap diperbarui setiap frame.
      model.update(fresh ? 0 : rival ? Math.min(rival.replayDt, 0.15) : dt, smp, fresh);
      if (rival) rival.replayDt = 0;
    }
  }

  updateReplayBike(dt, snap = false) {
    const s = this.replay.sample;
    const { root } = this.bike;
    root.position.set(s.x, 0, s.z);
    root.rotation.y = s.course - s.slip;
    this.bike.groundY = THREE.MathUtils.damp(this.bike.groundY, surfaceHeight(s.surface), 25, snap ? 1 : dt);
    this.bike.update(dt, s, snap);
  }

  /** Jangan jalankan query GPU: hanya saat kualitas turun di mobile, dan
   * jangan cull siluet dari kamera utama untuk refleksi basah atau foto. */
  updateEnvironmentOcclusion(camera) {
    this.env.occlusion?.update(camera,
      this.mobileLandscape && this.qualityTier > 0 && !this.photo && this.phase !== 'menu' &&
      this.condition !== 'wet');
  }

  frame(now) {
    const raw = this.last ? (now - this.last) / 1000 : STEP;
    this.last = now;
    const dt = clamp(raw, 0, 0.1);

    if (this.photo) {
      // Hanya kamera/efek foto berubah; pose, waktu, dan audio tetap beku.
      if (this.photo.update(dt, this.camera.aspect)) {
        const { camera } = this.photo;
        this.updateEnvironmentOcclusion(camera);
        this.post.render(this.scene, camera, dt, 0,
          this.photo.panning ? 0 : camera.focus,
          this.photo.panning ? this.photo.panningStrength : 0);
        this.cb.onHud(this);
      }
      return;
    }

    if (this.phase === 'replay') {
      const rp = this.replay;
      const wasPlaying = rp.playing;
      if (rp.playing) this.adaptQuality(raw);
      const shiftEv = rp.stepPlayback(dt);
      if (wasPlaying && !rp.playing) {
        this.audio.suspend();
        this.cb.onReplayChange?.();
      }
      const s = rp.sample;
      const playbackDt = rp.playing ? dt * rp.speed : 0;
      const raceReplay = rp.isRaceReplay;
      const focusIndex = raceReplay ? rp.focusIndex : 0;
      const focusModel = raceReplay ? this.replayModelFor(focusIndex) : this.bike;
      if (shiftEv) {
        this.audio.event(shiftEv);
        if (shiftEv.type === 'up' || shiftEv.type === 'down') focusModel.gearShift(shiftEv.type === 'up' ? 1 : -1);
      }
      const force = Boolean(this.replayFocusDirty || rp.justCut);
      if (raceReplay) {
        if (playbackDt || force) this.updateRaceReplay(playbackDt, force, 'focus');
      } else if (playbackDt || force) this.updateReplayBike(force ? 0 : playbackDt, force);
      this.replayFocusDirty = false;
      const first = rp.mode === 'first';
      if (raceReplay) {
        for (let i = 0; i < rp.samples.length; i++) {
          const model = this.replayModelFor(i);
          const want = first && i === focusIndex;
          if (model.firstPerson !== want) model.setFirstPerson(want);
        }
        this.wasFirst = first && focusIndex === 0;
      } else if (first !== this.wasFirst) {
        this.bike.setFirstPerson(first);
        this.wasFirst = first;
      }
      const { cut } = rp.updateCamera(playbackDt, this.camera, this.rig, focusModel, this.mobileLandscape);
      if (raceReplay && (playbackDt || force || cut)) {
        this.updateRaceReplay(playbackDt, force, 'others', cut);
      }
      // Hujan replay mengisi volume kamera yang BARU, bukan posisi motor atau kamera
      // pada frame sebelumnya. Semprotan ban tetap berasal dari tiap roda.
      if (raceReplay && this.condition === 'wet' && playbackDt > 0) {
        for (let i = 1; i < rp.samples.length; i++) {
          const sample = rp.samples[i];
          if (!this.replayModelFor(i).root.visible || Math.hypot(sample.x - this.camera.position.x, sample.z - this.camera.position.z) > 95) continue;
          this.fx.emitRivalWater(playbackDt, sample, Math.floor(sample.s / this.track.ds) % this.track.N, i - 1);
        }
      }
      this.fx.update(playbackDt, s, Math.floor(s.s / this.track.ds) % this.track.N, this.camera, cut);
      const ext = rp.mode === 'tv' || rp.mode === 'heli' || rp.mode === 'dolly';
      this.updateSun(s, ext ? 4 : 14);
      if (rp.playing) {
        const kerb = this.kerbContact.read(focusModel, s);
        this.audio.update(s, {
          doppler: rp.audioMod.doppler,
          gain: rp.audioMod.gain,
          external: ext,
          kerb: kerb.active,
        });
      }
      if (cut || this.wasPhase !== 'replay') this.post.valid = false;
      this.wasPhase = 'replay';
      const blur = playbackDt && !cut && !this.mobileLandscape && rp.mode !== 'dolly'
        ? clamp((s.v * rp.speed - 12) / 45, 0, 1) : 0;
      // Replay hanya merekam motor/kamera; penanda lintasan tidak ikut dirender maupun dihitung.
      this.updateEnvironmentOcclusion(this.camera);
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
    v.s = p.loc.s; // hint proyeksi chase cam di dekat wall; replay sudah menyimpan s
    v.speed = v.v;
    v.steer = p.steer;
    v.throttle = p.throttle;
    v.brake = p.brakeF;
    v.legSide = p.legSide;
    v.surface = p.surface;
    v.slide = p.rearSlide;

    if (this.phase === 'menu') {
      this.menuClock += dt;
      this.applyMenuStage(true);
      this.bike.presenting = true;
      const { root } = this.bike;
      root.position.set(v.x, 0, v.z);
      root.rotation.y = v.course;
      this.bike.groundY = 0;
      this.bike.update(dt, v);
      this.rig.podium(dt, v);
      this.updateSun(v, 1.4);
      this.post.render(this.scene, this.camera, dt, 0);
      this.cb.onHud(this);
      return;
    }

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
        this.rig.update(dt, this.bike.presentationState, this.bike);
      } else {
        this.rig.setLook(null);
        this.rig.showcase(dt, v);
      }
      this.updateSun(v, running ? 16 : 0);
      if (this.race) this.updateRivals(dt, a);
      this.updateStartLamp();
    }
    if (running) {
      const kerb = this.kerbContact.read(this.bike, p);
      this.kerbHaptics.update(kerb.active, p.v, dt);
      this.audio.update(p, { kerb: kerb.active });
      if (this.race) this.updateRivalAudio();
    }
    // Zona rem dihitung ulang hanya ketika sesi berjalan; menu/jeda tanpa kerja CPU.
    if (running) this.trajectory?.update(dt, v.s, v.speed, this.condition);
    // Motion blur menutupi detail pada layar ponsel yang kecil; replay mobile
    // juga sudah mematikannya, sekaligus membebaskan GPU untuk resolusi 3D.
    const blur = running && !this.mobileLandscape ? clamp((v.v - 12) / 45, 0, 1) : 0;
    if (this.wasPhase !== this.phase) this.post.valid = false;
    this.wasPhase = this.phase;
    this.updateEnvironmentOcclusion(this.camera);
    this.post.render(this.scene, this.camera, dt, blur);
    this.cb.onHud(this);
  }

  /** Suara mesin lawan terdekat: makin dekat makin keras, nadanya bergeser saat saling mendahului. */
  updateRivalAudio() {
    const p = this.physics;
    let near = null;
    let dist = 60;
    for (let i = 1; i < this.race.riders.length; i++) {
      const q = this.race.riders[i].physics;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < dist) {
        dist = d;
        near = q;
      }
    }
    if (!near) return this.audio.updateRival(null);
    // Laju menjauh = selisih kecepatan diproyeksikan ke garis penghubung kedua motor.
    const inv = 1 / Math.max(dist, 0.5);
    const away =
      (Math.sin(near.course) * near.v - Math.sin(p.course) * p.v) * (near.x - p.x) * inv +
      (Math.cos(near.course) * near.v - Math.cos(p.course) * p.v) * (near.z - p.z) * inv;
    this.audio.updateRival(near, dist, -away);
  }

  /** Lampu gantry start ikut prosedur start: merah makin terang saat hitung mundur, lalu hijau. */
  updateStartLamp() {
    const lamp = this.env.startLamp;
    const lights = this.race?.state === 'countdown' ? this.race.lights : -1;
    if (!lamp || lights === this.lampState) return;
    this.lampState = lights;
    lamp.emissive.setHex(lights < 0 ? 0x20e070 : 0xff1a0a);
    lamp.emissiveIntensity = lights < 0 ? 1.6 : lights ? 0.5 + 0.4 * lights : 0.02;
  }

  /** Pasang model motor AI pada keadaan fisikanya (diinterpolasi seperti motor pemain). */
  updateRivals(dt, a) {
    const cam = this.camera.position;
    const fwd = this.camera.getWorldDirection(R1);
    this.frameNo = (this.frameNo ?? 0) + 1;
    for (let i = 0; i < this.rivals.length; i++) {
      const rival = this.rivals[i];
      const q = this.race.riders[i + 1]?.physics;
      const { root } = rival.model;
      if (!q) {
        root.visible = false;
        continue;
      }
      const wasVisible = root.visible;
      const v = rival.view;
      for (const k of FIELDS) v[k] = lerp(rival.prev[k], q[k], a);
      const dx = v.x - cam.x;
      const dz = v.z - cam.z;
      const dist = Math.hypot(dx, dz);
      // Mesh motor tidak di-frustum-cull (skinned), jadi yang jauh di belakang kamera atau
      // terlalu jauh disembunyikan di sini supaya tidak ikut digambar & masuk peta bayangan.
      const ahead = dx * fwd.x + dz * fwd.z; // < 0 = di belakang bidang kamera
      root.visible = dist < 30 || (dist < 450 && ahead > -4);
      if (!root.visible) continue;
      if (this.condition === 'wet' && this.phase === 'running' && dist < 95) {
        this.fx.emitRivalWater(dt, { ...v, speed: v.v, throttle: q.throttle, brake: q.brakeF,
          brakeR: q.brakeR, wheelspin: q.wheelspin }, q.loc.i, i);
      }
      root.position.set(v.x, 0, v.z);
      root.rotation.y = v.course - v.slip;
      // Pose pembalap (IK + kontak tangki/jok) adalah bagian termahal: ±1 ms per motor.
      // Posisi & arah di atas selalu diperbarui tiap frame; pose hanya penuh untuk motor yang
      // sedang bertarung di dekat pemain. Motor lain bergiliran (indeks menggeser jadwalnya),
      // sehingga biaya per frame tidak menumpuk saat rombongan rapat, mis. di grid start.
      const fresh = rival.fresh || !wasVisible;
      rival.dt = fresh ? 0 : rival.dt + dt;
      // Motor di belakang kamera tetap ada (bayangan, dan siap muncul saat menyusul atau saat
      // pemain menoleh), tetapi posenya tidak perlu halus.
      const every = v.v < 1 || ahead < -0.5 ? 4 : dist < 16 ? 1 : dist < 60 ? 2 : dist < 160 ? 3 : 5;
      if (!fresh && (this.frameNo + i) % every !== 0) {
        // IK rider/atlas mahal, tetapi seluruh motor tidak boleh rebah hanya
        // pada frame ke-2/ke-4. Pakai lean dan suspensi fisika terinterpolasi
        // di setiap refresh walau pembaruan pose detail dilewati.
        rival.model.syncRoll(v);
        continue;
      }
      rival.fresh = false;
      v.speed = v.v;
      v.steer = q.steer;
      v.throttle = q.throttle;
      v.brake = q.brakeF;
      v.legSide = q.legSide;
      v.surface = q.surface;
      v.slide = q.rearSlide;
      rival.model.groundY = surfaceHeight(q.surface);
      rival.model.update(fresh ? 0 : rival.dt, v, fresh);
      rival.dt = 0;
    }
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
    const right = R1.crossVectors(UP, this.sunDirection).normalize();
    const up = R2.crossVectors(this.sunDirection, right);
    const px = Math.round((x * right.x + z * right.z) / texel) * texel;
    const py = Math.round((x * up.x + z * up.z) / texel) * texel;
    const pz = x * this.sunDirection.x + z * this.sunDirection.z;
    const t = this.sun.target.position;
    t.set(0, 0, 0).addScaledVector(right, px).addScaledVector(up, py).addScaledVector(this.sunDirection, pz);
    this.sun.position.copy(t).addScaledVector(this.sunDirection, 120);
  }

  /** Adaptasi berdasarkan frame pacing; kontrol, fisika, dan HUD tetap tiap frame. */
  adaptQuality(raw) {
    const change = this.framePacer.sample(raw);
    if (!change) return;
    const next = nextFrameQuality(change, this.post.scale, this.minScale, this.qualityTier, this.mobileLandscape);
    if (next.scale !== this.post.scale) this.post.setScale(next.scale);
    if (next.tier !== this.qualityTier) {
      // Setelah batas resolusi tercapai (High ponsel minimal 1,5x CSS),
      // hemat MSAA/bayangan lalu pantulan. Hujan, AI, dan input tetap aktif.
      this.qualityTier = next.tier;
      this.applyGraphicsQuality();
    }
  }

  dispose() {
    this.disposed = true;
    ++this.menuPreloadId;
    ++this.raceLaunchId;
    this.kerbHaptics.stop();
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('beforeunload', this.onUnload);
    document.removeEventListener('visibilitychange', this.onHide);
    document.removeEventListener('fullscreenchange', this.onFs);
    document.removeEventListener('webkitfullscreenchange', this.onFs);
    this.input.dispose();
    this.audio.dispose();
    for (const model of [this.bike, ...this.rivals.map((rival) => rival.model)]) {
      model.disposed = true;
      model.clearCachedAssets();
      model.paint.dispose();
    }
    this.post.dispose();
    this.fx.dispose();
    this.trajectory?.dispose();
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
const MENU_BACKDROP = new THREE.Color(0x10141c);

/** Lantai dan backdrop studio untuk menu, terpisah dari dunia balapan. */
function buildMenuStudio() {
  const studio = new THREE.Group();
  studio.name = 'MenuStudio';
  studio.visible = false;

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(10, 72),
    new THREE.MeshStandardMaterial({ color: 0x171b24, roughness: 0.94, metalness: 0.04 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  floor.receiveShadow = true;

  const { center, rider } = MENU_STAGE;

  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 9),
    new THREE.MeshStandardMaterial({ color: 0x0d1118, roughness: 1, metalness: 0 }),
  );
  wall.position.set(center.x, 3.6, -5.4);

  const key = new THREE.SpotLight(0xfff4ea, 22, 16, 0.6, 0.45, 1);
  key.position.set(center.x - 1.4, 4.4, 4.2);
  key.target.position.set(center.x, 0.9, center.z);
  const fill = new THREE.DirectionalLight(0x8eb4ff, 0.6);
  fill.position.set(center.x + 3.4, 2.2, 2.6);
  // Cahaya tepi dari belakang memisahkan siluet rider dari latar gelap.
  const rim = new THREE.SpotLight(0xffc7ae, 9, 9, 0.34, 0.8, 1);
  rim.position.set(rider.x + 1.35, 3.1, -1.9);
  rim.target.position.set(rider.x, 1.25, rider.z);

  studio.add(floor, wall, key, key.target, fill, rim, rim.target);
  return studio;
}
