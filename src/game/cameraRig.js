import * as THREE from 'three';
import { MENU_STAGE } from './menuStage.js';

const { damp, clamp, lerp } = THREE.MathUtils;
const FIRST_PERSON_LENS = {
  motogp: { height: 1.245, forward: 0.04 },
  moto2: { height: 1.2, forward: 0 },
  moto3: { height: 1.12, forward: -0.04 },
};

/** Kamera third-person halus + first-person sederhana. */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'chase';
    this.target = new THREE.Vector3();
    this.probe = new THREE.Vector3();
    this.snap = true;
    this.yaw = 0;
    this.side = 0;
    this.roll = 0;
    this.dist = 3.5;
    this.fov = 60;
    this.orbit = 0.62;
    this.lookYaw = 0;
    // Orbit kamera di sekitar rider: 0 = depan, +π/2 = kiri,
    // -π/2 = kanan, π = belakang.
    this.look = 0;
    this.lookWant = 0;
    this.t = 0;
    this.track = null;
    this.sight = null;
    this.wallLoc = {};
    this.riderLoc = {};
    this.orbitLoc = {};
    this.wallOffset = 0;
    this.sightFraction = 1;
    this.sightYaw = 0;
  }

  setTrack(track, sight) {
    this.track = track;
    this.sight = sight;
    this.wallOffset = 0;
    this.sightFraction = 1;
    this.sightYaw = 0;
  }

  toggle() {
    this.mode = this.mode === 'chase' ? 'first' : 'chase';
    this.snap = true;
  }

  /** Orbit chase / arah kepala helmet: J/K/L atau sudut drag sentuh; null kembali ke depan. */
  setLook(dir) {
    this.lookWant = typeof dir === 'number' && Number.isFinite(dir)
      ? clamp(dir, -Math.PI, Math.PI)
      : dir === 'back' ? Math.PI : dir === 'left' ? Math.PI / 2 : dir === 'right' ? -Math.PI / 2 : 0;
  }

  /** s: keadaan motor hasil interpolasi */
  update(dt, s, bike, replayCloseUp = false) {
    const cam = this.camera;
    this.t += dt;
    const speedN = clamp(s.speed / 92, 0, 1);
    // Portrait: FOV vertikal diperlebar agar lintasan tetap terbaca.
    const portrait = cam.aspect < 1 ? clamp(1 - cam.aspect, 0, 0.65) : 0;
    // Sudut pandang helm perlu cukup lebar untuk memuat kedua tangan/lengan
    // asli yang dekat lensa, termasuk saat rider membungkuk di kecepatan tinggi.
    const helmetFov = lerp(98, 106, speedN) + portrait * 14;
    if (this.snap) {
      this.yaw = s.course;
      this.side = this.roll = this.lookYaw = 0;
      this.wallOffset = 0;
      this.sightFraction = 1;
      this.sightYaw = 0;
      this.snap = false;
      // Jangan mulai dari 60° saat mengganti kamera atau seek replay: lengan
      // akan terpotong selama beberapa frame sebelum FOV melebar.
      this.fov = this.mode === 'first' ? helmetFov : 60;
    }
    let e = s.course - this.yaw;
    e = Math.atan2(Math.sin(e), Math.cos(e));
    // tertinggal sedikit dari arah laju: motor terlihat "masuk" ke tikungan lebih dulu
    this.yaw += e * (1 - Math.exp(-dt * (5.2 + 2.2 * speedN)));
    this.side = damp(this.side, s.lean, 4.2, dt);
    this.roll = damp(this.roll, s.lean, 5, dt);
    // Orbit/pandangan halus; saat tombol dilepas lookWant kembali ke 0.
    this.look = damp(this.look, this.lookWant, 7.5, dt);

    if (this.mode === 'first') {
      bike.chassis.updateWorldMatrix(true, false);
      // Kepala Moto2 berada di antara jok Ducati dan Honda. Posisi lensa
      // mengikuti tinggi fairing Kalex agar grip dan kedua tangan masuk bingkai.
      const { height, forward } = FIRST_PERSON_LENS[bike.classId] ?? FIRST_PERSON_LENS.motogp;
      this.probe.set(-s.lean * 0.1, height - s.brake * 0.01, forward).applyMatrix4(bike.chassis.matrixWorld);
      cam.position.copy(this.probe);
      this.lookYaw = damp(this.lookYaw, clamp(s.yawRate * 0.34, -0.3, 0.3), 5, dt);
      // Helmet cam tetap di kokpit: gestur memutar pandangan kepala, bukan posisi kamera.
      const yaw = s.course - this.lookYaw - this.look;
      this.target.set(
        cam.position.x + Math.sin(yaw) * 10,
        cam.position.y - 2.8 - s.accel * 0.012,
        cam.position.z + Math.cos(yaw) * 10,
      );
      this.fov = damp(this.fov, helmetFov, 3, dt);
      this.keepInsideWalls(dt, s, true);
      this.aim(this.roll * 0.62);
      return;
    }

    // jarak bereaksi terhadap akselerasi/pengereman, dibatasi agar motor selalu jelas
    this.dist = damp(this.dist, 3.15 + speedN * 0.12 + clamp(s.accel * 0.028, -0.4, 0.3) + portrait * 1.1, 3.4, dt);
    // Kamera merunduk & sedikit bergeser ke dalam saat motor rebah: siluet rebah terlihat jelas
    // seperti siaran MotoGP, tanpa mengubah arah pandang secara mendadak.
    // Saat melihat ke samping/belakang (keyboard atau touch), target berpindah ke rider.
    const orbit = clamp(Math.abs(this.look) / (Math.PI / 2), 0, 1);
    const lifted = clamp(((s.wheelie || 0) - 0.08) / 0.35, 0, 1);
    const h = 1.52 + speedN * 0.05 - Math.abs(this.side) * 0.3 + orbit * 0.35 + lifted * 0.22;
    const a = this.yaw + this.look;
    const fx = Math.sin(a);
    const fz = Math.cos(a);
    // vektor kanan relatif terhadap arah orbit = (-fz, fx)
    const lat = this.side * 0.8 * (1 - orbit);
    // Micro-vibration halus pada kecepatan tinggi (amplitudo sub-sentimeter,
    // tidak mengganggu kenyamanan) + pengaman agar kamera tak menembus aspal.
    const vib = speedN * speedN * 0.006;
    const vx = Math.sin(this.t * 61.7) * vib;
    const vy = Math.sin(this.t * 83.3 + 1.3) * vib * 0.7;
    cam.position.set(
      s.x - fx * this.dist - fz * lat + vx,
      Math.max(0.4, h + vy),
      s.z - fz * this.dist + fx * lat + vx * 0.6,
    );
    const ahead = (replayCloseUp ? 0.35 : 6.5) * (1 - orbit);
    const tl = this.side * (replayCloseUp ? 0.5 : 1.1) * (1 - orbit);
    // Pada orbit penuh target tepat di rider, bukan daerah di depan motor.
    this.target.set(s.x + fx * ahead - fz * tl, (replayCloseUp ? 0.24 : 0.68) + lifted * 0.28, s.z + fz * ahead + fx * tl);
    const zoom = replayCloseUp ? 0.9 : 1;
    this.fov = damp(this.fov, lerp(58, 78, speedN * speedN * 0.55 + speedN * 0.45) * zoom + portrait * 22, 3, dt);
    this.keepInsideWalls(dt, s);
    this.aim(this.roll * 0.2);
  }

  /** Jaga chase/helmet cam di sisi tembok yang sama dengan motor, tanpa melintasi panel. */
  keepInsideWalls(dt, s, moveTarget = false) {
    const { track, sight, camera: cam } = this;
    if (!track || !Number.isFinite(s.s)) return;
    const beforeX = cam.position.x;
    const beforeZ = cam.position.z;
    const { ds, N, sides, pit } = track;
    const hint = Math.floor(s.s / ds) % N;
    const loc = track.locate(cam.position.x, cam.position.z, hint, this.wallLoc);
    const index = loc.s / ds;
    const i = Math.floor(index) % N;
    const j = (i + 1) % N;
    const f = index - Math.floor(index);
    const at = (values) => lerp(values[i], values[j], f);
    const margin = 0.5; // jauh dari near plane kamera dan pagar di atas pitwall
    let minD = -Infinity;
    let maxD = Infinity;
    if (sides[0].visible[i] && sides[0].visible[j]) minD = -at(sides[0].wall) + margin;
    if (sides[1].visible[i] && sides[1].visible[j]) maxD = at(sides[1].wall) - margin;
    if (pit?.wall[i] && pit.wall[j]) {
      const rider = track.locate(s.x, s.z, hint, this.riderLoc);
      const inner = at(pit.wallIn);
      const outer = at(pit.wallOut);
      const trackSide = (rider.d - (inner + outer) * 0.5) * pit.side <= 0;
      if (trackSide && pit.side < 0) minD = Math.max(minD, inner + margin);
      else if (trackSide) maxD = Math.min(maxD, inner - margin);
      else if (pit.side < 0) maxD = Math.min(maxD, outer - margin);
      else minD = Math.max(minD, outer + margin);
    }
    if (minD > maxD) return;
    const needed = clamp(loc.d, minD, maxD) - loc.d;
    // Masuk menjauhi dinding segera, tetapi pulang ke posisi kamera normal dengan halus.
    if (needed && (needed * this.wallOffset <= 0 || Math.abs(needed) >= Math.abs(this.wallOffset))) {
      this.wallOffset = needed;
    } else this.wallOffset = damp(this.wallOffset, needed, 6, dt);
    const correction = clamp(loc.d + this.wallOffset, minD, maxD) - loc.d;
    cam.position.x -= loc.tz * correction;
    cam.position.z += loc.tx * correction;

    // Uji pandang pada tinggi panel. Ketika motor menyilang ujung pitwall,
    // pemendekan jarak sepanjang ray bisa membuat kamera teleport ke dalam
    // rider (hit ~0). Cari orbit terdekat yang bebas halangan terlebih dulu.
    if (sight) {
      const dx = cam.position.x - s.x;
      const dz = cam.position.z - s.z;
      const distance = Math.hypot(dx, dz);
      const hit = sight.cast(s.x, 0.75, s.z, cam.position.x, 0.75, cam.position.z);
      let clear = false;
      if (!moveTarget && hit < 1 && distance > 1.5) {
        const yaw = Math.atan2(dx, dz);
        const prefer = this.sightYaw < 0 ? -1 : 1;
        const canOrbit = (angle, radius) => {
          const x = s.x + Math.sin(yaw + angle) * radius;
          const z = s.z + Math.cos(yaw + angle) * radius;
          const pos = track.locate(x, z, hint, this.orbitLoc);
          const sample = pos.s / ds;
          const a = Math.floor(sample) % N;
          const b = (a + 1) % N;
          const f = sample - Math.floor(sample);
          const value = (arr) => lerp(arr[a], arr[b], f);
          if (sides[0].visible[a] && sides[0].visible[b] && pos.d < -value(sides[0].wall) + margin) return false;
          if (sides[1].visible[a] && sides[1].visible[b] && pos.d > value(sides[1].wall) - margin) return false;
          if (pit?.wall[a] && pit.wall[b]) {
            const rider = track.locate(s.x, s.z, hint, this.riderLoc);
            const middle = (value(pit.wallIn) + value(pit.wallOut)) / 2;
            const trackSide = (rider.d - middle) * pit.side <= 0;
            if (trackSide && (pos.d - value(pit.wallIn)) * pit.side > -margin) return false;
            if (!trackSide && (pos.d - value(pit.wallOut)) * pit.side < margin) return false;
          }
          if (sight.cast(s.x, 0.75, s.z, x, 0.75, z) < 1) return false;
          cam.position.x = x;
          cam.position.z = z;
          this.sightYaw = angle;
          this.sightFraction = 1;
          return true;
        };
        for (const radius of [distance, Math.max(2, distance * 0.7)]) {
          for (let step = 1; step <= 24 && !clear; step++) {
            const angle = step * 0.11;
            for (const sign of [prefer, -prefer]) {
              if (!canOrbit(sign * angle, radius)) continue;
              let lo = angle - 0.11, hi = angle;
              // Temukan sudut terkecil yang masih bebas halangan agar lensa
              // tidak tersentak saat tembok baru memotong belakang motor.
              for (let k = 0; k < 3; k++) {
                const mid = (lo + hi) / 2;
                if (canOrbit(sign * mid, radius)) hi = mid;
                else lo = mid;
              }
              canOrbit(sign * (hi + 0.015), radius) || canOrbit(sign * hi, radius);
              clear = true;
              break;
            }
          }
          if (clear) break;
        }
      }
      if (!clear) {
        const allowed = hit < 1 && distance > 0.5 ? Math.max(0, hit - 0.4 / distance) : 1;
        this.sightFraction = allowed < this.sightFraction ? allowed : damp(this.sightFraction, allowed, 6, dt);
        cam.position.x = s.x + dx * this.sightFraction;
        cam.position.z = s.z + dz * this.sightFraction;
        this.sightYaw = 0;
      }
    }
    // Helmet cam dipindah di atas cockpit saat kepala rebah menyentuh wall,
    // bukan ditanam di dalam torso/tangki pada tinggi kepala yang sudah rendah.
    // Pindahkan target pandang bersamanya agar arah kepala tidak berbelok.
    if (moveTarget) {
      const shiftX = cam.position.x - beforeX;
      const shiftZ = cam.position.z - beforeZ;
      const lift = Math.min(0.9, Math.hypot(shiftX, shiftZ) * 1.1);
      cam.position.y += lift;
      this.target.x += shiftX;
      this.target.y += lift;
      this.target.z += shiftZ;
    }
  }

  /**
   * Kamera menu: tegak lurus terhadap motor yang diparkir menyamping, sehingga
   * profil motor dan rider yang berdiri di depannya terbaca utuh. Komposisi
   * digeser ke kanan layar agar tidak tertutup panel menu.
   */
  podium(dt, s) {
    const cam = this.camera;
    this.orbit += dt * 0.2;
    const yaw = s.course;
    const drift = Math.sin(this.orbit) * 0.07;
    const wide = cam.aspect > 1.15;
    const { center } = MENU_STAGE;
    const toWorld = (x, y, z, out) => out.set(
      s.x + Math.cos(yaw) * x + Math.sin(yaw) * z,
      y,
      s.z - Math.sin(yaw) * x + Math.cos(yaw) * z,
    );
    // Layar lebar: panel menu memakai sisi kiri hingga ~47% layar, jadi komposisi
    // dipusatkan di sisa ruang kanan dan kamera mundur sampai seluruh bentang
    // rider + motor muat tanpa tertutup panel.
    this.fov = wide ? 30 : 38;
    const slope = Math.tan(THREE.MathUtils.degToRad(this.fov / 2)) * cam.aspect;
    const freeStart = wide ? 0.485 : 0; // tepi kanan panel sebagai fraksi lebar layar
    const halfSpan = 1.54; // setengah bentang rider (kiri) + motor (kanan) (m)
    const distance = Math.max(wide ? 5.85 : 5.0, halfSpan / ((wide ? 1 - freeStart : 1.94) * slope));
    const axisX = center.x - freeStart * distance * slope;
    toWorld(axisX + drift, 1.12, center.z + distance, cam.position);
    toWorld(axisX + drift * 0.35, 0.92, center.z, this.target);
    this.snap = true;
    this.aim(0);
    this.fov = 60;
  }

  /** Kamera jeda: mengitari motor pelan-pelan, motor digeser ke kanan layar. */
  showcase(dt, s) {
    const cam = this.camera;
    // Menu/jeda selalu kembali ke orbit default, bukan offset tombol gameplay.
    this.look = this.lookWant = 0;
    this.orbit += dt * 0.07;
    // Tiga perempat depan: nomor, helm, dan livery rider terlihat saat dipilih.
    const a = s.course + Math.sin(this.orbit) * 0.35 + 0.75;
    const wide = cam.aspect > 1.2;
    const r = wide ? 3.7 : 5.2;
    cam.position.set(s.x + Math.sin(a) * r, 1.02, s.z + Math.cos(a) * r);
    const off = wide ? 0.85 : 0;
    // geser titik pandang ke kiri layar
    const rx = -Math.cos(a);
    const rz = Math.sin(a);
    this.target.set(s.x + rx * off, wide ? 0.62 : 0.2, s.z + rz * off);
    this.fov = 42;
    this.snap = true;
    this.aim(0);
    this.fov = 60;
  }

  aim(roll) {
    const cam = this.camera;
    cam.up.set(0, 1, 0);
    cam.lookAt(this.target);
    // rebah ke kanan = cakrawala berputar berlawanan
    if (roll) cam.rotateZ(-roll);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }
}
