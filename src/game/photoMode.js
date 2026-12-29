import { MathUtils, Vector3 } from 'three';

const { clamp, lerp, radToDeg } = MathUtils;
export const DOLLY_NEAR = 2.6;
export const DOLLY_FAR = 10;
export const DOLLY_RATE = Math.PI / 3.5;
export const MIN_ZOOM = 0.6;
export const MAX_ZOOM = 2.2;

// Titik fokus ikut bergeser ke dalam saat motor dan badan pembalap rebah.
export function riderFocus(out, s, lead = 0) {
  const lean = Math.sin(s.lean);
  const side = 0.58 * lean;
  const fx = Math.sin(s.course);
  const fz = Math.cos(s.course);
  return out.set(
    s.x + fx * lead - fz * side,
    0.67 + 0.07 * s.brake - 0.29 * lean * lean,
    s.z + fz * lead + fx * side,
  );
}

export function dollyDistance(phase) {
  return lerp(DOLLY_NEAR, DOLLY_FAR, (1 - Math.cos(phase)) * 0.5);
}

// Dolly zoom: tinggi bidang di titik fokus = 2 * jarak * tan(FOV / 2).
// Mengunci tinggi ini mengubah perspektif latar, bukan ukuran subjek.
export function frameSubject(camera, target, height) {
  const distance = camera.position.distanceTo(target);
  const fov = radToDeg(2 * Math.atan2(height * 0.5, distance));
  camera.up.set(0, 1, 0);
  camera.lookAt(target);
  camera.focus = distance;
  camera.fov = clamp(fov, 1, 105);
  camera.updateProjectionMatrix();
}

export function orbitCamera(camera, target, yaw, pitch, distance, height) {
  const radius = Math.cos(pitch) * distance;
  camera.position.set(
    target.x + Math.sin(yaw) * radius,
    Math.max(0.14, target.y + Math.sin(pitch) * distance),
    target.z + Math.cos(yaw) * radius,
  );
  frameSubject(camera, target, height / Math.min(1, camera.aspect / 1.15));
}

/** Kamera independen: orbit dan dolly tidak mengubah kamera atau waktu replay. */
export class PhotoMode {
  constructor(camera, replay) {
    this.camera = camera.clone();
    this.resume = replay.playing;
    const s = replay.sample;
    this.target = riderFocus(new Vector3(), s);
    this.height = 2.9 - 0.4 * Math.sin(s.lean) ** 2;
    const offset = camera.position.clone().sub(this.target);
    const onboard = replay.mode === 'first' || replay.mode === 'gyro' || replay.justCut;
    this.dolly = replay.mode === 'dolly';
    this.homeYaw = onboard ? s.course - 0.76 : Math.atan2(offset.x, offset.z);
    this.homePitch = onboard ? 0.14 : clamp(Math.atan2(offset.y, Math.hypot(offset.x, offset.z)), 0.05, 0.85);
    this.target.y -= 0.09 * Math.sin(this.homePitch);
    this.homeDistance = this.dolly ? clamp(offset.length(), DOLLY_NEAR, DOLLY_FAR) : 4.8;
    this.reset();
  }

  reset() {
    this.yaw = this.homeYaw;
    this.pitch = this.homePitch;
    this.setZoom(1);
    this.setDistance(this.homeDistance);
  }

  orbit(dx, dy) {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch + dy, -0.22, 1.42);
    this.dirty = true;
  }

  setZoom(zoom) {
    this.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    this.dirty = true;
  }

  setDistance(distance) {
    this.auto = false;
    this.distance = clamp(distance, DOLLY_NEAR, DOLLY_FAR);
    this.phase = Math.acos(1 - 2 * ((this.distance - DOLLY_NEAR) / (DOLLY_FAR - DOLLY_NEAR)));
    this.dirty = true;
  }

  update(dt, aspect) {
    if (this.dolly && this.auto) {
      this.phase += dt * DOLLY_RATE;
      this.distance = dollyDistance(this.phase);
    } else if (!this.dirty && this.camera.aspect === aspect) {
      return false;
    }
    this.camera.aspect = aspect;
    orbitCamera(this.camera, this.target, this.yaw, this.pitch, this.distance, this.height / this.zoom);
    this.dirty = false;
    return true;
  }
}