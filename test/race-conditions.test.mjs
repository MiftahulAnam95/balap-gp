import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RACE_CONDITIONS, normalizeCondition, raceModeLabel, raceSessionLabel } from '../src/game/raceConditions.js';
import { LapTimer, loadRecord } from '../src/game/lapTimer.js';
import { SurfaceFX } from '../src/game/surfaceFx.js';
import { createTrack, HALF_WIDTH, SURFACE } from '../src/game/track.js';
import { puddlesForTrack, puddleDepthAt, puddleGeometry } from '../src/game/wetPuddles.js';
import { createWetReflection } from '../src/game/wetReflection.js';
import { PostFX } from '../src/game/postfx.js';

test('pilihan kondisi sirkuit memisahkan Normal dari Wet Race dan Afternoon Race', () => {
  assert.deepEqual(Object.keys(RACE_CONDITIONS), ['day', 'wet', 'afternoon']);
  assert.deepEqual(['day', 'wet', 'afternoon'].map(raceModeLabel), ['Normal', 'Wet Race', 'Afternoon Race']);
  assert.deepEqual(['day', 'wet', 'afternoon'].map(raceSessionLabel), ['Quick Race', 'Wet Race', 'Afternoon Race']);
  for (const unknown of [null, '', 'rain', 'night', '__proto__']) {
    assert.equal(normalizeCondition(unknown), 'day');
    assert.equal(raceSessionLabel(unknown), 'Quick Race');
  }
  assert.ok(RACE_CONDITIONS.afternoon.sunDirection[1] < RACE_CONDITIONS.day.sunDirection[1], 'matahari senja lebih rendah');
  assert.ok(RACE_CONDITIONS.wet.sunIntensity < RACE_CONDITIONS.day.sunIntensity, 'cahaya basah mendung');
  const luminance = ({ r, g, b }) => r * 0.2126 + g * 0.7152 + b * 0.0722;
  const horizon = (preset) => luminance(new THREE.Color(preset.horizon));
  assert.ok(horizon(RACE_CONDITIONS.wet) < horizon(RACE_CONDITIONS.day) * 0.4,
    'cakrawala dan kabut Wet Race jauh lebih gelap dari Normal');
  assert.ok(horizon(RACE_CONDITIONS.wet) < horizon(RACE_CONDITIONS.afternoon),
    'awan hujan tidak tampak seperti langit senja');
  const zenith = (preset) => luminance(new THREE.Color().setRGB(...preset.zenith));
  assert.ok(zenith(RACE_CONDITIONS.wet) < zenith(RACE_CONDITIONS.day) * 0.75,
    'celah di antara awan badai juga harus gelap, bukan biru langit cerah');
});

test('rekor Time Attack dipisah per kondisi dan kelas tanpa mengubah rekor Normal lama', () => {
  const previous = globalThis.localStorage;
  const values = new Map([
    ['tanjung-angin-record-v1', '95.5'],
    ['record-v1-sentul-moto3', '135.3'],
  ]);
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  try {
    assert.equal(loadRecord('tanjung'), 95.5, 'kunci Normal historis tetap dibaca');
    assert.equal(loadRecord('sentul', 'moto3'), 135.3);
    assert.equal(loadRecord('tanjung', 'motogp', 'wet'), null);
    assert.equal(loadRecord('tanjung', 'motogp', 'afternoon'), null);
    const timer = new LapTimer(2400, 'tanjung', 'motogp', 'wet');
    timer.reset(2398);
    assert.equal(timer.update(1, 2)?.type, 'start');
    for (let i = 1; i < 24; i++) timer.update(5, i * 100 + 2);
    const wet = timer.update(5, 2);
    assert.equal(wet?.type, 'lap');
    assert.equal(wet?.record, true);
    assert.equal(loadRecord('tanjung', 'motogp', 'wet'), wet.time);
    assert.equal(loadRecord('tanjung'), 95.5, 'rekor Normal tidak tertimpa oleh Wet');
    timer.setCondition('afternoon', 2);
    assert.equal(timer.record, null);
    assert.equal(timer.lap, 0, 'ganti kondisi mereset pengukuran sesi');
    timer.setClass('moto3', 2);
    assert.equal(timer.record, null, 'Moto3 dan MotoGP berbeda walau cuaca sama');
    timer.setCondition('afternoon', 2398);
    timer.update(1, 2);
    for (let i = 1; i < 24; i++) timer.update(5, i * 100 + 2);
    const afternoon = timer.update(5, 2);
    assert.equal(afternoon?.record, true);
    assert.equal(loadRecord('tanjung', 'moto3', 'afternoon'), afternoon.time);
    assert.equal(loadRecord('tanjung', 'motogp', 'afternoon'), null);
    timer.setCondition('day', 2);
    assert.equal(timer.record, null, 'rekor Moto3 Normal tetap milik Moto3');
    timer.setClass('motogp', 2);
    assert.equal(timer.record, 95.5);
    timer.setCondition('wet', 2398);
    timer.persist = false; // Quick Race tidak boleh menulis rekor Time Attack
    timer.update(1, 2);
    for (let i = 1; i < 24; i++) timer.update(2, i * 100 + 2);
    assert.equal(timer.update(2, 2)?.record, false);
    assert.equal(loadRecord('tanjung', 'motogp', 'wet'), wet.time);
  } finally {
    globalThis.localStorage = previous;
  }
});

test('genangan stabil di beberapa ruas kecil trek/pitlane, bukan wallpaper reflektif seluruh aspal', () => {
  for (const id of ['tanjung', 'samudra', 'sentul']) {
    const track = createTrack(id);
    const spots = puddlesForTrack(track);
    const next = puddlesForTrack(createTrack(id));
    assert.equal(spots.length, 23, `${id}: beberapa kelompok genangan di trek dan dua di pitlane`);
    assert.deepEqual(spots, next, `${id}: pola tidak berubah saat sirkuit dibangun ulang`);
    assert.equal(puddlesForTrack(track), spots, 'pool memakai data yang sama dengan shader');
    for (const spot of spots) {
      assert.equal(track.surfaceAt(Math.floor(spot.s / track.ds) % track.N, spot.d), SURFACE.TRACK);
      assert.equal(puddleDepthAt(track, spot.s, spot.d), 1);
      assert.equal(puddleDepthAt(track, spot.s + track.length, spot.d), 1, 'seam tetap kontinu');
      assert.ok(spot.along < 11 && spot.across < 2, 'tiap genangan berupa patch kecil, bukan pita penuh');
    }
    assert.equal(puddleDepthAt(track, track.length * 0.045, 0), 0, 'ruas antar-genangan tanpa cermin');
    for (const spot of spots.slice(-2)) {
      const i = Math.floor(spot.s / track.ds) % track.N;
      assert.ok(spot.d * track.pit.side > Math.abs(track.pit.wallOut[i]) + 1 &&
        spot.d * track.pit.side < Math.abs(track.pit.out[i]) - 1,
      `${id}: dua genangan pit tetap berada di lajur, bukan di depan pitwall`);
    }
    const geometry = puddleGeometry(track);
    try {
      assert.equal(geometry.attributes.position.count, spots.length * 18);
      assert.equal(geometry.index.count, spots.length * 16 * 3);
      let area = 0;
      const { position, normal, uv } = geometry.attributes;
      for (let i = 0; i < geometry.index.count; i += 3) {
        const a = geometry.index.getX(i), b = geometry.index.getX(i + 1), c = geometry.index.getX(i + 2);
        area += Math.abs((position.getX(b) - position.getX(a)) * (position.getZ(c) - position.getZ(a))
          - (position.getZ(b) - position.getZ(a)) * (position.getX(c) - position.getX(a))) / 2;
      }
      for (let i = 0; i < position.count; i++) {
        assert.equal(position.getY(i), 0);
        assert.ok(normal.getY(i) > 0.99);
        assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1);
        assert.ok(uv.getY(i) >= 0 && uv.getY(i) <= 1);
      }
      assert.ok(area > 100 && area / (track.length * HALF_WIDTH * 2) < 0.02,
        `${id}: area cermin jauh di bawah 2% dari aspal (${area.toFixed(1)} m²)`);
    } finally {
      geometry.dispose();
    }
  }
});

test('air diproyeksikan dari kamera cermin di atas aspal, bukan tekstur refleksi statis', () => {
  const geometry = new THREE.PlaneGeometry(6, 12).rotateX(-Math.PI / 2);
  const mirror = createWetReflection(geometry);
  try {
    mirror.updateMatrixWorld(true);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(mirror.matrixWorld);
    assert.ok(normal.distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-6);
    assert.equal(mirror.visible, false, 'render refleksi tidak berjalan pada mode Normal');
    assert.equal(mirror.material.transparent, true);
    assert.equal(mirror.material.depthWrite, false);
    assert.ok(mirror.material.uniforms.tDiffuse.value === mirror.getRenderTarget().texture);
    assert.match(mirror.material.fragmentShader, /texture2DProj\(tDiffuse/);
    assert.match(mirror.material.fragmentShader, /puddle/);
    const reflectedCamera = mirror.getReflectionCamera(new THREE.PerspectiveCamera());
    assert.equal(reflectedCamera.layers.isEnabled(1), true);
    assert.equal(reflectedCamera.layers.isEnabled(0), false);
  } finally {
    mirror.getRenderTarget().dispose();
    mirror.material.dispose();
    geometry.dispose();
  }
});

test('foto memperbarui pantulan dengan resolusi lebih tinggi lalu memulihkan render target', async () => {
  const sizes = [];
  const mirror = { width: 384, height: 216, setSize(w, h) { sizes.push([w, h]); this.width = w; this.height = h; } };
  const renderer = {
    getContext: () => ({ isContextLost: () => false }),
    getSize: (out) => out.set(800, 450),
    getPixelRatio: () => 1,
    setDrawingBufferSize() {},
    setRenderTarget() {},
    render() {},
    domElement: { toBlob(callback) { callback(new Blob(['foto'], { type: 'image/png' })); } },
  };
  const post = new PostFX(renderer);
  post.setSize(800, 450);
  post.reflection = { visible: true, forceUpdate: false, getRenderTarget: () => mirror };
  try {
    const photo = await post.capture(new THREE.Scene(), new THREE.PerspectiveCamera(), 0, 0);
    assert.equal(photo.type, 'image/png');
    assert.deepEqual(sizes, [[1152, 648], [384, 216]]);
    assert.equal(post.reflection.forceUpdate, true, 'pratinjau berikutnya wajib merender pantulan segar');
  } finally {
    post.dispose();
  }
});

test('semburan air ban lebih padat pada Wet Race, genangan lebih deras; hujan rapat tanpa garis tebal', () => {
  const track = createTrack('tanjung');
  const fx = new SurfaceFX(new THREE.Scene(), track);
  const spot = puddlesForTrack(track)[1];
  const pose = track.pose(spot.s, spot.d);
  const bike = { x: pose.x, z: pose.z, course: pose.heading, speed: 32, lean: 0, slip: 0 };
  const rear = () => ({ key: 'rear', acc: {}, seen: false });
  try {
    fx.setWet(true);
    fx.loc.s = spot.s; fx.loc.d = spot.d;
    fx.emitWater(rear(), pose.x, pose.z, 1, bike, SURFACE.TRACK);
    const deep = fx.drops.count;
    const deepMist = fx.spray.items.length;
    assert.ok(deep >= 760 && deepMist >= 240, 'ban dalam genangan melempar fan air dan mist yang padat');
    assert.ok(fx.drops.max >= 1600 && fx.drops.max <= 1800, 'kolam desktop menampung semburan AI dan pemain');
    assert.ok(fx.spray.max >= 600 && fx.spray.max <= 700, 'mist desktop tetap terikat');
    assert.equal(fx.drops.mesh.material.transparent, true);
    assert.equal(fx.drops.mesh.isInstancedMesh, undefined, 'bukan bola/kerikil 3D yang kaku');
    assert.equal(fx.drops.mesh.geometry.index.count, 6, 'filament billboard bertekstur lunak');
    assert.match(fx.drops.mesh.material.vertexShader, /velocity/);
    assert.match(fx.drops.mesh.material.vertexShader, /vec2 across = vec2\(along\.y, -along\.x\)/,
      'quad filament menghadap kamera: basis CCW tidak terpangkas back-face culling');
    assert.equal(fx.drops.mesh.material.side, THREE.FrontSide);
    assert.ok(fx.drops.mesh.material.uniforms.opacity.value > 0.3
      && fx.drops.mesh.material.uniforms.opacity.value < 0.65,
      'filament terlihat namun tetap tembus pandang, bukan serpihan putih');
    assert.equal(fx.drops.expireOnImpact, true, 'air tidak membeku menjadi batu di aspal');
    assert.match(fx.spray.mesh.material.fragmentShader, /wisp = exp/, 'mist berupa untaian, bukan cakram asap');
    assert.ok(fx.spray.drag < fx.dust.drag, 'kabut air tertahan di belakang ban; debu gravel tidak berubah');
    const forwardMist = (item, speed) => item.vx * Math.sin(bike.course) + item.vz * Math.cos(bike.course)
      > speed - 6;
    assert.ok(fx.spray.items.every((item) => forwardMist(item, bike.speed)),
      'kabut mengikuti slipstream pada kecepatan menengah');
    assert.ok(fx.spray.items.some((item) => item.y > 0.35 && item.vy > 2.8),
      'semburan belakang naik melewati roda, bukan hanya tersembunyi di aspal');
    const fanSides = [0, 0];
    for (let i = 0; i < deep; i++) {
      const o = i * 21;
      assert.ok(fx.drops.data[o + 12] <= 0.026, 'lebar filament air kecil');
      assert.ok(fx.drops.data[o + 13] > fx.drops.data[o + 12] * 2, 'tetes memanjang, bukan kepingan besar');
      const along = fx.drops.data[o + 3] * Math.sin(bike.course) + fx.drops.data[o + 5] * Math.cos(bike.course);
      assert.ok(along > bike.speed * 0.7 && along < bike.speed * 0.95,
        'tetes tetap dekat dengan ban cukup lama agar kipas terlihat dari chase cam');
      const sideways = -fx.drops.data[o + 3] * Math.cos(bike.course)
        + fx.drops.data[o + 5] * Math.sin(bike.course);
      if (sideways > 2.5) fanSides[0]++;
      if (sideways < -2.5) fanSides[1]++;
    }
    assert.ok(fanSides.every((n) => n > deep * 0.12),
      'air dari belakang melebar ke kedua sisi, tidak tertutup ban di kamera chase');
    assert.ok(fx.spray.items.some((item) => Math.abs(-item.vx * Math.cos(bike.course)
      + item.vz * Math.sin(bike.course)) > 1.5), 'mist tipis juga mengikuti kipas air');
    fx.clear();
    fx.loc.s = spot.s; fx.loc.d = spot.d;
    fx.emitWater(rear(), pose.x, pose.z, 1, { ...bike, speed: 65 }, SURFACE.TRACK);
    assert.ok(fx.drops.count > deep * 1.35 && fx.spray.items.length > deepMist * 1.35,
      'fan air bertambah padat pada kecepatan balap tinggi tanpa menambah ketika diam');
    assert.ok(fx.spray.items.every((item) => forwardMist(item, 65)),
      'mist kecepatan tinggi tidak langsung hilang di bawah chase cam');
    fx.clear();
    fx.loc.s = 0; fx.loc.d = 0;
    const plain = track.pose(0);
    fx.emitWater(rear(), plain.x, plain.z, 1, bike, SURFACE.TRACK);
    const plainDrops = fx.drops.count;
    const plainMist = fx.spray.items.length;
    assert.ok(plainDrops >= 240 && plainMist >= 76, 'ban di aspal hujan biasa terus mengirim air, bukan hanya di genangan');
    assert.ok(deep > plainDrops * 3, 'genangan masih menghasilkan jauh lebih banyak percikan');
    assert.ok(deepMist > plainMist * 3, 'kabut di luar genangan masih lebih ringan');
    fx.clear();
    fx.emitWater(rear(), plain.x, plain.z, 1, { ...bike, speed: 0 }, SURFACE.TRACK);
    assert.equal(fx.drops.count, 0, 'ban diam tidak menyemprot air');
    fx.clear();
    fx.spawnWater(plain.x, plain.z, true, bike, 0);
    fx.drops.data[1] = 0.02;
    fx.drops.data[4] = -1;
    fx.integrate(0.05);
    assert.equal(fx.drops.count, 0, 'tetes hilang saat menyentuh aspal, bukan meninggalkan kerikil air');
    fx.rain.update(1 / 60, bike);
    assert.equal(fx.rain.mesh.visible, true);
    assert.ok(fx.rain.max >= 1500 && fx.rain.max <= 1700, 'guyuran jauh lebih rapat di desktop');
    assert.ok(fx.rain.lengths.every((length) => length >= 0.28 && length <= 0.6));
    assert.equal(fx.rain.geometry.attributes.position.count, fx.rain.max * 4);
    const alpha = fx.rain.geometry.attributes.fade;
    for (let i = 0; i < fx.rain.max; i++) {
      const o = i * 12;
      assert.ok(Math.hypot(fx.rain.positions[o] - bike.x, fx.rain.positions[o + 2] - bike.z) <= 15.001,
        'tetes hujan terpusat di sekitar motor, bukan jauh dari kamera');
      assert.equal(alpha.getX(i * 4), 0, 'pangkal hujan memudar');
      assert.equal(alpha.getX(i * 4 + 3), 0, 'ujung hujan memudar');
      assert.ok(alpha.getX(i * 4 + 1) < 0.28, 'tetap berupa streak tipis, bukan garis putih tebal');
    }
  } finally {
    fx.dispose();
  }
});

test('anggaran partikel perangkat sentuh tetap ringan walau hujan deras', () => {
  const original = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true });
  const track = createTrack('sentul');
  const fx = new SurfaceFX(new THREE.Scene(), track);
  try {
    assert.ok(fx.rain.max >= 900 && fx.rain.max < 1000, 'hujan lebih deras, tetapi pool mobile tetap terbatas');
    assert.equal(fx.density, 0.55, 'semburan ban mobile berbagi budget lebih hemat');
    assert.ok(fx.drops.max <= 1200 && fx.spray.max <= 400, 'kolam partikel terikat, tanpa alokasi baru per frame');
    fx.setWet(true);
    for (let frame = 0; frame < 18; frame++) {
      for (let rider = 0; rider < 5; rider++) {
        const s = 210 + rider * 8 + frame * (32 / 30);
        const p = track.pose(s);
        const bike = { x: p.x, z: p.z, course: p.heading, speed: 32, slip: 0, lean: 0,
          wheelie: 0, throttle: 0.8, brake: 0, brakeR: 0, wheelspin: 0 };
        const hint = Math.floor(s / track.ds) % track.N;
        if (rider === 0) fx.update(1 / 30, bike, hint);
        else fx.emitRivalWater(1 / 30, bike, hint, rider);
      }
    }
    assert.ok(fx.drops.count > 100 && fx.drops.count < fx.drops.max,
      'lima motor mobile menyembur terus tanpa memenuhi kolam filament');
    assert.ok(fx.spray.items.length > 20 && fx.spray.items.length < fx.spray.max,
      'kabut dari lima motor tetap dalam budget mobile');
    fx.setWet(false);
    assert.equal(fx.drops.count, 0, 'partikel lima motor bersih saat kembali ke Normal');
  } finally {
    fx.dispose();
    globalThis.matchMedia = original;
  }
});

test('percikan ban, kabut belakang motor dan hujan hanya hidup di Wet Race; replay beku saat jeda', () => {
  const track = createTrack('samudra');
  const fx = new SurfaceFX(new THREE.Scene(), track);
  const pose = track.pose(140, 0);
  const i = Math.floor(140 / track.ds) % track.N;
  const bike = {
    x: pose.x, z: pose.z, course: Math.atan2(pose.tx, pose.tz),
    speed: 32, slip: 0, wheelie: 0, lean: 0, throttle: 0.7, brake: 0, brakeR: 0, wheelspin: 0,
  };
  try {
    fx.update(1 / 30, bike, i);
    assert.equal(fx.drops.count, 0);
    assert.equal(fx.spray.items.length, 0);
    assert.equal(fx.rain.mesh.visible, false);

    fx.setWet(true);
    for (let n = 0; n < 20; n++) fx.update(1 / 30, bike, i);
    assert.ok(fx.drops.count > 0, 'air dari ban depan dan belakang');
    assert.ok(fx.spray.items.length > 0, 'kabut air naik ke buritan motor');
    assert.equal(fx.rain.mesh.visible, true);
    const count = fx.drops.count;
    const rainBeforePause = fx.rain.positions.slice(0, 12);
    fx.update(0, bike, i);
    assert.equal(fx.drops.count, count, 'replay pause/foto tidak menumbuhkan atau memindahkan air');
    assert.deepEqual(fx.rain.positions.slice(0, 12), rainBeforePause, 'hujan juga membeku saat jeda');
    fx.emitRivalWater(1 / 30, bike, i, 1);
    assert.equal(fx.rivalWheels.size, 1, 'lawan memakai pool air bersama');
    fx.emitRivalWater(1 / 30, { ...bike, wheelie: -0.1 }, i, 2);
    assert.equal(fx.rivalWheels.get(2)[0].acc.water, undefined, 'ban belakang terangkat tidak menyemprot');
    assert.ok(fx.rivalWheels.get(2)[1].acc.water > 0, 'ban depan yang menapak masih membelah air');

    fx.setWet(false);
    assert.equal(fx.drops.count, 0);
    assert.equal(fx.spray.items.length, 0);
    assert.equal(fx.rivalWheels.size, 0);
    assert.equal(fx.rain.mesh.visible, false);
    fx.update(1 / 30, bike, i);
    assert.equal(fx.drops.count, 0, 'kembali Normal tidak bocor semprotan lama');
  } finally {
    fx.dispose();
  }
});

test('hujan replay mengisi frustum TV/heli jauh, mengikuti cut dan tetap beku saat jeda', () => {
  const track = createTrack('tanjung');
  const fx = new SurfaceFX(new THREE.Scene(), track);
  const s = 280;
  const pose = track.pose(s);
  const bike = {
    x: pose.x, z: pose.z, course: pose.heading, speed: 38,
    slip: 0, lean: 0, wheelie: 0, throttle: 0.8, brake: 0, brakeR: 0, wheelspin: 0,
  };
  const hint = Math.floor(s / track.ds) % track.N;
  const camera = new THREE.PerspectiveCamera(7, 16 / 9, 0.12, 4200);
  const visibleRain = () => {
    const p = new THREE.Vector3();
    let visible = 0;
    for (let n = 0; n < fx.rain.max; n++) {
      const o = n * 12;
      p.set(fx.rain.positions[o], fx.rain.positions[o + 1], fx.rain.positions[o + 2]);
      const distance = p.distanceTo(camera.position);
      p.project(camera);
      if (distance > 1.6 && distance < 29 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1) visible++;
    }
    return visible;
  };
  try {
    fx.setWet(true);
    camera.position.set(bike.x + 175, 5, bike.z + 110);
    camera.lookAt(bike.x, 0.8, bike.z);
    fx.update(1 / 60, bike, hint, camera, true);
    assert.ok(visibleRain() > 120, `kamera TV jauh melihat ${visibleRain()} tetes`);
    assert.ok(fx.rain.positions.some((p) => p !== 0));
    const rainBeforePause = fx.rain.positions.slice();
    const droplets = fx.drops.count;
    fx.update(0, bike, hint, camera);
    assert.deepEqual(fx.rain.positions, rainBeforePause, 'pause tidak memindah hujan');
    assert.equal(fx.drops.count, droplets, 'pause tidak menumbuhkan air ban');

    camera.fov = 24;
    camera.updateProjectionMatrix();
    camera.position.set(bike.x + 23, 22, bike.z + 25);
    camera.lookAt(bike.x, 0.8, bike.z);
    fx.update(0, bike, hint, camera, true);
    assert.ok(visibleRain() > 120, `cut ke heli langsung mengisi ${visibleRain()} tetes walau jeda`);
    assert.notDeepEqual(fx.rain.positions.slice(0, 12), rainBeforePause.slice(0, 12));
    assert.equal(fx.drops.count, droplets, 'cut kamera tidak membuang partikel ban');

    for (let n = 0; n < 12; n++) fx.update(1 / 60, bike, hint, camera);
    assert.ok(visibleRain() > 80, 'hujan terus terlihat sesudah bergerak');
    assert.ok(fx.drops.count > droplets, 'ban masih menyemprot saat replay berjalan');
    assert.ok(fx.rain.positions.length === fx.rain.max * 12, 'pool hujan tidak bertambah');
  } finally {
    fx.dispose();
  }
});
