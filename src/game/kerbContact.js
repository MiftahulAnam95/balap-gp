import * as THREE from 'three';
import { SURFACE } from './track.js';

// Posisi sentuh diukur dalam meter terhadap permukaan trek (y = 0).
const WHEEL_CLEARANCE = 0.045;
const ELBOW_CLEARANCE = 0.125; // pusat siku + ketebalan pelindung
const SOLE_CLEARANCE = 0.065;
const KNEE_CLEARANCE = 0.145; // slider di bagian luar kaki
const TYRE_HALF_CONTACT = 0.075;

/** Vertex terendah pada mesh yang sudah dipose, bukan pusat roda/pergelangan. */
function lowestPoint(mesh, out) {
  if (!mesh) return null;
  const positions = mesh.geometry.attributes.position.array;
  const m = mesh.matrixWorld.elements;
  let minY = Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    const worldY = m[1] * x + m[5] * y + m[9] * z + m[13];
    if (worldY < minY) {
      minY = worldY;
      out.set(
        m[0] * x + m[4] * y + m[8] * z + m[12],
        worldY,
        m[2] * x + m[6] * y + m[10] * z + m[14],
      );
    }
  }
  return out;
}

/** Permukaan tepat di bawah ban, sol, dan siku sesuai pose motor/pembalap. */
export class KerbContact {
  constructor(track) {
    this.track = track;
    this.loc = { i: 0, s: 0, d: 0, tx: 0, tz: 1, k: 0 };
    this.wheels = [new THREE.Vector3(), new THREE.Vector3()];
    this.elbows = [new THREE.Vector3(), new THREE.Vector3()];
    this.soles = [new THREE.Vector3(), new THREE.Vector3()];
    this.knees = [new THREE.Vector3(), new THREE.Vector3()];
    this.points = { wheels: this.wheels, elbows: this.elbows, soles: this.soles, knees: this.knees };
    this.state = { wheel: false, elbow: false, foot: false, active: false };
  }

  touches(point, clearance, hint, margin = 0) {
    if (!point || point.y > clearance) return false;
    const { track, loc } = this;
    track.locate(point.x, point.z, hint, loc);
    if (track.surfaceAt(loc.i, loc.d) === SURFACE.KERB) return true;
    // Lebar patch ban melintasi tepi meski vertex terendah masih di aspal/runoff.
    if (!margin || !loc.d) return false;
    const side = Math.sign(loc.d);
    return track.surfaceAt(loc.i, loc.d + side * margin) === SURFACE.KERB ||
      track.surfaceAt(loc.i, loc.d - side * margin) === SURFACE.KERB;
  }

  detect({ wheels, elbows, soles, knees = [] }, hint) {
    const { state } = this;
    state.wheel = wheels.some((p) => this.touches(p, WHEEL_CLEARANCE, hint, TYRE_HALF_CONTACT));
    state.elbow = elbows.some((p) => this.touches(p, ELBOW_CLEARANCE, hint));
    // Kaki mencakup sol sepatu dan slider lutut yang menyentuh aspal.
    state.foot = soles.some((p) => this.touches(p, SOLE_CLEARANCE, hint)) ||
      knees.some((p) => this.touches(p, KNEE_CLEARANCE, hint));
    state.active = state.wheel || state.elbow || state.foot;
    return state;
  }

  read(bike, physics) {
    const { track } = this;
    const hint = Number.isInteger(physics.loc?.i)
      ? physics.loc.i
      : Math.floor((((physics.loc?.s ?? 0) % track.length) + track.length) % track.length / track.ds) % track.N;
    bike.root.updateWorldMatrix(true, true);
    lowestPoint(bike.tyreF, this.wheels[0]);
    lowestPoint(bike.tyreR, this.wheels[1]);
    if (!bike.riderContacts) {
      for (let i = 0; i < 2; i++) {
        bike.fore[i].getWorldPosition(this.elbows[i]);
        lowestPoint(bike.boots[i], this.soles[i]);
        bike.knee[i].getWorldPosition(this.knees[i]);
      }
    }
    this.points.elbows = bike.riderContacts?.elbows ?? this.elbows;
    this.points.soles = bike.riderContacts?.soles ?? this.soles;
    this.points.knees = bike.riderContacts?.knees ?? this.knees;
    return this.detect(this.points, hint);
  }
}
