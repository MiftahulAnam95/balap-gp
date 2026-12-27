// Skrip uji (bukan bagian game): memvalidasi lintasan, fisika, dan penghitung lap di Node.
import { Track, wrapAngle } from '../src/game/track';
import { BikePhysics, MAX_LEAN, G } from '../src/game/physics';
import { RaceTiming, formatTime } from '../src/game/timing';

const track = new Track();
console.log('Panjang:', track.length.toFixed(1), 'm | sampel:', track.n, '| ds:', track.ds.toFixed(4));
console.log('Bounds:', track.bounds);
for (const c of track.corners) {
  console.log(
    `  ${c.name.padEnd(4)} s=${c.sStart.toFixed(0).padStart(5)}→${c.sEnd.toFixed(0).padStart(5)} ${c.dir > 0 ? 'kiri ' : 'kanan'} R=${c.radius} ∠${c.angle}`,
  );
}

// ---- peta ASCII
{
  const b = track.bounds;
  const W = 110;
  const H = 50;
  const pad = 60;
  const minX = b.minX - pad;
  const maxX = b.maxX + pad;
  const minZ = b.minZ - pad;
  const maxZ = b.maxZ + pad;
  const grid: string[][] = Array.from({ length: H }, () => Array(W).fill(' '));
  const put = (x: number, z: number, ch: string) => {
    const cx = Math.floor(((x - minX) / (maxX - minX)) * W);
    const cy = Math.floor(((maxZ - z) / (maxZ - minZ)) * H);
    if (cx >= 0 && cx < W && cy >= 0 && cy < H) grid[cy][cx] = ch;
  };
  for (let i = 0; i < track.n; i++) {
    put(track.px[i], track.pz[i], Math.abs(track.kappaS[i]) > 1 / 150 ? '#' : '.');
    put(track.px[i] + track.nx[i] * track.wallL[i], track.pz[i] + track.nz[i] * track.wallL[i], '|');
    put(track.px[i] - track.nx[i] * track.wallR[i], track.pz[i] - track.nz[i] * track.wallR[i], '|');
  }
  put(track.px[0], track.pz[0], 'S');
  console.log(grid.map((r) => r.join('')).join('\n'));
}

// ---- profil kecepatan target
const n = track.n;
const prof = new Float32Array(n);
for (let i = 0; i < n; i++) {
  const k = Math.abs(track.kappa[i]);
  prof[i] = k > 1e-5 ? Math.min(97, Math.sqrt((13.2 * G) / (k * G))) : 97;
}
for (let pass = 0; pass < 2; pass++) {
  for (let i = n - 1; i >= 0; i--) {
    const nx = (i + 1) % n;
    const lim = Math.sqrt(prof[nx] * prof[nx] + 2 * 10.5 * track.ds);
    if (prof[i] > lim) prof[i] = lim;
  }
}

const bike = new BikePhysics();
bike.autoGear = true;
bike.placeOnTrack(track, track.gridS, 0);
const timing = new RaceTiming();
let invalid = 0;
timing.events.onInvalid = () => invalid++;
const laps: number[] = [];
timing.events.onLap = (t) => laps.push(t);

const dt = 1 / 120;
let offTrack = 0;
let maxLat = 0;
let wallHits = 0;
let maxSpeed = 0;
let steps = 0;
const t0 = Date.now();
while (laps.length < 3 && steps < 120 * 600) {
  const i = bike.trackIdx;
  const look = 7 + bike.v * 0.32;
  const ti = (i + Math.round(look / track.ds)) % n;
  const dx = track.px[ti] - bike.x;
  const dz = track.pz[ti] - bike.z;
  const alpha = wrapAngle(Math.atan2(dx, dz) - bike.yaw);
  const Ld = Math.hypot(dx, dz);
  const kappa = (2 * Math.sin(alpha)) / Ld;
  const leanWant = -Math.atan((bike.v * bike.v * kappa) / G);
  const steer = -Math.sign(leanWant) * Math.pow(Math.min(1, Math.abs(leanWant) / MAX_LEAN), 1 / 1.2);
  const target = prof[i];
  const input = {
    throttle: bike.v < target - 0.3 ? 1 : bike.v < target ? 0.35 : 0,
    brake: bike.v > target + 0.8 ? Math.min(1, (bike.v - target) / 3) : 0,
    rearBrake: 0,
    steer,
  };
  const sPrev = bike.s;
  bike.update(dt, input, track);
  timing.step(sPrev, bike.s, track.length, dt);
  bike.gearChanged = 0;
  if (bike.wallHit > 0) {
    wallHits++;
    bike.wallHit = 0;
  }
  if (Math.abs(bike.lat) > 6.5) offTrack++;
  maxLat = Math.max(maxLat, Math.abs(bike.lat));
  maxSpeed = Math.max(maxSpeed, bike.v);
  steps++;
}
console.log('--- Autopilot');
console.log('Lap:', laps.map((t) => formatTime(t)).join(' | '), '| invalid:', invalid);
console.log('maxSpeed km/h:', (maxSpeed * 3.6).toFixed(1), '| maxLat:', maxLat.toFixed(2), '| offTrack steps:', offTrack, '| wallHits:', wallHits);
console.log('sim steps:', steps, 'wall ms:', Date.now() - t0);

// ---- uji arah salah: mundur melewati garis tidak boleh menambah lap
{
  const b2 = new BikePhysics();
  b2.autoGear = true;
  b2.placeOnTrack(track, 40, 0); // 40 m setelah garis
  b2.yaw += Math.PI;
  b2.velYaw = b2.yaw;
  const t2 = new RaceTiming();
  let started = 0;
  let laps2 = 0;
  t2.events.onStart = () => started++;
  t2.events.onLap = () => laps2++;
  for (let k = 0; k < 120 * 8; k++) {
    const sPrev = b2.s;
    b2.update(dt, { throttle: 0.5, brake: 0, rearBrake: 0, steer: 0 }, track);
    t2.step(sPrev, b2.s, track.length, dt);
  }
  console.log('--- Uji arah salah: started =', started, 'laps =', laps2, '(harus 0, 0) | s =', b2.s.toFixed(1), 'lat =', b2.lat.toFixed(2));
}
