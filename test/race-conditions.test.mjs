import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RACE_CONDITIONS, normalizeCondition, raceModeLabel, raceSessionLabel } from '../src/game/raceConditions.js';
import { SurfaceFX } from '../src/game/surfaceFx.js';
import { createTrack } from '../src/game/track.js';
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
    fx.update(0, bike, i);
    assert.equal(fx.drops.count, count, 'replay pause/foto tidak menumbuhkan atau memindahkan air');
    fx.emitRivalWater(1 / 30, bike, i, 1);
    assert.equal(fx.rivalWheels.size, 1, 'lawan memakai pool air bersama');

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
