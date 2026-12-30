import * as THREE from 'three';
import { DOLLY_RATE, dollyDistance, frameSubject, orbitCamera, riderFocus } from './photoMode.js';
import { keepRiderVisible } from './tvDirector.js';

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

/**
 * Urutan kolom sampel rekaman (27 float per sampel pada 60 Hz):
 *  0:t  1:x  2:z  3:course  4:slip  5:v  6:lean  7:steer
 *  8:throttle  9:brakeF  10:brakeR  11:suspF  12:suspR  13:wheelie
 *  14:wheelF  15:wheelR  16:discHeat  17:rpm  18:gear  19:surface
 *  20:latAccel  21:wheelspin  22:s  23:accel  24:yawRate  25:legWave  26:legSide
 *  27:rearSlide (selip ban belakang saat hard braking)
 */
export const REPLAY_STRIDE = 28;
const STRIDE = REPLAY_STRIDE;
const MAX_SECONDS_PER_LAP = 360; // kapasitas aman hingga 6 menit per lap pada 60 Hz
const MAX_SAMPLES = 60 * MAX_SECONDS_PER_LAP;
const MAX_STORED_LAPS = 6;

export const REPLAY_MODES = [
  { id: 'tv', label: 'TV Broadcast' },
  { id: 'heli', label: 'Heli TV' },
  { id: 'gyro', label: 'Gyro Onboard' },
  { id: 'chase', label: 'Chase Cam' },
  { id: 'first', label: 'Helmet Cam' },
  { id: 'dolly', label: 'Dolly Zoom' },
];

function arcDelta(a, b, length) {
  let d = (b - a) % length;
  if (d > length * 0.5) d -= length;
  else if (d < -length * 0.5) d += length;
  return d;
}

/** Apakah motor di racing line pada jarak `s` terlihat dari kamera, tidak tertutup pembatas. */
function clearView(track, cam, s) {
  const { N, ds, sides, px, pz, tx, tz, line, pit } = track;
  const target = track.pose(s, line[((Math.floor(s / ds) % N) + N) % N]);
  const dx = target.x - cam.x;
  const dz = target.z - cam.z;
  const dist = Math.hypot(dx, dz);
  const steps = Math.ceil(dist / 2.5);
  for (let k = 1; k < steps; k++) {
    const f = k / steps;
    if (dist * f < 3) continue;
    const x = cam.x + dx * f;
    const z = cam.z + dz * f;
    // Titik garis tengah terdekat di sekitar posisi sinar (jarak tak dibungkus, aman di garis start).
    const guess = Math.round((cam.s + (s - cam.s) * f) / ds);
    let best = Infinity;
    let i = 0;
    for (let j = guess - 30; j <= guess + 30; j++) {
      const n = ((j % N) + N) % N;
      const q = (x - px[n]) ** 2 + (z - pz[n]) ** 2;
      if (q < best) {
        best = q;
        i = n;
      }
    }
    const d = -(x - px[i]) * tz[i] + (z - pz[i]) * tx[i];
    const side = sides[d >= 0 ? 1 : 0];
    const beyond = Math.abs(d) - side.wall[i];
    const height = cam.y + (0.75 - cam.y) * f;
    // Papan pembatas 1,1 m; jauh di luar pembatas ada pepohonan.
    if (beyond > -0.1 && ((side.visible[i] && height < 1.3) || beyond > 4)) return false;
    if (pit && pit.wall[i] && Math.abs(d + 11.1) < 0.45 && height < 1.3) return false;
  }
  return true;
}

/** Panjang lintasan (m) sebelum (-1) / sesudah (+1) kamera yang terus terlihat tanpa halangan. */
function sightRange(track, cam, direction, max) {
  let reach = 0;
  while (reach < max && clearView(track, cam, cam.s + direction * (reach + 8))) reach += 8;
  return reach;
}

/**
 * Susun posisi kamera TV siaran balap di sepanjang sirkuit:
 * - Low-angle kerb cam di bagian dalam apex tikungan
 * - Tower/crane panning cam di sisi luar tikungan
 * - Telephoto panning cam di sepanjang trek lurus
 */
function buildTvCameras(track) {
  const { N, ds, length, sides, corners, straights, pit } = track;
  const cams = [];
  const arcDist = (a, b) => Math.abs(arcDelta(a, b, length));

  // Lokasi gantry agar kamera menara tidak terhalang palang gantry
  const gantries = [0];
  const farStraight = straights.filter((r) => arcDist(r.mid, 0) > 400).sort((a, b) => b.len - a.len)[0];
  if (farStraight) gantries.push(farStraight.mid);

  const avoidGantry = (s) => {
    let cur = ((s % length) + length) % length;
    for (const gs of gantries) {
      const d = arcDelta(gs, cur, length);
      if (Math.abs(d) < 34) {
        cur = ((gs + (d >= 0 ? 36 : -36)) % length + length) % length;
      }
    }
    return cur;
  };

  const addCam = (s, d, y, kind, fovBias = 1) => {
    const sw = ((s % length) + length) % length;
    const pose = track.pose(sw, d);
    cams.push({ s: sw, x: pose.x, y, z: pose.z, d, kind, fovBias });
  };

  // 1. Kamera pada setiap tikungan
  corners.forEach((c, idx) => {
    const spanSteps = (c.end - c.start + N) % N;
    const cornerLen = spanSteps * ds;
    const outSideIdx = c.dir > 0 ? 0 : 1; // k>0 belok kanan -> sisi luar di kiri (side 0, d<0)
    const inSideIdx = c.dir > 0 ? 1 : 0;
    const sdOut = sides[outSideIdx];
    const sdIn = sides[inSideIdx];

    // Bergantian antara kamera rendah apex (dramatis kemiringan motor) & kamera menara luar
    if (idx % 2 === 1 || cornerLen > 85) {
      const iApex = c.apex;
      const dIn = sdIn.dir * Math.min(sdIn.wall[iApex] - 1.4, 7 + sdIn.kerb[iApex] + 1.85);
      addCam(iApex * ds, dIn, 0.78, 'APEX CAM', 1.15);
    }

    const focusIdx = (c.start + Math.round(spanSteps * 0.62)) % N;
    const sOut = avoidGantry(focusIdx * ds);
    const iOut = Math.floor(sOut / ds) % N;
    const minOff = 7 + sdOut.kerb[iOut] + Math.min(sdOut.runoff[iOut], 11.5) + 2.4;
    let off = Math.min(sdOut.wall[iOut] - 1.8, Math.max(13.5, minOff));
    if (pit && outSideIdx === 0 && pit.active[iOut]) {
      off = Math.max(off, Math.abs(pit.out[iOut]) + 1.5);
    }
    addCam(sOut, sdOut.dir * off, idx % 3 === 0 ? 4.6 : 3.5, 'TOWER CAM', 0.92);
  });

  // 2. Kamera panning di ruas lurus panjang agar tidak ada celah jauh tanpa kamera
  cams.sort((a, b) => a.s - b.s);
  if (cams.length > 0) {
    const extras = [];
    for (let i = 0; i < cams.length; i++) {
      const a = cams[i];
      const b = cams[(i + 1) % cams.length];
      // Hanya pasangan terakhir -> pertama yang melewati garis start. Dua kamera di s yang
      // sama (apex & tower satu tikungan) bercelah 0, bukan satu lap penuh: dulu ini
      // menebar puluhan kamera kembar di seluruh sirkuit (adegan terlihat dobel).
      const gap = b.s - a.s + (i === cams.length - 1 ? length : 0);
      if (gap > 225) {
        const count = Math.floor(gap / 185);
        for (let q = 1; q <= count; q++) {
          const s = avoidGantry(a.s + (gap * q) / (count + 1));
          const k = Math.floor(s / ds) % N;
          let d;
          let y;
          // Selang-seling kamera tinggi-lebar dan rendah-tele agar shot lurusan tidak seragam.
          const high = extras.length % 2 === 1;
          if (pit && pit.wall[k] && q % 2 === 1) {
            // Kamera di atas menara pitwall menghadap trek lurus utama
            d = -11.1;
            y = 3.6;
          } else {
            // Pilih sisi dalam tikungan berikutnya supaya tidak terhalang papan jarak pengereman (50-200m)
            const nextCorner = corners.find((cn) => cn.start * ds > s) ?? corners[0];
            const sideIdx = nextCorner.dir > 0 ? 1 : 0;
            const sd = sides[sideIdx];
            const off = Math.min(sd.wall[k] - 1.6, 11.4);
            d = sd.dir * off;
            y = high ? 5.6 : 3.1;
          }
          const pose = track.pose(s, d);
          extras.push({ s, x: pose.x, y, z: pose.z, d, kind: 'STRAIGHT TV', fovBias: high ? 1.12 : 0.82 });
        }
      }
    }
    cams.push(...extras);
    cams.sort((a, b) => a.s - b.s);
  }

  for (const cam of cams) {
    cam.sightBack = sightRange(track, cam, -1, 240);
    cam.sightAhead = sightRange(track, cam, 1, 160);
  }
  return cams;
}

const TV_MIN_SHOT = 1.9; // detik; cut lebih rapat dari ini terasa terburu-buru
const TV_TAIL = 0.55; // detik kamera masih mengikuti motor setelah lewat
const TV_CHOICE = 0.9; // jendela memilih kamera paling bervariasi di antara kandidat

/**
 * Daftar cut kamera TV untuk satu lap, disusun dari data rekaman (posisi motor di "masa
 * depan" sudah diketahui): urut sepanjang lintasan, tiap kamera paling banyak sekali per lap,
 * tiap shot minimal TV_MIN_SHOT, cut setelah motor melewati kamera dan kamera berikutnya
 * sudah bisa melihatnya. Deterministik: pause, seek, dan 0,5x/2x memberi potongan sama.
 */
export function buildTvEdit(lap, cams, length) {
  const { data, count } = lap;
  // Jarak tempuh maju per sampel (tidak turun bila motor mundur atau di-reset).
  const travelled = new Float32Array(count);
  let prevS = data[22];
  let position = prevS > length / 2 ? prevS - length : prevS;
  let furthest = position;
  for (let k = 0; k < count; k++) {
    const s = data[k * STRIDE + 22];
    position += arcDelta(prevS, s, length);
    prevS = s;
    furthest = Math.max(furthest, position);
    travelled[k] = furthest;
  }
  const timeAt = (distance) => {
    if (travelled[count - 1] < distance) return Infinity;
    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (travelled[mid] < distance) lo = mid + 1;
      else hi = mid;
    }
    return data[lo * STRIDE];
  };
  // Satu lintasan kamera per lap yang ada di rekaman. Tanpa ini replay balapan hanya
  // berpindah kamera di lap 1, lalu kamera tertinggal di balik pembatas.
  const firstLap = Math.floor(travelled[0] / length);
  const lastLap = Math.floor(travelled[count - 1] / length);
  const list = [];
  cams.forEach((cam, index) => {
    for (let n = firstLap; n <= lastLap; n++) {
      const at = cam.s + n * length;
      if (at < travelled[0] - (cam.sightAhead ?? 160)) continue;
      const pass = timeAt(at) + TV_TAIL;
      if (!Number.isFinite(pass)) continue;
      list.push({
        index,
        cam,
        pass,
        seeFrom: timeAt(at - (cam.sightBack ?? 240)),
        seeTo: timeAt(at + (cam.sightAhead ?? 160)),
      });
    }
  });
  list.sort((a, b) => a.pass - b.pass);
  if (!list.length) return [{ from: 0, cam: 0 }];

  // Utamakan kamera sebelumnya masih melihat motor saat cut, lalu kamera tikungan,
  // lalu jenis & sisi yang berbeda dari shot sebelumnya.
  const score = (next, cut, current) =>
    (cut <= current.seeTo ? 4 : 0) +
    (next.cam.kind === 'STRAIGHT TV' ? 0 : 2) +
    (next.cam.kind !== current.cam.kind ? 1 : 0) +
    (Math.sign(next.cam.d) !== Math.sign(current.cam.d) ? 0.5 : 0);

  let current = list.find((c) => c.pass >= TV_MIN_SHOT && c.seeFrom <= 0) ?? list.find((c) => c.pass >= TV_MIN_SHOT) ?? list.at(-1);
  let start = 0;
  const shots = [];
  for (let i = list.indexOf(current) + 1; i < list.length; ) {
    const options = [];
    for (let j = i; j < list.length; j++) {
      const cut = Math.max(start + TV_MIN_SHOT, current.pass, list[j].seeFrom);
      // Kamera baru harus sempat melihat motor mendekat, dan masih ada sisa lap untuknya.
      if (cut <= list[j].pass - 0.4 && cut < lap.duration - 0.8) options.push({ j, cut });
    }
    if (!options.length) break;
    const earliest = Math.min(...options.map((o) => o.cut));
    let pick = null;
    let best = -Infinity;
    for (const { j, cut } of options) {
      if (cut > earliest + TV_CHOICE) continue;
      const value = score(list[j], cut, current);
      if (value > best) {
        best = value;
        pick = { j, cut };
      }
    }
    shots.push({ from: start, cam: current.index });
    start = pick.cut;
    current = list[pick.j];
    i = pick.j + 1;
  }
  shots.push({ from: start, cam: current.index });
  // Jangan akhiri lap dengan shot super pendek: pertahankan kamera sebelumnya sampai finish.
  if (shots.length > 1 && lap.duration - shots[shots.length - 1].from < TV_MIN_SHOT) shots.pop();
  return shots;
}

export function writeReplaySample(b, o, physics, t) {
  b[o] = t;
  b[o + 1] = physics.x;
  b[o + 2] = physics.z;
  b[o + 3] = physics.course;
  b[o + 4] = physics.slip;
  b[o + 5] = physics.v;
  b[o + 6] = physics.lean;
  b[o + 7] = physics.steer;
  b[o + 8] = physics.throttle;
  b[o + 9] = physics.brakeF;
  b[o + 10] = physics.brakeR;
  b[o + 11] = physics.suspF;
  b[o + 12] = physics.suspR;
  b[o + 13] = physics.wheelie;
  b[o + 14] = physics.wheelF;
  b[o + 15] = physics.wheelR;
  b[o + 16] = physics.discHeat;
  b[o + 17] = physics.rpm;
  b[o + 18] = physics.gear;
  b[o + 19] = physics.surface;
  b[o + 20] = physics.latAccel;
  b[o + 21] = physics.wheelspin;
  b[o + 22] = physics.loc.s;
  b[o + 23] = physics.accel;
  b[o + 24] = physics.yawRate;
  b[o + 25] = physics.legWave || 0;
  b[o + 26] = physics.legSide || 0;
  b[o + 27] = physics.rearSlide || 0;
}

export function createReplaySample() {
  return {
    t: 0, x: 0, z: 0, course: 0, slip: 0, v: 0, speed: 0, lean: 0, steer: 0,
    throttle: 0, brake: 0, brakeF: 0, brakeR: 0, suspF: 0, suspR: 0, wheelie: 0,
    wheelF: 0, wheelR: 0, disc: 0, discHeat: 0, rpm: 4200, gear: 1, surface: 0,
    slide: 0, latAccel: 0, wheelspin: 0, s: 0, accel: 0, yawRate: 0, legWave: 0,
    legSide: 0, loc: { s: 0 }, prog: 0,
  };
}

/** Posisi motor pada waktu `t` dari rekaman satu lap / satu motor. */
function recordedPosition({ data, count }, t) {
  let lo = 0;
  let hi = count - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (data[mid * STRIDE] <= t) lo = mid;
    else hi = mid;
  }
  const a = lo * STRIDE;
  const b = hi * STRIDE;
  const alpha = data[b] > data[a] ? clamp((t - data[a]) / (data[b] - data[a]), 0, 1) : 0;
  return { x: lerp(data[a + 1], data[b + 1], alpha), z: lerp(data[a + 2], data[b + 2], alpha) };
}

export class ReplaySystem {
  constructor(track) {
    this.sight = null; // Sightline sirkuit (dipasang Game); null = tanpa pemeriksaan pandangan
    this.setTrack(track);
  }

  setTrack(track) {
    this.track = track;
    this.tvCams = buildTvCameras(track);
    this.workBuf = new Float32Array(MAX_SAMPLES * STRIDE);
    this.reset();
  }

  reset() {
    this.recording = false;
    this.recCount = 0;
    this.recTick = 0;
    this.recLapNum = 1;
    this.laps = [];
    this.bestLapEntry = null;

    // State pemutaran
    this.activeLap = null;
    this.time = 0;
    this.playing = true;
    this.speed = 1;
    this.mode = 'tv';
    this.hideHud = false;
    this.camIndex = -1;
    this.shotIndex = -1;
    this.viewKind = null;
    this.crane = 0;
    this.lead = 0.35;
    this.prevGear = 1;
    this.justCut = true;

    this.aimPos = new THREE.Vector3();
    this.heliPos = new THREE.Vector3();
    this.heliTarget = new THREE.Vector3();
    this.gyroPos = new THREE.Vector3();
    this.gyroLook = new THREE.Vector3();
    this.fov = 40;
    this.heliOrbit = 0.35;
    this.heliYaw = 0;

    this.sample = createReplaySample();
    this.samples = [this.sample];
    this.focusIndex = 0;
    this.audioMod = { doppler: 1, gain: 1 };
  }

  get hasReplay() {
    return this.laps.length > 0;
  }

  get isRaceReplay() {
    return this.activeLap?.kind === 'race';
  }

  get hasRaceReplay() {
    return false;
  }

  get raceOrder() {
    return [];
  }

  startLap(lapNum) {
    this.recording = true;
    this.recCount = 0;
    this.recTick = 0;
    this.recLapNum = lapNum;
  }

  recordStep(physics, lapTime, force = false) {
    if (!this.recording) return;
    // Dipanggil tiap langkah fisika (120 Hz); simpan tiap langkah kedua = 60 Hz.
    if (!force && this.recTick++ % 2 !== 0) return;
    if (this.recCount >= MAX_SAMPLES) return;
    writeReplaySample(this.workBuf, this.recCount * STRIDE, physics, lapTime);
    this.recCount++;
  }

  finishLap(physics, ev) {
    if (this.recording && this.recCount > 10) {
      this.recordStep(physics, ev.time, true);
      const copy = this.workBuf.slice(0, this.recCount * STRIDE);
      const entry = {
        id: `${this.recLapNum}-${Math.round(ev.time * 1000)}`,
        lapNumber: this.recLapNum,
        duration: ev.time,
        count: this.recCount,
        data: copy,
        isBest: false,
      };
      if (ev.best || !this.bestLapEntry || ev.time < this.bestLapEntry.duration) {
        if (this.bestLapEntry) this.bestLapEntry.isBest = false;
        entry.isBest = true;
        this.bestLapEntry = entry;
      }
      this.laps.push(entry);
      // Jaga jumlah rekaman di memori tetap ringan, namun jangan pernah buang Best Lap sesi ini.
      while (this.laps.length > MAX_STORED_LAPS) {
        const dropIdx = this.laps[0].isBest ? 1 : 0;
        this.laps.splice(dropIdx, 1);
      }
    }
    this.startLap(this.recLapNum + 1);
    this.recordStep(physics, 0, true);
  }

  startPlayback(index = -1) {
    if (!this.laps.length) return false;
    const chosen = index >= 0 && index < this.laps.length ? this.laps[index] : this.laps[this.laps.length - 1];
    this.activeLap = chosen;
    this.time = 0;
    this.playing = true;
    this.speed = 1;
    this.mode = 'tv';
    this.hideHud = false;
    this.camIndex = -1;
    this.justCut = true;
    this.evaluateAt(0);
    this.prevGear = this.sample.gear;
    return true;
  }

  selectLap(id) {
    const found = this.laps.find((l) => l.id === id);
    if (!found) return;
    this.activeLap = found;
    this.time = 0;
    this.playing = true;
    this.camIndex = -1;
    this.justCut = true;
    this.evaluateAt(0);
    this.prevGear = this.sample.gear;
  }

  seek(time) {
    if (!this.activeLap) return;
    this.time = clamp(time, 0, this.activeLap.duration);
    this.justCut = true;
    this.evaluateAt(this.time);
    this.prevGear = this.sample.gear;
  }

  cycleCamera(dir = 1) {
    const idx = REPLAY_MODES.findIndex((m) => m.id === this.mode);
    const next = (idx + dir + REPLAY_MODES.length) % REPLAY_MODES.length;
    this.setCameraMode(REPLAY_MODES[next].id);
  }

  setCameraMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.camIndex = -1;
    this.justCut = true;
  }

  get activeModeLabel() {
    if (this.mode === 'tv' && this.viewKind) return `TV • ${this.viewKind}`;
    return REPLAY_MODES.find((m) => m.id === this.mode)?.label ?? 'TV Broadcast';
  }

  /** Interpolasi halus sampel rekaman pada waktu `t` detik. */
  evaluateAt(t) {
    return this.evaluateEntry(this.activeLap, t, this.sample);
  }

  /** Decoder bersama: satu lap Time Attack atau satu motor dalam rekaman Quick Race. */
  evaluateEntry(lap, t, out) {
    if (!lap) return out;
    const { data, count, duration } = lap;
    const tc = clamp(t, 0, duration);

    // Pencarian biner cepat pada kolom waktu (indeks 0 tiap STRIDE)
    let lo = 0;
    let hi = count - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (data[mid * STRIDE] <= tc) lo = mid;
      else hi = mid;
    }
    const a = lo * STRIDE;
    const b = hi * STRIDE;
    const t0 = data[a];
    const t1 = data[b];
    const alpha = t1 > t0 ? clamp((tc - t0) / (t1 - t0), 0, 1) : 0;

    out.t = tc;
    out.x = lerp(data[a + 1], data[b + 1], alpha);
    out.z = lerp(data[a + 2], data[b + 2], alpha);

    let dc = data[b + 3] - data[a + 3];
    dc = Math.atan2(Math.sin(dc), Math.cos(dc));
    out.course = data[a + 3] + dc * alpha;

    out.slip = lerp(data[a + 4], data[b + 4], alpha);
    out.v = lerp(data[a + 5], data[b + 5], alpha);
    out.speed = out.v;
    out.lean = lerp(data[a + 6], data[b + 6], alpha);
    out.steer = lerp(data[a + 7], data[b + 7], alpha);
    out.throttle = lerp(data[a + 8], data[b + 8], alpha);
    out.brakeF = lerp(data[a + 9], data[b + 9], alpha);
    out.brake = out.brakeF;
    out.brakeR = lerp(data[a + 10], data[b + 10], alpha);
    out.suspF = lerp(data[a + 11], data[b + 11], alpha);
    out.suspR = lerp(data[a + 12], data[b + 12], alpha);
    out.wheelie = lerp(data[a + 13], data[b + 13], alpha);
    out.wheelF = lerp(data[a + 14], data[b + 14], alpha);
    out.wheelR = lerp(data[a + 15], data[b + 15], alpha);
    out.discHeat = lerp(data[a + 16], data[b + 16], alpha);
    out.disc = out.discHeat;
    out.rpm = lerp(data[a + 17], data[b + 17], alpha);
    out.gear = Math.round(alpha < 0.5 ? data[a + 18] : data[b + 18]);
    out.surface = Math.round(alpha < 0.5 ? data[a + 19] : data[b + 19]);
    out.latAccel = lerp(data[a + 20], data[b + 20], alpha);
    out.wheelspin = lerp(data[a + 21], data[b + 21], alpha);

    const ds = arcDelta(data[a + 22], data[b + 22], this.track.length);
    out.s = (((data[a + 22] + ds * alpha) % this.track.length) + this.track.length) % this.track.length;
    out.loc.s = out.s;
    if (lap.progress) out.prog = lerp(lap.progress[lo], lap.progress[hi], alpha);
    out.accel = lerp(data[a + 23], data[b + 23], alpha);
    out.yawRate = lerp(data[a + 24], data[b + 24], alpha);
    out.legWave = lerp(data[a + 25], data[b + 25], alpha);
    out.legSide = alpha < 0.5 ? data[a + 26] : data[b + 26];
    out.slide = lerp(data[a + 27] || 0, data[b + 27] || 0, alpha);
    return out;
  }

  /** Maju satu frame replay; mengembalikan event suara perpindahan gigi bila ada. */
  stepPlayback(dt) {
    if (!this.activeLap) return null;
    let shiftEvent = null;
    if (this.playing) {
      this.time += dt * this.speed;
      if (this.time >= this.activeLap.duration) {
        this.time %= Math.max(0.001, this.activeLap.duration);
        this.camIndex = -1;
        this.justCut = true;
      }
    }
    const s = this.evaluateAt(this.time);
    if (this.playing && s.gear !== this.prevGear) {
      if (!this.justCut) shiftEvent = { type: s.gear > this.prevGear ? 'up' : 'down' };
      this.prevGear = s.gear;
    }
    return shiftEvent;
  }

  /** Daftar cut TV untuk satu rekaman, sudah dipastikan rider tidak tertutup pembatas. */
  editLap(lap) {
    const shots = buildTvEdit(lap, this.tvCams, this.track.length);
    if (!this.sight) return shots;
    return keepRiderVisible({
      shots,
      cams: this.tvCams,
      duration: lap.duration,
      positionAt: (t) => recordedPosition(lap, t),
      sight: this.sight,
    });
  }

  /**
   * Heli: bila atap tribun/gedung menutupi rider, kamera naik dan merapat (seperti crane),
   * lalu turun pelan setelah pandangan lega. Posisi rider setengah detik ke depan ikut
   * diperiksa agar kamera sudah bergerak sebelum tertutup.
   */
  craneUp(camera, s, dt, cut) {
    if (!this.sight) return;
    const p = camera.position;
    const { x, y, z } = p;
    const ax = s.x + Math.sin(s.course) * s.v * 0.5;
    const az = s.z + Math.cos(s.course) * s.v * 0.5;
    const place = (u) => p.set(s.x + (x - s.x) * (1 - 0.7 * u), y + Math.max(0, 24 - y) * u, s.z + (z - s.z) * (1 - 0.7 * u));
    const clearAt = (u, ahead) => {
      place(u);
      return this.sight.sees(p.x, p.y, p.z, s.x, s.z) && (!ahead || this.sight.sees(p.x, p.y, p.z, ax, az));
    };
    const steps = [0, 0.3, 0.6, 0.85, 1];
    const want = steps.find((u) => clearAt(u, true)) ?? steps.find((u) => clearAt(u, false)) ?? 1;
    this.crane = cut ? want : damp(this.crane, want, want > this.crane ? 6 : 1.4, dt);
    // Halusnya gerakan tidak boleh mengalahkan keterlihatan: bila masih tertutup, langsung naik.
    if (this.crane < want && !clearAt(this.crane, false)) this.crane = want;
    place(this.crane);
  }

  /**
   * Perbarui posisi & arah kamera sesuai mode replay aktif.
   * Mengembalikan `{ cut: boolean }` agar PostFX mematikan reprojection blur tepat 1 frame saat ganti kamera.
   */
  updateCamera(dt, camera, rig, bike, closeUp = false) {
    const s = this.sample;
    this.audioMod.doppler = 1;
    this.audioMod.gain = 1;

    if (this.mode === 'dolly') {
      const cut = this.justCut;
      const distance = dollyDistance(this.time * DOLLY_RATE);
      riderFocus(this.aimPos, s);
      if (closeUp) this.aimPos.y -= 0.14;
      orbitCamera(camera, this.aimPos, s.course - 0.68, 0.14, distance, closeUp ? 3.5 : 3.85);
      this.justCut = false;
      return { cut };
    }

    if (this.mode === 'chase' || this.mode === 'first') {
      const wantMode = this.mode;
      const cut = this.justCut || rig.mode !== wantMode;
      rig.mode = wantMode;
      if (cut) rig.snap = true;
      rig.update(dt, s, bike, closeUp);
      this.justCut = false;
      return { cut };
    }

    if (this.mode === 'gyro') {
      const cut = this.justCut;
      bike.chassis.updateWorldMatrix(true, false);
      // Kamera gyro di belakang buntut motor menghadap ke depan, cakrawala tetap rata sementara motor rebah ekstrem.
      this.gyroPos.set(0, 1.24, -1.32).applyMatrix4(bike.chassis.matrixWorld);
      const fx = Math.sin(s.course);
      const fz = Math.cos(s.course);
      const rx = -fz;
      const rz = fx;
      const innerShift = s.lean * 0.48;
      this.gyroLook.set(s.x + fx * 10 + rx * innerShift, 0.84, s.z + fz * 10 + rz * innerShift);
      camera.position.copy(this.gyroPos);
      camera.up.set(0, 1, 0);
      camera.lookAt(this.gyroLook);
      const wantFov = lerp(58, 70, clamp(s.v / 90, 0, 1));
      this.fov = cut ? wantFov : damp(this.fov, wantFov, 4, dt);
      if (Math.abs(camera.fov - this.fov) > 0.01) {
        camera.fov = this.fov;
        camera.updateProjectionMatrix();
      }
      this.justCut = false;
      return { cut };
    }

    if (this.mode === 'heli') {
      const cut = this.justCut;
      if (this.playing) this.heliOrbit += dt * 0.11;
      const angle = s.course + Math.PI + Math.sin(this.heliOrbit) * 0.68 + 0.42;
      if (closeUp) {
        // Redam sudut terbang, bukan posisi subjek. Kamera tidak tertinggal pada 2x.
        const turn = Math.atan2(Math.sin(angle - this.heliYaw), Math.cos(angle - this.heliYaw));
        this.heliYaw = cut ? angle : this.heliYaw + turn * (1 - Math.exp(-dt * 3.5));
        const radius = 16 + Math.cos(this.heliOrbit * 0.7);
        camera.position.set(s.x + Math.sin(this.heliYaw) * radius, 21, s.z + Math.cos(this.heliYaw) * radius);
        this.craneUp(camera, s, dt, cut);
        riderFocus(this.heliTarget, s, 0.3);
        frameSubject(camera, this.heliTarget, 6.8);
        this.audioMod.gain = 0.78;
        this.justCut = false;
        return { cut };
      }
      const distH = 22 + Math.cos(this.heliOrbit * 0.7) * 3;
      const height = 13.5 + Math.sin(this.heliOrbit * 0.9) * 2;
      const wantX = s.x + Math.sin(angle) * distH;
      const wantZ = s.z + Math.cos(angle) * distH;
      if (cut) {
        this.heliPos.set(wantX, height, wantZ);
        this.heliTarget.set(s.x, 0.78, s.z);
        this.fov = 24;
      } else {
        this.heliPos.x = damp(this.heliPos.x, wantX, 2.6, dt);
        this.heliPos.y = damp(this.heliPos.y, height, 2.6, dt);
        this.heliPos.z = damp(this.heliPos.z, wantZ, 2.6, dt);
        const fx = Math.sin(s.course);
        const fz = Math.cos(s.course);
        this.heliTarget.x = damp(this.heliTarget.x, s.x + fx * 2.5, 7, dt);
        this.heliTarget.y = damp(this.heliTarget.y, 0.78, 7, dt);
        this.heliTarget.z = damp(this.heliTarget.z, s.z + fz * 2.5, 7, dt);
        this.fov = damp(this.fov, 23, 3, dt);
      }
      camera.position.copy(this.heliPos);
      this.craneUp(camera, s, dt, cut);
      camera.up.set(0, 1, 0);
      camera.lookAt(this.heliTarget);
      if (Math.abs(camera.fov - this.fov) > 0.01) {
        camera.fov = this.fov;
        camera.updateProjectionMatrix();
      }
      this.audioMod.gain = 0.78;
      this.justCut = false;
      return { cut };
    }

    // ---- Mode Default: TV Broadcast (Trackside Auto-Switching + Telephoto Zoom) ----
    const cams = this.tvCams;
    const lap = this.activeLap;
    if (!cams.length || !lap) return { cut: false };
    lap.tvEdit ??= this.editLap(lap);
    let shot = lap.tvEdit.length - 1;
    while (shot > 0 && lap.tvEdit[shot].from > this.time) shot--;
    const entry = lap.tvEdit[shot];
    let index = entry.cam;
    let cam = entry.view ?? cams[index];
    let extra = entry.lift ?? 0;
    // Pengaman untuk lintasan tak wajar (mis. putar balik jauh): pakai kamera terdekat.
    const range = (c) => Math.hypot(s.x - c.x, s.z - c.z);
    if (range(cam) > 450) {
      for (let i = 0; i < cams.length; i++) {
        if (range(cams[i]) < range(cam) - 40) {
          index = i;
          cam = cams[i];
          extra = 0;
        }
      }
    }
    const cut = this.justCut || index !== this.camIndex || shot !== this.shotIndex;
    this.camIndex = index;
    this.shotIndex = shot;
    this.viewKind = cam.kind;

    const fx = Math.sin(s.course);
    const fz = Math.cos(s.course);
    const dx = cam.x - s.x;
    const dz = cam.z - s.z;
    const horizDist = Math.hypot(dx, dz);
    // Naikkan lensa di atas pembatas untuk bidikan jauh, lalu turun saat motor melintas.
    const rise = closeUp ? smoothstep(horizDist, 16, 48) * (cam.kind === 'APEX CAM' ? 3.8 : 1.6) : 0;
    const lift = horizDist < 2.6 ? (2.6 - horizDist) * 0.9 : 0;
    camera.position.set(cam.x, cam.y + extra + lift + rise, cam.z);

    if (closeUp) {
      // Lensa tele di HP: kunci subjek pada sampel terinterpolasi, termasuk saat fly-by.
      riderFocus(this.aimPos, s, clamp(horizDist * 0.012, 0.12, 0.5));
      const span = (4.65 + Math.min(1.5, horizDist * 0.013)) * cam.fovBias;
      frameSubject(camera, this.aimPos, span);
    } else {
      // Yang dihaluskan hanya jarak "lead" di depan motor, bukan titik bidiknya, sehingga
      // subjek tidak pernah tertinggal lalu menyusul (sumber sentakan setelah cut).
      const lead = clamp(horizDist * 0.03, 0.35, 1.8);
      this.lead = cut ? lead : damp(this.lead, lead, 6, dt);
      this.aimPos.set(s.x + fx * this.lead, 0.78, s.z + fz * this.lead);
      camera.up.set(0, 1, 0);
      camera.lookAt(this.aimPos);
      // Zoom mengikuti jarak secara langsung (jaraknya sudah mulus), tanpa "memompa".
      const dist3d = Math.max(2.5, camera.position.distanceTo(this.aimPos));
      const rawFov = Math.atan2(5.1, dist3d) * (180 / Math.PI) * 1.95 * cam.fovBias;
      this.fov = clamp(rawFov, 5.5, 48);
      if (Math.abs(camera.fov - this.fov) > 0.01) {
        camera.fov = this.fov;
        camera.updateProjectionMatrix();
      }
    }

    // Efek akustik Doppler & atenuasi jarak untuk mikrofon pinggir lintasan TV
    const vx = fx * s.v * (this.playing ? this.speed : 0);
    const vz = fz * s.v * (this.playing ? this.speed : 0);
    const vRadial = (vx * dx + vz * dz) / Math.max(horizDist, 1);
    this.audioMod.doppler = clamp(343 / (343 - clamp(vRadial, -95, 95)), 0.76, 1.3);
    this.audioMod.gain = clamp(22 / (14 + horizDist * 0.34), 0.26, 1.12);

    this.justCut = false;
    return { cut };
  }
}
