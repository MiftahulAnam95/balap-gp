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
    const dir = id === 'sentul' ? 1 : -1;
    assert.ok(pit && pitlane && pit.side === dir && pitlane.side === (dir > 0 ? 1 : 0),
      `${id}: pitlane di sisi yang benar`);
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
      assert.equal(track.surfaceAt(i, dir * 17), SURFACE.TRACK, `${id}: aspal pit di ${s}`);
      assert.ok(track.sides[pitlane.side].wall[i] > Math.abs(pit.out[i]), `${id}: pagar luar tidak menutupi pit`);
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
    const D = pit.side;
    for (const s of [pit.sWall0 + 8, pit.sGar0 + 15, (pit.sGar0 + pit.sGar1) / 2, pit.sWall1 - 8]) {
      const i = Math.floor((s % track.length) / track.ds) % track.N;
      assert.equal(pit.wall[i], 1, `${id}: pitwall ada di ${s}`);
      assert.equal(track.surfaceAt(i, D * (HALF_WIDTH - 0.05)), SURFACE.TRACK, 'garis trek tetap aspal utama');
      for (const d of [HALF_WIDTH + 0.02, (Math.abs(pit.wallIn[i]) + HALF_WIDTH) / 2,
        Math.abs(pit.wallIn[i]) - 0.05].map((offset) => D * offset)) {
        assert.equal(track.surfaceAt(i, d), SURFACE.RUNOFF, `${id}: d=${d.toFixed(2)} di depan pitwall`);
      }
      assert.equal(track.surfaceAt(i, pit.out[i] - D), SURFACE.TRACK, 'jalan pit tetap aspal');
      assert.notEqual(track.surfaceAt(i, -D * (HALF_WIDTH + 13)), SURFACE.RUNOFF,
        'sisi tribun tidak boleh menjadi aspal pit');
    }
    const s = (pit.sGar0 + pit.sGar1) / 2;
    const bike = new BikePhysics(track, 'moto3');
    bike.placeAt(s, D * 9);
    const input = { throttle: 0, brake: 0, rearBrake: 0, steer: 0 };
    bike.step(1 / 120, input);
    assert.equal(bike.surface, SURFACE.RUNOFF, `${id}: motor benar-benar membaca aspal run-off`);
    bike.step(1 / 120, input);
    assert.equal(bike.offLean, 0, `${id}: lean tidak dibatasi seperti di rumput`);
  }
});

test('motor di kedua sisi pitwall Sentul tertahan tanpa tembus atau teleport', () => {
  const track = createTrack('sentul');
  const { pit } = track;
  const s = (pit.sGar0 + pit.sGar1) / 2;
  const i = Math.floor((s % track.length) / track.ds) % track.N;
  for (const lane of ['race', 'pit']) {
    const d = lane === 'race' ? pit.wallIn[i] - 0.86 : pit.wallOut[i] + 0.86;
    const sign = lane === 'race' ? pit.side : -pit.side;
    const bike = new BikePhysics(track, 'moto3');
    bike.placeAt(s, d);
    bike.assist = false;
    bike.v = 10;
    bike.course = track.pose(s, d).heading - sign * 0.4;
    let touches = 0;
    for (let frame = 0; frame < 150; frame++) {
      const beforeX = bike.x, beforeZ = bike.z, beforeV = bike.v;
      bike.step(1 / 120, { throttle: 0.3, brake: 0, rearBrake: 0, steer: sign * 0.5 });
      if (bike.wallTouch) touches++;
      const wall = lane === 'race' ? pit.wallIn[bike.loc.i] : pit.wallOut[bike.loc.i];
      const gap = lane === 'race' ? pit.side * (wall - bike.loc.d) : pit.side * (bike.loc.d - wall);
      assert.ok(gap > 0.7, `${lane} frame ${frame}: motor tembus (${gap.toFixed(3)} m)`);
      assert.ok(Math.hypot(bike.x - beforeX, bike.z - beforeZ) < beforeV / 120 + 0.25,
        `${lane} frame ${frame}: koreksi tidak teleport`);
    }
    assert.ok(touches > 30, `${lane}: motor benar-benar mencapai tembok`);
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
    assert.equal(trackFace.material.name, 'GPART.ID · @grandprixart.id', `${id}: sponsor hanya menghadap trek`);
    assert.notEqual(trackFace.material, pitFace.material, `${id}: sisi pit bukan panel sponsor`);
    assert.equal(pitFace.material, top.material, `${id}: sisi pit sama-sama beton polos seperti atap dinding`);
    assert.equal(pitFace.material.map.wrapS, THREE.RepeatWrapping, `${id}: beton berulang sepanjang jalan pit`);
    assert.match(trackFace.material.map.image.src, /\/src\/assets\/gpart-pitwall\.png$/, `${id}: memakai gambar sponsor lokal`);
    assert.equal(trackFace.material.map.colorSpace, THREE.SRGBColorSpace, `${id}: warna gambar tidak berubah`);
    assert.equal(trackFace.material.map.wrapS, THREE.RepeatWrapping, `${id}: sponsor berulang sepanjang dinding`);
    assert.equal(trackFace.material.map.flipY, true, `${id}: logo dan handle tetap tegak`);
    const frontUV = trackFace.geometry.attributes.uv;
    const backUV = pitFace.geometry.attributes.uv;
    const D = track.pit.side;
    assert.ok(-D * (frontUV.getX(2) - frontUV.getX(0)) > 0, `${id}: logo mengikuti panjang dinding`);
    assert.equal(frontUV.getX(0), frontUV.getX(1), `${id}: bukan satu kolom warna yang ditarik sepanjang wall`);
    assert.equal(frontUV.getY(D < 0 ? 0 : 1), 1, `${id}: tepi atas logo menghadap atas dari trek`);
    assert.equal(frontUV.getY(D < 0 ? 1 : 0), 0, `${id}: tepi bawah logo menghadap bawah dari trek`);
    assert.equal(backUV.getX(0), backUV.getX(1), `${id}: beton pit tidak memanjang satu piksel`);
    assert.ok(Math.abs(backUV.getX(track.N * 2) - backUV.getX(0)) > 30,
      `${id}: beton diulang sepanjang pitwall, bukan logo kedua`);
    assert.ok(Math.abs(frontUV.getX(track.N * 2) - frontUV.getX(0)) > 30,
      `${id}: sponsor menutupi seluruh panjang sisi trek`);

    // Raycast dari 0,55 m di kedua jalan: panel tidak boleh terlihat hanya dari belakang.
    const pit = track.pit;
    for (const s of [pit.sGar0 + 20, (pit.sGar0 + pit.sGar1) / 2, pit.sGar1 - 20]) {
      const i = Math.floor((s % track.length) / track.ds) % track.N;
      const a = track.pose(s, pit.wallIn[i] - pit.side * 2);
      const b = track.pose(s, pit.wallOut[i] + pit.side * 2);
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

test('Sentul: pit kanan, tribun kiri, entry/exit menyatu dengan aspal sebelum T1', () => {
  const track = createTrack('sentul');
  const { pit } = track;
  const env = buildEnvironment(track, {}, new THREE.Scene());
  env.root.updateMatrixWorld(true);
  const road = env.root.getObjectByName('Pitlane asphalt');
  const connector = env.root.getObjectByName('Sentul pit connector asphalt');
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 5);
  const visible = (object, s, d) => {
    const p = track.pose(s, d);
    ray.ray.origin.set(p.x, 3, p.z);
    return ray.intersectObject(object).length > 0;
  };
  try {
    assert.equal(env.root.userData.pitlane.side, 1);
    assert.equal(env.root.userData.mainGrandstand.side, 0);
    assert.ok(env.root.userData.pitlane.built >= 10 && env.root.userData.mainGrandstand.built >= 6,
      'garasi dan tribun sungguh terbangun di sisi berlawanan');
    assert.ok(road?.isMesh && connector?.isMesh && connector.geometry.index.count > 500,
      'jalan pit dan apron penghubung dirender di sisi kanan');
    assert.ok(pit.sExit1 < track.length + track.corners[0].start * track.ds,
      'exit sudah melebur sebelum tikungan 1, bukan memotong sisi dalam apex');
    for (const s of [pit.sEntry0 + 8, pit.sSplit + 10, pit.sWall0 - 4,
      pit.sWall1 + 4, pit.sMerge + 4, pit.sExit1 - 8]) {
      const i = Math.floor((s % track.length) / track.ds) % track.N;
      const mid = (pit.in[i] + pit.out[i]) / 2;
      assert.equal(pit.active[i], 1, `s=${s.toFixed(0)}: jalan tersambung`);
      assert.ok(pit.in[i] < pit.out[i] && pit.in[i] > 0, 'pit sungguh di kanan');
      assert.equal(track.surfaceAt(i, mid), SURFACE.TRACK, 'lajur pit masih aspal');
      assert.ok(visible(road, s, mid), `s=${s.toFixed(0)}: aspal pit terlihat`);
      if (pit.in[i] > HALF_WIDTH + 0.15 && !pit.wall[i]) {
        const branch = (HALF_WIDTH + pit.in[i]) / 2;
        assert.equal(track.surfaceAt(i, branch), SURFACE.RUNOFF, 'sambungan tidak dianggap rumput');
        assert.ok(visible(connector, s, branch), `s=${s.toFixed(0)}: cabang tidak bolong`);
      }
    }
    // Lajur tidak melebar/melompat pada batas sampel ketika bercabang dan bergabung.
    for (const [a, b] of [[pit.sEntry0 + 2, pit.sWall0 - 2], [pit.sWall1 + 2, pit.sExit1 - 2]]) {
      for (let s = a; s < b - 2; s += track.ds) {
        const i = Math.floor((s % track.length) / track.ds) % track.N;
        const j = (i + 1) % track.N;
        assert.ok(Math.abs(pit.in[j] - pit.in[i]) < 0.9 && Math.abs(pit.out[j] - pit.out[i]) < 0.9,
          `s=${s.toFixed(0)}: geometri cabang mulus`);
      }
    }
  } finally {
    env.root.removeFromParent();
    env.dispose();
  }
});

test('Sentul: cat hijau tampak pada tikungan terpilih, tidak di pit, dan meredup saat basah', () => {
  const track = createTrack('sentul');
  const env = buildEnvironment(track, {}, new THREE.Scene());
  env.root.updateMatrixWorld(true);
  const left = env.root.getObjectByName('Sentul green track limit left');
  const right = env.root.getObjectByName('Sentul green track limit right');
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 5);
  const hit = (object, s, d) => {
    const p = track.pose(s, d);
    ray.ray.origin.set(p.x, 3, p.z);
    return ray.intersectObject(object).length > 0;
  };
  try {
    assert.ok(left?.geometry.index.count > 300 && right?.geometry.index.count > 300,
      'cat hijau terlihat di kedua sisi pada sektor berbeda');
    assert.equal(env.root.getObjectByName('Samudra red run-off left'), undefined,
      'Sentul tidak ikut mendapat cat merah Samudra');
    for (const turn of [2, 4, 5, 7, 8, 9]) {
      const c = track.corners[turn - 1];
      const sd = track.sides[c.dir > 0 ? 0 : 1];
      const i = c.apex;
      const d = sd.dir * (HALF_WIDTH + sd.kerb[i] + 0.75);
      assert.ok(hit(sd.dir < 0 ? left : right, i * track.ds, d), `T${turn}: hijau di atas aspal`);
    }
    for (const s of [track.pit.sEntry0 + 35, track.pit.sExit1 - 35]) {
      assert.equal(hit(right, s, HALF_WIDTH + 0.6), false, 'cat hijau tidak menutupi mulut pit');
    }
    env.setCondition('wet');
    assert.equal(right.material.color.getHex(), 0x259959, 'hijau saat basah tetap terbaca');
    env.setCondition('day');
    assert.equal(left.material.color.getHex(), 0x2fca6a, 'warna hijau pulih saat kering');
  } finally {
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
