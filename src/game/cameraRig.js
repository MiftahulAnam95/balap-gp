import * as THREE from 'three';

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
    this.dist = 3.5;
    this.fov = 60;
    this.orbit = 0.62;
    // orbit kamera di sekitar motor: 0 = depan, +π/2 = kiri, -π/2 = kanan, π = belakang
    this.look = 0;
    this.lookWant = 0;
    this.swipeLook = 0;
    // Kamera foto berputar bebas di sekitar motor. Nilai ini terpisah dari
    // orbit chase agar keluar mode foto tidak mengubah kamera balapan.
    this.photoYaw = 0;
    this.photoPitch = 0.32;
    this.photoDistance = 4.4;
    this.photoTarget = new THREE.Vector3();
  }

  toggle() {
    this.mode = this.mode === 'chase' ? 'first' : 'chase';
    this.snap = true;
  }

  /**
   * Atur orbit kamera di sekitar motor dari input keyboard.
   * @param {'back'|'left'|'right'|null} dir null = kembali ke kamera default
   */
  setLook(dir) {
    this.lookWant = dir === 'back' ? Math.PI : dir === 'left' ? Math.PI / 2 : dir === 'right' ? -Math.PI / 2 : 0;
  }

  /** Offset orbit dari gesture horizontal; keyboard look tetap independen. */
  setSwipeLook(angle) {
    this.swipeLook = Number.isFinite(angle) ? clamp(angle, -Math.PI, Math.PI) : 0;
  }

  /** s: keadaan motor hasil interpolasi */
  update(dt, s, bike) {
    const cam = this.camera;
    const speedN = clamp(s.speed / 92, 0, 1);
    if (this.snap) {
      this.yaw = s.course;
      this.snap = false;
      this.fov = 60;
    }
    let e = s.course - this.yaw;
    e = Math.atan2(Math.sin(e), Math.cos(e));
    // tertinggal sedikit dari arah laju: motor terlihat "masuk" ke tikungan lebih dulu
    this.yaw += e * (1 - Math.exp(-dt * (5.2 + 2.2 * speedN)));
    // Kamera mengikuti arah lintasan, tetapi tidak ikut rebah dengan motor.
    // orbit berputar halus lalu kembali ke depan saat tombol/gesture dilepas
    const targetLook = clamp(this.lookWant + this.swipeLook, -Math.PI, Math.PI);
    this.look = damp(this.look, targetLook, 7.5, dt);

    if (this.mode === 'first') {
      // Stabilkan first-person terhadap yaw motor, bukan roll chassis.
      bike.root.updateWorldMatrix(true, false);
      this.probe.set(0, 1.245 - s.brake * 0.01, 0.13).applyMatrix4(bike.root.matrixWorld);
      cam.position.copy(this.probe);
      // first-person tetap dari kokpit; orbit I/J/L hanya untuk chase cam
      const yaw = s.course;
      this.target.set(
        cam.position.x + Math.sin(yaw) * 10,
        cam.position.y - 0.95 - s.accel * 0.012,
        cam.position.z + Math.cos(yaw) * 10,
      );
      this.fov = damp(this.fov, lerp(70, 88, speedN), 3, dt);
      this.aim(0);
      return;
    }

    // jarak bereaksi terhadap akselerasi/pengereman, dibatasi agar motor selalu jelas
    this.dist = damp(this.dist, 3.15 + speedN * 0.12 + clamp(s.accel * 0.028, -0.4, 0.3), 3.4, dt);
    // Saat I/J/L aktif, kamera mengorbit motor dan titik pandang menuju motor.
    // orbit=0 mempertahankan chase cam asli; orbit=1 membuat motor tepat di pusat.
    const orbit = clamp(Math.abs(this.look) / (Math.PI / 2), 0, 1);
    const h = 1.55 + speedN * 0.05 + orbit * 0.35;
    const a = this.yaw + this.look;
    const fx = Math.sin(a);
    const fz = Math.cos(a);
    cam.position.set(s.x - fx * this.dist, h, s.z - fz * this.dist);
    // Kurangi target di depan motor saat orbit aktif; pada orbit penuh targetnya motor.
    const ahead = 6.5 * (1 - orbit);
    this.target.set(s.x + fx * ahead, 0.72, s.z + fz * ahead);
    this.fov = damp(this.fov, lerp(58, 78, speedN * speedN * 0.55 + speedN * 0.45), 3, dt);
    this.aim(0);
  }

  /** Siapkan orbit foto dari posisi motor saat ini. */
  startPhoto(s) {
    this.photoYaw = s.course;
    this.photoPitch = 0.32;
    this.photoDistance = this.camera.aspect > 1.2 ? 4.4 : 5.2;
    this.photoTarget = new THREE.Vector3(s.x, 0.66, s.z);
  }

  /** Seret pointer: horizontal untuk orbit, vertikal untuk elevasi. */
  orbitPhoto(dx, dy) {
    this.photoYaw -= dx * 0.008;
    this.photoPitch = clamp(this.photoPitch + dy * 0.006, 0.04, 1.25);
  }

  /** Roda/zoom button: delta positif memperjauh, negatif memperdekat. */
  zoomPhoto(delta) {
    this.photoDistance = clamp(this.photoDistance * Math.exp(delta * 0.001), 1.25, 14);
  }

  resetPhoto(s) {
    this.startPhoto(s);
  }

  /** Kamera foto tetap mengarah ke motor tanpa HUD atau motion blur. */
  updatePhoto(dt, s) {
    const cam = this.camera;
    if (!this.photoTarget) this.startPhoto(s);
    // Target mengikuti motor hanya saat replay/photo dipakai untuk state yang
    // berubah; pada pause state motor memang diam.
    this.photoTarget.set(s.x, 0.66, s.z);
    const cp = Math.cos(this.photoPitch);
    const d = this.photoDistance;
    cam.position.set(
      s.x - Math.sin(this.photoYaw) * d * cp,
      this.photoTarget.y + Math.sin(this.photoPitch) * d,
      s.z - Math.cos(this.photoYaw) * d * cp,
    );
    this.target.copy(this.photoTarget);
    this.fov = 42;
    this.aim(0);
  }

  /** Kamera menu: mengitari motor pelan-pelan, motor digeser ke kanan layar. */
  showcase(dt, s) {
    const cam = this.camera;
    this.orbit += dt * 0.07;
    const a = s.course + Math.sin(this.orbit) * 0.75 + 2.5;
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
