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

test('semburan ban berupa filament air, genangan terbatas memberi volume; hujan lebih deras tanpa garis tebal', () => {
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
    assert.ok(deep > 100 && deepMist > 15, 'ban dalam genangan melempar lebih banyak air');
    assert.equal(fx.drops.mesh.material.transparent, true);
    assert.equal(fx.drops.mesh.isInstancedMesh, undefined, 'bukan bola/kerikil 3D yang kaku');
    assert.equal(fx.drops.mesh.geometry.index.count, 6, 'filament billboard bertekstur lunak');
    assert.match(fx.drops.mesh.material.vertexShader, /velocity/);
    assert.ok(fx.drops.mesh.material.uniforms.opacity.value < 0.75, 'filament masih tembus pandang');
    assert.equal(fx.drops.expireOnImpact, true, 'air tidak membeku menjadi batu di aspal');
    assert.match(fx.spray.mesh.material.fragmentShader, /wisp = exp/, 'mist berupa untaian, bukan cakram asap');
    for (let i = 0; i < deep; i++) {
      const o = i * 21;
      assert.ok(fx.drops.data[o + 12] <= 0.026, 'lebar filament air kecil');
      assert.ok(fx.drops.data[o + 13] > fx.drops.data[o + 12] * 2, 'tetes memanjang, bukan kepingan besar');
      const along = fx.drops.data[o + 3] * Math.sin(bike.course) + fx.drops.data[o + 5] * Math.cos(bike.course);
      assert.ok(along > bike.speed * 0.5 && along < bike.speed * 0.83,
        'air terbawa aliran ban di belakang motor, tidak langsung tertinggal di belakang kamera');
    }
    fx.clear();
    fx.loc.s = 0; fx.loc.d = 0;
    const plain = track.pose(0);
    fx.emitWater(rear(), plain.x, plain.z, 1, bike, SURFACE.TRACK);
    assert.ok(fx.drops.count > 0, 'aspal basah biasa tetap punya film air');
    assert.ok(deep > fx.drops.count * 4, 'genangan menghasilkan jauh lebih banyak percikan');
    assert.ok(deepMist > fx.spray.items.length * 4, 'kabut di luar genangan lebih ringan');
    fx.clear();
    fx.spawnWater(plain.x, plain.z, true, bike, 0);
    fx.drops.data[1] = 0.02;
    fx.drops.data[4] = -1;
    fx.integrate(0.05);
    assert.equal(fx.drops.count, 0, 'tetes hilang saat menyentuh aspal, bukan meninggalkan kerikil air');
    fx.rain.update(1 / 60, bike);
    assert.equal(fx.rain.mesh.visible, true);
    assert.ok(fx.rain.max >= 800, 'ratusan streak halus membuat guyuran lebih terasa di desktop');
    assert.ok(fx.rain.lengths.every((length) => length >= 0.23 && length <= 0.52));
    assert.equal(fx.rain.geometry.attributes.position.count, fx.rain.max * 4);
    const alpha = fx.rain.geometry.attributes.fade;
    for (let i = 0; i < fx.rain.max; i++) {
      assert.equal(alpha.getX(i * 4), 0, 'pangkal hujan memudar');
      assert.equal(alpha.getX(i * 4 + 3), 0, 'ujung hujan memudar');
      assert.ok(alpha.getX(i * 4 + 1) < 0.24, 'bukan garis putih tebal');
    }
  } finally {
    fx.dispose();
  }
});

test('anggaran partikel perangkat sentuh tetap ringan walau hujan deras', () => {
  const original = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true });
  const fx = new SurfaceFX(new THREE.Scene(), createTrack('sentul'));
  try {
    assert.ok(fx.rain.max >= 500 && fx.rain.max < 600, 'lebih deras daripada sebelumnya, masih dibatasi di mobile');
    assert.equal(fx.density, 0.55, 'semburan ban mobile berbagi budget lebih hemat');
    assert.ok(fx.drops.max <= 1200 && fx.spray.max <= 400, 'kolam partikel terikat, tanpa alokasi baru per frame');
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
