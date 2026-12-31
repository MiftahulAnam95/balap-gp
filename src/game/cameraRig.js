import * as THREE from 'three';
import { MENU_STAGE } from './menuStage.js';

const { damp, clamp, lerp } = THREE.MathUtils;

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
    // Portrait: FOV vertikal diperlebar & kamera mundur sedikit agar lintasan tetap terbaca.
    const portrait = cam.aspect < 1 ? clamp(1 - cam.aspect, 0, 0.65) : 0;
    if (this.snap) {
      this.yaw = s.course;
      this.side = this.roll = this.lookYaw = 0;
      this.snap = false;
      this.fov = 60;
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
      this.probe.set(-s.lean * 0.1, 1.245 - s.brake * 0.01, 0.13).applyMatrix4(bike.chassis.matrixWorld);
      cam.position.copy(this.probe);
      this.lookYaw = damp(this.lookYaw, clamp(s.yawRate * 0.34, -0.3, 0.3), 5, dt);
      // Helmet cam tetap di kokpit: gestur memutar pandangan kepala, bukan posisi kamera.
      const yaw = s.course - this.lookYaw - this.look;
      this.target.set(
        cam.position.x + Math.sin(yaw) * 10,
        cam.position.y - 0.95 - s.accel * 0.012,
        cam.position.z + Math.cos(yaw) * 10,
      );
      this.fov = damp(this.fov, lerp(70, 88, speedN) + portrait * 14, 3, dt);
      this.aim(this.roll * 0.62);
      return;
    }

    // jarak bereaksi terhadap akselerasi/pengereman, dibatasi agar motor selalu jelas
    this.dist = damp(this.dist, 3.15 + speedN * 0.12 + clamp(s.accel * 0.028, -0.4, 0.3) + portrait * 1.1, 3.4, dt);
    // Kamera merunduk & sedikit bergeser ke dalam saat motor rebah: siluet rebah terlihat jelas
    // seperti siaran MotoGP, tanpa mengubah arah pandang secara mendadak.
    // Saat melihat ke samping/belakang (keyboard atau touch), target berpindah ke rider.
    const orbit = clamp(Math.abs(this.look) / (Math.PI / 2), 0, 1);
    const h = 1.52 + speedN * 0.05 - Math.abs(this.side) * 0.3 + orbit * 0.35;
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
    this.target.set(s.x + fx * ahead - fz * tl, replayCloseUp ? 0.24 : 0.68, s.z + fz * ahead + fx * tl);
    const zoom = replayCloseUp ? 0.9 : 1;
    this.fov = damp(this.fov, lerp(58, 78, speedN * speedN * 0.55 + speedN * 0.45) * zoom + portrait * 22, 3, dt);
    this.aim(this.roll * 0.2);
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
