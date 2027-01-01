import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const loaders = ['src/game/ducatiModel.js', 'src/game/motogpModels.js', 'src/game/kalexModel.js', 'src/game/hondaModel.js', 'src/game/riderAssets.js'];

// Model glTF memakai buffer/tekstur eksternal. Jika update menghapus aset tersebut,
// Vite gagal membangun di Vercel meskipun file .gltf-nya masih ada.
test('all 3D files imported by Vite remain available', () => {
  let count = 0;
  for (const loader of loaders) {
    const source = readFileSync(resolve(root, loader), 'utf8');
    const imports = [...source.matchAll(/from ['"]([^'"]+\.(?:gltf|bin|png)\?url)['"]/g)];
    assert.ok(imports.length, `${loader} should import the 3D assets explicitly`);
    for (const [, url] of imports) {
      const asset = resolve(root, dirname(loader), decodeURIComponent(url.slice(0, -4)));
      assert.ok(existsSync(asset), `${loader} imports missing asset: ${url}. Check the class/shared asset paths before deploying.`);
      count++;
    }
  }
  assert.ok(count >= 95, 'all five MotoGP bikes, rider atlases, Kalex/Honda, and shared helmets/tyres must be checked');
});

// glTF hanya menyimpan UV; loader memasang atlas sesuai pabrikan dan rider.
// Jangan biarkan kelima motor kembali memakai satu model Ducati/tekstur Marc.
test('five MotoGP manufacturers and riders import their own models, liveries, and gear textures', () => {
  const required = {
    'src/game/ducatiModel.js': [
      'motogp/bikes/ducati/ducati.gltf', 'motogp/bikes/ducati/chassis104.bin',
      ...['brake001_d', 'cockpit001_d', 'mechanics001_d', 'rim001_d'].map((name) => `motogp/bikes/ducati/texture/${name}.png`),
      'motogp/bikes/ducati/texture/chain.png',
      'motogp/riders texture/Marc-Marquez/livery004_d.png',
      'shared/tyre/motogp/tyre001_001_d.png',
    ],
    'src/game/motogpModels.js': [
      ...[
        ['yamaha', 'chassis103', 'Fabio-Quartararo', 'livery001_d', true],
        ['honda', 'chassis102', 'Joan-Mir', 'livery001_d', true],
        ['aprilia', 'chassis105', 'Marco-Bezzecchi', 'livery002_d', false],
        ['ktm', 'chassis108', 'Pedro-Acosta', 'livery002_d', true],
      ].flatMap(([bike, model, name, livery, textureFolder]) => [
        `motogp/bikes/${bike}/${model}.gltf`, `motogp/bikes/${bike}/${model}.bin`,
        `motogp/riders texture/${name}/${livery}.png`,
        ...['brake001_d', 'cockpit001_d', 'mechanics001_d', 'rim001_d'].map((component) =>
          `motogp/bikes/${bike}/${textureFolder ? 'texture/' : ''}${component}.png`),
      ]),
      'motogp/bikes/ducati/texture/chain.png', 'shared/tyre/motogp/tyre001_001_d.png',
    ],
    'src/game/riderAssets.js': [
      'shared/suit/alpinestars/suit001_male.gltf', 'shared/suit/alpinestars/suit001_male.bin',
      'shared/suit/dainese/suit002_male.gltf', 'shared/suit/dainese/suit002_male.bin',
      'shared/boots/alpinestars/boots024.gltf', 'shared/boots/alpinestars/boots024.bin',
      'shared/boots/dainese/boots_047.gltf', 'shared/boots/dainese/boots_047.bin',
      ...[
        ['shoei', 'helmet078', 'visorClosed078'],
        ['hjc', 'helmet065_nospoiler', 'visorClosed065_nospoiler'],
        ['kabuto', 'helmet055_spoiler', 'visorClosed055_spoiler'],
        ['agv', 'helmet031_spoiler', 'visorClosed031_spoiler'],
        ['alpinestars', 'helmet_003', 'visor_closed'],
      ].flatMap(([brand, helmet, visor]) => [helmet, visor].flatMap((piece) => [
        `shared/helmet/${brand}/${piece}.gltf`, `shared/helmet/${brand}/${piece}.bin`,
      ])),
      ...[
        ['Marc-Marquez', 121], ['Fabio-Quartararo', 109], ['Joan-Mir', 115],
        ['Marco-Bezzecchi', 119], ['Pedro-Acosta', 126],
      ].flatMap(([rider, number]) => ['Suit', 'Boots', 'Helmet', 'Visor'].map((piece) =>
        `motogp/riders texture/${rider}/T_${piece}_${number}_BC.png`)),
    ],
  };
  for (const [loader, assets] of Object.entries(required)) {
    const source = readFileSync(resolve(root, loader), 'utf8');
    const imports = new Set([...source.matchAll(/from ['"]([^'"]+\.(?:gltf|bin|png)\?url)['"]/g)].map(([, url]) => url));
    for (const asset of assets)
      assert.ok(imports.has(`../../bahan 3d/${asset}?url`), `${loader} should import ${asset}`);
  }
});

test('Moto3 Honda, Veda, Arai, and shared suit/boots come from their correct folders', () => {
  const required = {
    'src/game/hondaModel.js': [
      'moto3/bikes/honda/chassis301.gltf',
      'moto3/bikes/honda/chassis301.bin',
      'moto3/bikes/honda/texture/brake001_d.png',
      'moto3/bikes/honda/texture/cockpit001_d.png',
      'moto3/bikes/honda/texture/mechanics001_d.png',
      'moto3/bikes/honda/texture/rim001_d.png',
      'moto3/riders texture/veda pratama/Veda Pratam Bike.png',
      'shared/tyre/moto3/SlickTyre_000_d.png',
    ],
    'src/game/riderAssets.js': [
      'shared/suit/alpinestars/suit001_male.gltf',
      'shared/boots/alpinestars/boots024.gltf',
      'shared/helmet/arai rx7v/helmet063.gltf',
      'shared/helmet/arai rx7v/helmet063.bin',
      'shared/helmet/arai rx7v/visorClosed063.gltf',
      'shared/helmet/arai rx7v/visorClosed063.bin',
      'moto3/riders texture/veda pratama/Veda Pratama Suit.png',
      'moto3/riders texture/veda pratama/Veda Pratama Boots.png',
      'moto3/riders texture/veda pratama/Veda Pratama Helmet.png',
      'moto3/riders texture/veda pratama/Veda Pratama Visor.png',
    ],
  };
  for (const [loader, assets] of Object.entries(required)) {
    const source = readFileSync(resolve(root, loader), 'utf8');
    const imports = new Set([...source.matchAll(/from ['"]([^'"]+\.(?:gltf|bin|png)\?url)['"]/g)].map(([, url]) => url));
    for (const asset of assets)
      assert.ok(imports.has(`../../bahan 3d/${asset}?url`), `${loader} should import ${asset}`);
  }
  const honda = JSON.parse(readFileSync(resolve(root, 'bahan 3d/moto3/bikes/honda/chassis301.gltf'), 'utf8'));
  const names = new Set(honda.materials.map((m) => m.name));
  assert.ok(names.has('mat_BackTyre007_001') && names.has('mat_FrontTyre007_001'), 'both Honda tyres need the Moto3 atlas');
  assert.ok(names.has('mat_livery001'), 'Honda fairing needs Veda livery');
});

test('Moto2 Kalex/Mario assets keep their own atlases, Arai helmet, and real wheel/grip bones', () => {
  const kalex = readFileSync(resolve(root, 'src/game/kalexModel.js'), 'utf8');
  const rider = readFileSync(resolve(root, 'src/game/riderAssets.js'), 'utf8');
  for (const asset of [
    'moto2/kalex/chassis201.gltf', 'moto2/kalex/chassis201.bin',
    ...['brake001_d', 'cockpit001_d', 'mechanics001_d', 'rim001_d'].map((name) => `moto2/kalex/texture/${name}.png`),
    'moto2/riders texture/Mario-Aji/livery009_d.png',
    'shared/tyre/moto3/SlickTyre_000_d.png',
  ]) assert.ok(kalex.includes(`../../bahan 3d/${asset}?url`), `Kalex needs ${asset}`);
  for (const asset of ['Mario Aji Suit', 'Mario Aji Boots', 'Mario Aji Helmet', 'Mario Aji Visor'])
    assert.ok(rider.includes(`../../bahan 3d/moto2/riders texture/Mario-Aji/${asset}.png?url`), `Mario needs ${asset}`);
  assert.match(rider, /normalizeClass\(rider\.classId\) === 'motogp' \? rider\.helmet : 'arai'/,
    'Mario dan Veda tetap memilih helm/visor Arai, bukan model MotoGP');
  assert.match(rider, /mario:\s*\[marioSuitTextureUrl, marioBootsTextureUrl, marioHelmetTextureUrl, marioVisorTextureUrl\]/,
    'Mario gets Mario textures, not Veda or MotoGP textures');
  const path = resolve(root, 'bahan 3d/moto2/kalex/chassis201.gltf');
  const gltf = JSON.parse(readFileSync(path, 'utf8'));
  const names = new Set(gltf.materials.map((m) => m.name));
  for (const name of ['mat_livery001', 'mat_BackTyre004_001', 'mat_FrontTyre004_001', 'mat_gauge001'])
    assert.ok(names.has(name), `Kalex needs ${name}`);
  for (const name of ['BONE_B_VIS_WHEEL', 'BONE_F_VIS_WHEEL', 'BONE_HANDLE', 'BONE_L_GRIP', 'BONE_R_GRIP'])
    assert.ok(gltf.nodes.some((node) => node.name === name), `Kalex needs ${name}`);
  assert.match(kalex, /repeat:\s*\{\s*livery:\s*'s',\s*cockpit:\s*'t'/,
    'Kalex livery uses UV U 1..2 and cockpit uses V 1..2, so both must wrap');
  const livery = gltf.meshes[0].primitives.find((p) => gltf.materials[p.material].name === 'mat_livery001');
  const accessor = gltf.accessors[livery.attributes.TEXCOORD_0];
  const view = gltf.bufferViews[accessor.bufferView];
  const buffer = readFileSync(resolve(root, dirname(path), gltf.buffers[0].uri));
  let minU = Infinity; let maxU = -Infinity;
  for (let i = 0; i < accessor.count; i++) {
    const u = buffer.readFloatLE((view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + i * (view.byteStride ?? 8));
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
  }
  assert.ok(minU >= 1 && maxU < 2, 'livery geometry really uses the second UV page');
});

test('MotoGP, Moto2, and Moto3 cockpit speedometers stay hidden without removing the fairing', () => {
  for (const model of ['bahan 3d/motogp/bikes/ducati/ducati.gltf', 'bahan 3d/moto2/kalex/chassis201.gltf', 'bahan 3d/moto3/bikes/honda/chassis301.gltf']) {
    const gltf = JSON.parse(readFileSync(resolve(root, model), 'utf8'));
    assert.ok(gltf.materials.some((material) => material.name === 'mat_gauge001'), `${model} has a separate gauge mesh`);
  }
  const loader = readFileSync(resolve(root, 'src/game/bikeAssetLoader.js'), 'utf8');
  assert.match(loader, /materialName === 'mat_gauge001'[\s\S]*?object\.visible = false/, 'hide only the native gauge mesh in both bike assets');
  const bike = readFileSync(resolve(root, 'src/game/bikeModel.js'), 'utf8');
  const game = readFileSync(resolve(root, 'src/game/game.js'), 'utf8');
  assert.doesNotMatch(bike, /dashMesh|dashTex|updateDash/, 'do not recreate the procedural gear/speed panel');
  assert.doesNotMatch(game, /updateDash/, 'live and replay first-person cameras must not update the removed panel');
});

test('Honda livery UV 1..2 uses repeat wrapping, not a single clamped grey pixel', () => {
  const hondaPath = resolve(root, 'bahan 3d/moto3/bikes/honda/chassis301.gltf');
  const document = JSON.parse(readFileSync(hondaPath, 'utf8'));
  const livery = document.meshes[0].primitives.find((primitive) =>
    document.materials[primitive.material].name === 'mat_livery001');
  const accessor = document.accessors[livery.attributes.TEXCOORD_0];
  const view = document.bufferViews[accessor.bufferView];
  const bin = readFileSync(resolve(root, dirname(hondaPath), document.buffers[0].uri));
  let lowestU = Infinity;
  let highestU = -Infinity;
  for (let i = 0; i < accessor.count; i++) {
    const u = bin.readFloatLE((view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + i * (view.byteStride ?? 8));
    lowestU = Math.min(lowestU, u);
    highestU = Math.max(highestU, u);
  }
  assert.ok(lowestU >= 1 && highestU < 2, 'Honda livery UV berada di halaman U kedua');
  const loader = readFileSync(resolve(root, 'src/game/hondaModel.js'), 'utf8');
  assert.match(loader, /repeat:\s*\{\s*livery:\s*'s'/, 'material harus membungkus koordinat U kembali ke atlas Veda');
});

test('all external glTF buffers and textures remain complete', () => {
  const models = [
    'bahan 3d/motogp/bikes/ducati/ducati.gltf',
    ...[['yamaha', 'chassis103'], ['honda', 'chassis102'], ['aprilia', 'chassis105'], ['ktm', 'chassis108']]
      .map(([bike, model]) => `bahan 3d/motogp/bikes/${bike}/${model}.gltf`),
    'bahan 3d/moto2/kalex/chassis201.gltf',
    'bahan 3d/moto3/bikes/honda/chassis301.gltf',
    'bahan 3d/shared/boots/alpinestars/boots024.gltf',
    'bahan 3d/shared/boots/dainese/boots_047.gltf',
    'bahan 3d/shared/helmet/arai rx7v/helmet063.gltf',
    'bahan 3d/shared/helmet/arai rx7v/visorClosed063.gltf',
    ...[
      ['shoei', 'helmet078', 'visorClosed078'],
      ['hjc', 'helmet065_nospoiler', 'visorClosed065_nospoiler'],
      ['kabuto', 'helmet055_spoiler', 'visorClosed055_spoiler'],
      ['agv', 'helmet031_spoiler', 'visorClosed031_spoiler'],
      ['alpinestars', 'helmet_003', 'visor_closed'],
    ].flatMap(([brand, helmet, visor]) => [helmet, visor].map((piece) => `bahan 3d/shared/helmet/${brand}/${piece}.gltf`)),
    'bahan 3d/shared/suit/alpinestars/suit001_male.gltf',
    'bahan 3d/shared/suit/dainese/suit002_male.gltf',
  ];
  for (const model of models) {
    const document = JSON.parse(readFileSync(resolve(root, model), 'utf8'));
    for (const entry of [...(document.buffers || []), ...(document.images || [])]) {
      if (!entry.uri || entry.uri.startsWith('data:')) continue;
      const asset = resolve(root, dirname(model), decodeURIComponent(entry.uri));
      assert.ok(existsSync(asset), `${model} references missing file: ${entry.uri}`);
      if (entry.byteLength) assert.ok(statSync(asset).size >= entry.byteLength, `${asset} is incomplete`);
    }
  }
});
