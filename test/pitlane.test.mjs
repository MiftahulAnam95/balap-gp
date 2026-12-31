import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTrack, HALF_WIDTH, SAMUDRA_BATIK_GAP, SAMUDRA_PAINT_WIDTH, SURFACE } from '../src/game/track.js';
import { BikePhysics } from '../src/game/physics.js';
import { BATIK_RED } from '../src/game/textures.js';
import { mockImageElement } from './helpers/mockImageElement.mjs';

// Lingkungan 3D sungguhan, dengan canvas dan pemanggangan WebGL disubstitusi.
const gradient = { addColorStop() {} };
const context = new Proxy({}, {
  get: (_, k) => {
    if (k === 'createImageData' || k === 'getImageData') return (a, b, c, d) => ({ data: new Uint8ClampedArray(4 * (c ?? a) * (d ?? b)) });
    if (k === 'measureText') return () => ({ width: 10 });
    if (/Gradient|Pattern/.test(String(k))) return () => gradient;
    return () => {};
  },
  set: () => true,
});
// TextureLoader juga perlu elemen img; simulasikan load agar material menunjuk aset lokal.
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  createElementNS: (_namespace, tag) => tag === 'img' ? mockImageElement() : null,
};
THREE.CubeCamera.prototype.update = () => {};
THREE.PMREMGenerator.prototype.fromScene = () => ({ texture: null, dispose() {} });
THREE.PMREMGenerator.prototype.dispose = () => {};
const { buildEnvironment } = await import('../src/game/environment.js');

const ids = ['tanjung', 'samudra', 'sentul'];

// Semua pit memotong garis start, lalu menyatu kembali sebelum tikungan pertama.
test('pit entry, garasi, pitwall, dan pit exit ada di ketiga sirkuit', () => {
  for (const id of ids) {
    const track = createTrack(id);
    const { pit, pitlane, N, ds } = track;
    assert.ok(pit && pitlane && pitlane.side === 0, `${id}: pitlane di kiri lurus utama`);
    assert.ok(pit.sEntry0 < pit.sWall0 && pit.sWall0 < pit.sGar0 && pit.sGar0 < pit.sGar1 &&
      pit.sGar1 < pit.sWall1 && pit.sWall1 < pit.sMerge && pit.sMerge < pit.sExit1, `${id}: urutan jalur benar`);
    assert.ok(pit.active.reduce((n, a) => n + a, 0) > 300, `${id}: jalan pit terhubung`);
    assert.ok(pit.wall.reduce((n, a) => n + a, 0) > 200, `${id}: pemisah ada`);
    assert.ok(pit.garages.reduce((n, a) => n + a, 0) > 200, `${id}: apron garasi ada`);
    for (const s of [pit.sGar0 + 15, (pit.sGar0 + pit.sGar1) / 2, pit.sGar1 - 15]) {
      const i = Math.floor(((s % track.length) + track.length) % track.length / ds) % N;
      assert.equal(pit.active[i], 1, `${id}: jalan pit di ${s}`);
      assert.equal(pit.wall[i], 1, `${id}: pitwall di ${s}`);
      assert.equal(pit.garages[i], 1, `${id}: garasi di ${s}`);
      assert.equal(track.surfaceAt(i, -17), SURFACE.TRACK, `${id}: aspal pit di ${s}`);
      assert.ok(track.sides[0].wall[i] > Math.abs(pit.out[i]), `${id}: pagar luar tidak menutupi pit`);
    }
    const entry = Math.floor(((pit.sEntry0 + 16) % track.length) / ds);
    const exit = Math.floor(((pit.sExit1 - 16) % track.length) / ds);
    assert.equal(pit.active[entry], 1, `${id}: jalur masuk`);
    assert.equal(pit.active[exit], 1, `${id}: jalur keluar`);
    assert.equal(pit.wall[entry], 0, `${id}: pintu masuk terbuka`);
    assert.equal(pit.wall[exit], 0, `${id}: pintu keluar terbuka`);
  }
});

test('aspal antara pitwall dan trek adalah run-off (bukan rumput) di semua sirkuit', () => {
  for (const id of ids) {
    const track = createTrack(id);
    const { pit } = track;
    for (const s of [pit.sWall0 + 8, pit.sGar0 + 15, (pit.sGar0 + pit.sGar1) / 2, pit.sWall1 - 8]) {
      const i = Math.floor((s % track.length) / track.ds) % track.N;
      assert.equal(pit.wall[i], 1, `${id}: pitwall ada di ${s}`);
      assert.equal(track.surfaceAt(i, -HALF_WIDTH + 0.05), SURFACE.TRACK, 'garis trek tetap aspal utama');
      for (const d of [-HALF_WIDTH - 0.02, (pit.wallIn[i] - HALF_WIDTH) / 2, pit.wallIn[i] + 0.05]) {
        assert.equal(track.surfaceAt(i, d), SURFACE.RUNOFF, `${id}: d=${d.toFixed(2)} di depan pitwall`);
      }
      assert.equal(track.surfaceAt(i, pit.out[i] + 1), SURFACE.TRACK, 'jalan pit tetap aspal');
      assert.notEqual(track.surfaceAt(i, HALF_WIDTH + 13), SURFACE.RUNOFF, 'sisi kanan tidak boleh menjadi aspal pit');
    }
    const s = (pit.sGar0 + pit.sGar1) / 2;
    const bike = new BikePhysics(track, 'moto3');
    bike.placeAt(s, -9);
    const input = { throttle: 0, brake: 0, rearBrake: 0, steer: 0 };
    bike.step(1 / 120, input);
    assert.equal(bike.surface, SURFACE.RUNOFF, `${id}: motor benar-benar membaca aspal run-off`);
    bike.step(1 / 120, input);
    assert.equal(bike.offLean, 0, `${id}: lean tidak dibatasi seperti di rumput`);
  }
});

test('dinding pemisah nyata memiliki panel vertikal yang menghadap kedua jalur', () => {
  for (const id of ids) {
    const track = createTrack(id);
    const scene = new THREE.Scene();
    const env = buildEnvironment(track, {}, scene);
    env.root.updateMatrixWorld(true);
    const trackFace = env.root.getObjectByName('Pitwall track face');
    const pitFace = env.root.getObjectByName('Pitwall pit face');
    const top = env.root.getObjectByName('Pitwall top');
    assert.ok(trackFace && pitFace && top, `${id}: tiga permukaan dinding`);
    assert.ok(trackFace.geometry.index.count > track.pit.wall.reduce((n, a) => n + a, 0) * 4, `${id}: panel sisi lintasan memiliki segitiga`);
    assert.ok(pitFace.geometry.index.count > 0 && top.geometry.index.count > 0, `${id}: sisi pit dan atap`);
    assert.equal(trackFace.material.side, THREE.FrontSide, `${id}: panel opak, bukan pagar transparan`);
    assert.equal(pitFace.material.transparent, false, `${id}: sisi pit opak`);
    assert.equal(trackFace.material, pitFace.material, `${id}: satu sponsor di kedua sisi dinding`);
    assert.equal(trackFace.material.name, 'GPART.ID · @grandprixart.id', `${id}: sponsor GPART di pitwall`);
    assert.match(trackFace.material.map.image.src, /\/src\/assets\/gpart-pitwall\.png$/, `${id}: memakai gambar sponsor lokal`);
    assert.equal(trackFace.material.map.colorSpace, THREE.SRGBColorSpace, `${id}: warna gambar tidak berubah`);
    assert.equal(trackFace.material.map.wrapS, THREE.RepeatWrapping, `${id}: sponsor berulang sepanjang dinding`);
    assert.equal(trackFace.material.map.flipY, true, `${id}: logo dan handle tetap tegak`);
    const frontUV = trackFace.geometry.attributes.uv;
    const backUV = pitFace.geometry.attributes.uv;
    assert.ok(frontUV.getX(2) > frontUV.getX(0), `${id}: logo mengikuti panjang dinding`);
    assert.equal(frontUV.getX(0), frontUV.getX(1), `${id}: bukan satu kolom warna yang ditarik sepanjang wall`);
    assert.equal(frontUV.getY(0), 1, `${id}: tepi atas logo menghadap atas dari trek`);
    assert.equal(frontUV.getY(1), 0, `${id}: tepi bawah logo menghadap bawah dari trek`);
    assert.equal(backUV.getY(0), 0, `${id}: tepi bawah logo menghadap bawah dari pit`);
    assert.equal(backUV.getY(1), 1, `${id}: tepi atas logo menghadap atas dari pit`);
    assert.ok(backUV.getX(2) < backUV.getX(0), `${id}: tulisan sisi pit tidak dicerminkan`);
    assert.ok(frontUV.getX(track.N * 2) - frontUV.getX(0) > 30, `${id}: sponsor menutupi seluruh panjang pitwall`);

    // Raycast dari 0,55 m di kedua jalan: panel tidak boleh terlihat hanya dari belakang.
    const pit = track.pit;
    for (const s of [pit.sGar0 + 20, (pit.sGar0 + pit.sGar1) / 2, pit.sGar1 - 20]) {
      const i = Math.floor((s % track.length) / track.ds) % track.N;
      const a = track.pose(s, pit.wallIn[i] + 2);
      const b = track.pose(s, pit.wallOut[i] - 2);
      const from = new THREE.Vector3(a.x, 0.55, a.z);
      const to = new THREE.Vector3(b.x, 0.55, b.z);
      const direction = to.clone().sub(from);
      const ray = new THREE.Raycaster(from, direction.clone().normalize(), 0, direction.length());
      assert.ok(ray.intersectObject(trackFace).length, `${id}: panel terlihat dari trek pada s=${s}`);
      ray.set(to, direction.negate().normalize());
      assert.ok(ray.intersectObject(pitFace).length, `${id}: panel terlihat dari pit pada s=${s}`);
    }
    assert.ok(env.root.userData.pitlane.built >= 10, `${id}: deretan garasi benar-benar terbangun (${env.root.userData.pitlane.built})`);
    env.root.removeFromParent();
    env.dispose();
  }
});

test('marka merah dan hijau Samudra benar-benar tampak di kiri/kanan setelah garis, tanpa menutup pit', () => {
  const track = createTrack('samudra');
  const scene = new THREE.Scene();
  const env = buildEnvironment(track, {}, scene);
  env.root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 5);
  const hit = (mesh, i, d) => {
    const at = track.pose(i * track.ds, d);
    ray.ray.origin.set(at.x, 3, at.z);
    return ray.intersectObject(mesh).length > 0;
  };
  try {
    for (const sd of track.sides) {
      const side = sd.dir < 0 ? 'left' : 'right';
      const red = env.root.getObjectByName(`Samudra red run-off ${side}`);
      const green = env.root.getObjectByName(`Samudra green track limit ${side}`);
      assert.ok(red?.isMesh && green?.isMesh, `${side}: dua pita memang dibangun`);
      assert.ok(red.geometry.index.count > track.N * 4, `${side}: cat merah menyambung hampir satu lap`);
      assert.ok(green.geometry.index.count > 500, `${side}: beberapa sektor hijau terlihat`);
      assert.equal(red.material.color.getHex(), new THREE.Color(BATIK_RED).getHex(), 'merah sama dengan garis batik');
      assert.equal(green.material.color.getHex(), 0x2fca6a, 'hijau sedikit lebih gelap');
      assert.equal(red.material.map, null, 'cat tidak teredup tekstur aspal gelap');
      assert.equal(green.material.map, null, 'hijau tidak teredup tekstur aspal gelap');
      const plain = Math.round(1400 / track.ds);
      const colored = track.corners[4].apex; // tikungan 5
      const inner = (i, offset) => sd.dir * (HALF_WIDTH + sd.kerb[i] + offset);
      assert.ok(hit(red, plain, inner(plain, 0.45)), `${side}: merah pada sektor tanpa hijau`);
      assert.equal(hit(green, plain, inner(plain, 0.45)), false, `${side}: hijau bukan sepanjang putaran`);
      assert.ok(hit(green, colored, inner(colored, 0.45)), `${side}: hijau dekat garis tepi di T5`);
      assert.ok(hit(red, colored, inner(colored, 1.8)), `${side}: merah tersisa di luar hijau T5`);
      assert.equal(track.surfaceAt(colored, inner(colored, 0.45)), SURFACE.RUNOFF);
    }
    const pit = track.pit;
    const i = Math.floor(((pit.sGar0 + pit.sGar1) / 2 % track.length) / track.ds);
    const left = env.root.getObjectByName('Samudra red run-off left');
    assert.ok(hit(left, i, -9), 'marka merah di apron depan pitwall');
    const entry = Math.floor(((pit.sEntry0 + 12) % track.length) / track.ds);
    assert.equal(hit(left, entry, -8.5), false, 'mulut pitlane tidak tertutup cat merah');
    const greenLeft = env.root.getObjectByName('Samudra green track limit left');
    const batik = env.root.getObjectByName('Samudra batik run-off left');
    const asphalt = env.root.getObjectByName('Samudra asphalt run-off left');
    assert.ok(batik?.material.map && asphalt?.isMesh, 'batik di tikungan lain dan aspal run-off ada');
    const t1 = track.corners[0].apex;
    assert.equal(hit(batik, t1, -12), false, 'T1 tidak lagi memiliki motif batik');
    assert.ok(hit(asphalt, t1, -17), 'T1 tetap beralas aspal di bekas motif');
    assert.equal(track.surfaceAt(t1, -17), SURFACE.RUNOFF, 'T1: aspal tampak dan fisika konsisten');
    const t10 = track.corners[9].apex;
    const batikBegin = HALF_WIDTH + track.sides[0].kerb[t10] + SAMUDRA_PAINT_WIDTH + SAMUDRA_BATIK_GAP;
    assert.ok(hit(batik, t10, -(batikBegin + 2)), 'T10: motif masih tampak setelah cat merah');
    assert.equal(hit(left, t10, -(batikBegin + 2)), false, 'cat merah tidak ditumpuk di atas batik');
    assert.equal(hit(batik, t10, -(HALF_WIDTH + 1.8)), false, 'motif tidak masuk ke pita cat');
    assert.equal(left.material.roughness, batik.material.roughness, 'cat dan motif sama karakter permukaannya');
    for (const turn of [15, 16, 17]) {
      const i = track.corners[turn - 1].apex;
      const sd = track.sides[turn === 17 ? 1 : 0];
      const side = sd.dir < 0 ? 'left' : 'right';
      const motif = env.root.getObjectByName(`Samudra batik run-off ${side} final`);
      const flare = env.root.getObjectByName(`Samudra red batik flare ${side}`);
      const base = HALF_WIDTH + sd.kerb[i] + SAMUDRA_PAINT_WIDTH + SAMUDRA_BATIK_GAP;
      assert.ok(motif?.material.map && flare?.isMesh, `T${turn}: motif dan perluasan merah sisi luar terlihat`);
      assert.ok(hit(motif, i, sd.dir * (base + 2)), `T${turn}: motif dirender di atas aspal`);
      assert.ok(hit(flare, i, sd.dir * (base + sd.batik[i] + 2)), `T${turn}: flare merah di luar motif`);
      assert.equal(hit(flare, i, sd.dir * (base + 2)), false, `T${turn}: flare tidak menutup garis motif`);
      assert.equal(flare.material, left.material, `T${turn}: warna flare dan cat tepi sama`);
      assert.equal(track.surfaceAt(i, sd.dir * (base + sd.batik[i] + 2)), SURFACE.RUNOFF,
        `T${turn}: fisika aspal hingga di luar pita`);
    }
    env.setCondition('wet');
    const wetRed = new THREE.Color(BATIK_RED).multiply(new THREE.Color(0xd9d9d9));
    assert.equal(left.material.color.getHex(), wetRed.getHex(), 'saat hujan merah polos ikut meredup');
    assert.equal(batik.material.color.getHex(), 0xd9d9d9, 'motif menerima tint basah yang sama');
    assert.equal(left.material.roughness, batik.material.roughness, 'kekasaran dua merah tetap sama saat basah');
    assert.equal(greenLeft.material.color.getHex(), 0x259959, 'hijau basah masih terlihat');
    env.setCondition('day');
    assert.equal(left.material.color.getHex(), new THREE.Color(BATIK_RED).getHex(), 'siang kembali merah batik');
    assert.equal(batik.material.color.getHex(), 0xffffff, 'motif pulih setelah basah');
    assert.equal(greenLeft.material.color.getHex(), 0x2fca6a, 'siang kembali hijau sedang');
  } finally {
    env.root.removeFromParent();
    env.dispose();
  }
});
