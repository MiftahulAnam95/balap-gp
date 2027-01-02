import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RIDERS, findRider, ridersForClass } from '../src/game/riders.js';
import { Race, DEFAULT_RACE, RIVAL_COUNT } from '../src/game/race.js';
import { BikePhysics } from '../src/game/physics.js';
import { createTrack } from '../src/game/track.js';
import { RaceReplaySystem } from '../src/game/raceReplay.js';
import { loadPrefs } from '../src/prefs.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const EXPECTED = [
  ['marquez', 'Marc Márquez', 93, 'ducati', 'ducati.gltf'],
  ['quartararo', 'Fabio Quartararo', 20, 'yamaha', 'chassis103.gltf'],
  ['mir', 'Joan Mir', 36, 'honda', 'chassis102.gltf'],
  ['bezzecchi', 'Marco Bezzecchi', 72, 'aprilia', 'chassis105.gltf'],
  ['acosta', 'Pedro Acosta', 37, 'ktm', 'chassis108.gltf'],
];

test('MotoGP hanya berisi lima rider nyata, masing-masing satu motor pabrikan', () => {
  assert.deepEqual(RIDERS.map((r) => [r.id, r.name, r.number, r.bike, r.classId]),
    EXPECTED.map(([id, name, number, bike]) => [id, name, number, bike, 'motogp']));
  assert.equal(new Set(RIDERS.map((r) => r.number)).size, 5);
  assert.ok(RIDERS.every((r) => r.paint === false), 'tidak ada kloning berwarna dari Marc');
  assert.equal(ridersForClass('motogp'), RIDERS);
  for (const [id] of EXPECTED) assert.equal(findRider(id).id, id);
  for (const oldId of ['raka', 'dimas', 'bayu', 'arga', 'kenzo'])
    assert.equal(findRider(oldId).id, 'marquez', `${oldId} tidak boleh kembali sebagai rider fiksi`);
  assert.deepEqual(ridersForClass('moto2').map((r) => r.id), ['mario']);
  assert.deepEqual(ridersForClass('moto3').map((r) => r.id), ['veda']);
});

test('setiap rider memakai suit, helm, visor, boots, dan atlas yang sesuai', () => {
  const source = readFileSync(resolve(root, 'src/game/riderAssets.js'), 'utf8');
  const equipment = [
    ['marquez', 'marc', 'alpinestars', 'shoei', 'alpinestars', 'helmet078', 'visorClosed078', 'boots024'],
    ['quartararo', 'fabio', 'alpinestars', 'hjc', 'alpinestars', 'helmet065_nospoiler', 'visorClosed065_nospoiler', 'boots024'],
    ['mir', 'joan', 'dainese', 'kabuto', 'dainese', 'helmet055_spoiler', 'visorClosed055_spoiler', 'boots_047'],
    ['bezzecchi', 'marco', 'dainese', 'agv', 'dainese', 'helmet031_spoiler', 'visorClosed031_spoiler', 'boots_047'],
    ['acosta', 'pedro', 'alpinestars', 'alpinestars', 'alpinestars', 'helmet_003', 'visor_closed', 'boots024'],
  ];
  for (const [id, prefix, suitBrand, helmet, boots, helmetFile, visorFile, bootsFile] of equipment) {
    const rider = findRider(id);
    assert.deepEqual([rider.suit, rider.helmet, rider.boots], [suitBrand, helmet, boots], `${id}: perlengkapan sesuai merek rider`);
    assert.match(source, new RegExp(`${id}: \\[${prefix}SuitUrl, ${prefix}BootsUrl, ${prefix}HelmetUrl, ${prefix}VisorUrl\\]`),
      `${id}: empat atlas tekstur tetap milik rider sendiri`);
    const part = (path) => JSON.parse(readFileSync(resolve(root, `bahan 3d/shared/${path}.gltf`), 'utf8'));
    const suitFile = suitBrand === 'dainese' ? 'suit002_male' : 'suit001_male';
    const suit = part(`suit/${suitBrand}/${suitFile}`);
    const head = part(`helmet/${helmet}/${helmetFile}`);
    const visor = part(`helmet/${helmet}/${visorFile}`);
    const feet = part(`boots/${boots}/${bootsFile}`);
    assert.equal(suit.meshes[0].name, suitFile, `${id}: mesh suit benar-benar dari ${suitBrand}`);
    const suitBones = new Set(suit.skins[0].joints.map((node) => suit.nodes[node].name));
    for (const bone of ['pelvis', 'spine_01', 'spine_03', 'neckRoot', 'neck_01', 'helmet', 'hand_l', 'hand_r', 'foot_l', 'foot_r'])
      assert.ok(suitBones.has(bone), `${id}: suit ${suitBrand} memiliki bone ${bone} untuk pose dan kontak`);
    assert.equal(head.meshes[0].name, helmetFile, `${id}: mesh helm benar-benar dari ${helmet}`);
    assert.equal(visor.meshes[0].name, visorFile, `${id}: visor cocok dengan model helm`);
    assert.equal(feet.meshes[0].name, bootsFile, `${id}: mesh boots dari ${boots}`);
    for (const model of [head, visor])
      assert.ok(model.skins[0].joints.some((node) => model.nodes[node].name === 'helmet'), `${id}: bone helm untuk pose rider`);
    for (const side of ['l', 'r'])
      for (const bone of [`foot_${side}`, `ball_${side}`])
        assert.ok(feet.skins[0].joints.some((node) => feet.nodes[node].name === bone), `${id}: boots ${bone} untuk animasi/kontak aspal`);
  }
  for (const classId of ['moto2', 'moto3']) {
    const rider = ridersForClass(classId)[0];
    assert.equal(rider.suit, 'alpinestars', `${classId}: tetap memakai suit Alpinestars`);
  }
  assert.match(source, /const suitBrand = rider\.suit \?\? 'alpinestars'/);
  assert.match(source, /const suit = SUIT_MODELS\[suitBrand\]/);
  assert.match(source, /loadModelOnce\(suit\), loadModelOnce\(boots\)/);
  assert.match(source, /const helmetBrand = normalizeClass\(rider\.classId\) === 'motogp' \? rider\.helmet : 'arai'/);
  assert.match(source, /const bootBrand = rider\.boots \?\? 'alpinestars'/);
  for (const [variable, file] of [
    ['leaningAnimationUrl', 'leaning.anm'],
    ['leaningBrakingUrl', 'leaning_braking.anm'],
    ['leaningAcceleratingUrl', 'leaning_accelerating.anm'],
  ]) {
    assert.ok(source.includes(`import ${variable} from '../../rider animation/${file}?url'`));
  }
  assert.match(source, /return Promise\.all\(\[loadShared\(rider\), loadRiderTextures\(rider\), loadLeaningAnimation\(\),/);
  assert.match(source, /loadLeaningAnimation\('leaning braking'\), loadLeaningAnimation\('leaning accelerating'\)/);
  assert.match(source, /const \[source, textures, leaningAnimation, brakingAnimation, acceleratingAnimation\] = await preloadRiderAssets\(rider\)/);
});

test('Ducati Marc memakai livery004 4096px terbaru dari riders texture', () => {
  const ducati = readFileSync(resolve(root, 'src/game/ducatiModel.js'), 'utf8');
  assert.match(ducati, /import liveryUrl from '\.\.\/\.\.\/bahan 3d\/motogp\/riders texture\/Marc-Marquez\/livery004_d\.png\?url'/);
  assert.match(ducati, /textureUrls: \{ livery: liveryUrl, brake: brakeUrl/);
  const atlas = readFileSync(resolve(root, 'bahan 3d/motogp/riders texture/Marc-Marquez/livery004_d.png'));
  assert.equal(atlas.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.deepEqual([atlas.readUInt32BE(16), atlas.readUInt32BE(20)], [4096, 4096]);
});

test('pabrikan MotoGP punya livery UV sesuai atlas dan skeleton untuk animasi roda/setang', () => {
  const models = readFileSync(resolve(root, 'src/game/motogpModels.js'), 'utf8');
  for (const [, , , bike, model] of EXPECTED) {
    const path = resolve(root, `bahan 3d/motogp/bikes/${bike}/${model}`);
    const gltf = JSON.parse(readFileSync(path, 'utf8'));
    const names = new Set(gltf.materials.map((m) => m.name));
    for (const material of ['mat_livery001', 'mat_tyre001_001', 'mat_cockpit001', 'mat_gauge001'])
      assert.ok(names.has(material), `${bike}: material ${material} ada`);
    const bones = new Set(gltf.nodes.map((n) => n.name));
    for (const name of ['BONE_CHASSIS', 'BONE_B_VIS_WHEEL', 'BONE_F_VIS_WHEEL', 'BONE_HANDLE', 'BONE_L_GRIP', 'BONE_R_GRIP'])
      assert.ok(bones.has(name), `${bike}: bone ${name} ada`);
    const primitive = gltf.meshes.flatMap((mesh) => mesh.primitives).find((p) =>
      gltf.materials[p.material].name === 'mat_livery001');
    const accessor = gltf.accessors[primitive.attributes.TEXCOORD_0];
    const view = gltf.bufferViews[accessor.bufferView];
    const buffer = readFileSync(resolve(dirname(path), gltf.buffers[0].uri));
    const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    let minU = Infinity; let maxU = -Infinity;
    for (let i = 0; i < accessor.count; i++) {
      const u = buffer.readFloatLE(offset + i * (view.byteStride ?? 8));
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
    }
    assert.ok(minU >= -0.001 && maxU < 2.01, `${bike}: koordinat UV terbaca`);
    if (bike === 'ducati') assert.ok(maxU <= 1.01, 'Ducati memakai halaman pertama');
    else {
      assert.ok(maxU > 1.9, `${bike}: halaman kedua harus dibungkus, bukan dijepit`);
      assert.match(models, new RegExp(`name: '${bike === 'ktm' ? 'KTM' : bike[0].toUpperCase() + bike.slice(1)}MotoGP'[\\s\\S]*?repeat: \\{ livery: 's'`),
        `${bike}: livery wrapS harus RepeatWrapping`);
    }
    if (['honda', 'aprilia', 'ktm'].includes(bike)) {
      assert.equal(bones.has('SOCKET_RIDER'), false, `${bike}: perlu socket rider virtual`);
      assert.match(models, new RegExp(`name: '${bike === 'ktm' ? 'KTM' : bike[0].toUpperCase() + bike.slice(1)}MotoGP'[\\s\\S]*?virtualSockets: \\{ rider:`),
        `${bike}: socket jok dan pijakan harus disediakan`);
    }
  }
});

test('pergantian rider satu kelas tetap mengganti rangka, atlas, dan peta kontak motor', () => {
  const model = readFileSync(resolve(root, 'src/game/bikeModel.js'), 'utf8');
  const loaders = readFileSync(resolve(root, 'src/game/motogpModels.js'), 'utf8');
  const ducati = readFileSync(resolve(root, 'src/game/ducatiModel.js'), 'utf8');
  assert.match(model, /this\.classId === rider\.classId && this\.riderId === rider\.id && !this\.assetError/,
    'kelas sama bukan alasan untuk memakai motor rider sebelumnya, termasuk bila loading gagal');
  assert.match(model, /this\.cachedAssets\.get\(key\)/, 'perlengkapan menu yang pernah ditampilkan siap kembali');
  assert.match(model, /Promise\.all\(\[this\.loadMotor\(rider, version\), this\.loadRiderAssets\(rider, version\)\]\)/);
  assert.match(model, /loadMotoGPAsset\(rider\.bike\)/);
  assert.match(model, /loadRiderAssetModels\(rider\)/);
  assert.match(model, /surfaceKey = rider\.bike \?\? classId/,
    'kontak helm/tangki berbeda untuk masing-masing pabrikan');
  for (const [, , , bike] of EXPECTED) assert.match(loaders, new RegExp(`${bike}: load`));
  assert.match(loaders, /maxTextureSize: \{ livery: 2048, mechanics: 2048 \}/);
  assert.match(ducati, /maxTextureSize: \{ livery: 2048, mechanics: 2048 \}/);
});

test('Quick Race MotoGP memakai empat rival unik, grid P1–P5, dan merekam identitas tiap motor', () => {
  assert.equal(RIVAL_COUNT, RIDERS.length - 1);
  assert.equal(DEFAULT_RACE.gridPos, 5);
  const track = createTrack('tanjung');
  for (const player of RIDERS) {
    const rivals = ridersForClass('motogp').filter((r) => r.id !== player.id);
    const race = new Race(track, new BikePhysics(track), { player, rivals, seed: 2 });
    assert.equal(race.gridPos, 5);
    assert.equal(race.riders.length, 5);
    assert.deepEqual(new Set(race.riders.map((r) => r.grid)), new Set([1, 2, 3, 4, 5]));
    assert.deepEqual(race.riders.map((r) => r.info.id), [player.id, ...rivals.map((r) => r.id)]);
    const replay = new RaceReplaySystem(track);
    replay.startRaceRecording(race);
    assert.deepEqual(replay.raceRecord.riders.map(({ info }) => info.bike), [player.bike, ...rivals.map((r) => r.bike)]);
  }
});

test('preferensi grid lama P6 dijepit ke P5; rider MotoGP valid disimpan, klon lama kembali ke Marc', () => {
  const old = globalThis.localStorage;
  const storage = { value: '', getItem() { return this.value; }, setItem(_key, value) { this.value = value; } };
  globalThis.localStorage = storage;
  try {
    storage.value = JSON.stringify({ classId: 'motogp', riderId: 'raka', race: { gridPos: 6 } });
    let prefs = loadPrefs();
    assert.equal(prefs.riderIds.motogp, 'marquez');
    assert.equal(prefs.race.gridPos, 5);
    storage.value = JSON.stringify({ classId: 'motogp', riderIds: { motogp: 'acosta' } });
    prefs = loadPrefs();
    assert.equal(prefs.riderIds.motogp, 'acosta');
    assert.deepEqual([prefs.riderIds.moto2, prefs.riderIds.moto3], ['mario', 'veda']);
  } finally { globalThis.localStorage = old; }
});
