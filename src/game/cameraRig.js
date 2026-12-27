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
    this.side = 0;
    this.roll = 0;
    this.dist = 3.5;
    this.fov = 60;
    this.orbit = 0.62;
    this.lookYaw = 0;
    // orbit kamera di sekitar motor: 0 = depan, +π/2 = kiri, -π/2 = kanan, π = belakang
    this.look = 0;
    this.lookWant = 0;
    this.swipeLook = 0;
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
    // orbit berputar halus lalu kembali ke depan saat tombol/gesture dilepas
    const targetLook = clamp(this.lookWant + this.swipeLook, -Math.PI, Math.PI);
    this.look = damp(this.look, targetLook, 7.5, dt);

    if (this.mode === 'first') {
      bike.chassis.updateWorldMatrix(true, false);
      this.probe.set(-s.lean * 0.1, 1.245 - s.brake * 0.01, 0.13).applyMatrix4(bike.chassis.matrixWorld);
      cam.position.copy(this.probe);
      this.lookYaw = damp(this.lookYaw, clamp(s.yawRate * 0.34, -0.3, 0.3), 5, dt);
      // first-person tetap dari kokpit; orbit I/J/L hanya untuk chase cam
      const yaw = s.course - this.lookYaw;
      this.target.set(
        cam.position.x + Math.sin(yaw) * 10,
        cam.position.y - 0.95 - s.accel * 0.012,
        cam.position.z + Math.cos(yaw) * 10,
      );
      this.fov = damp(this.fov, lerp(70, 88, speedN), 3, dt);
      this.aim(this.roll * 0.62);
      return;
    }

    // jarak bereaksi terhadap akselerasi/pengereman, dibatasi agar motor selalu jelas
    this.dist = damp(this.dist, 3.15 + speedN * 0.12 + clamp(s.accel * 0.028, -0.4, 0.3), 3.4, dt);
    // Saat I/J/L aktif, kamera mengorbit motor dan titik pandang menuju motor.
    // orbit=0 mempertahankan chase cam asli; orbit=1 membuat motor tepat di pusat.
    const orbit = clamp(Math.abs(this.look) / (Math.PI / 2), 0, 1);
    const h = 1.55 + speedN * 0.05 - Math.abs(this.side) * 0.12 + orbit * 0.35;
    const a = this.yaw + this.look;
    const fx = Math.sin(a);
    const fz = Math.cos(a);
    // vektor kanan relatif terhadap arah orbit = (-fz, fx)
    const lat = this.side * 0.42 * (1 - orbit);
    cam.position.set(s.x - fx * this.dist - fz * lat, h, s.z - fz * this.dist + fx * lat);
    // Kurangi target di depan motor saat orbit aktif; pada orbit penuh targetnya motor.
    const ahead = 6.5 * (1 - orbit);
    const tl = this.side * 0.95 * (1 - orbit);
    this.target.set(s.x + fx * ahead - fz * tl, 0.72, s.z + fz * ahead + fx * tl);
    this.fov = damp(this.fov, lerp(58, 78, speedN * speedN * 0.55 + speedN * 0.45), 3, dt);
    this.aim(this.roll * 0.13);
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
