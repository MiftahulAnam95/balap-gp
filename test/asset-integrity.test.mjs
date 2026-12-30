import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const loaders = ['src/game/ducatiModel.js', 'src/game/hondaModel.js', 'src/game/riderAssets.js'];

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
  assert.ok(count >= 37, 'Ducati/Honda, both rider textures, helmets, and shared tyres should be checked');
});

// Tekstur tidak tertanam di glTF; loader memasangnya ke material menurut kelas/rider.
// Cek layout ini agar model bersama tidak kembali ke folder rider tertentu dan
// livery Marc maupun ban bersama tidak diam-diam ditarik dari folder yang salah.
test('MotoGP Ducati and Marc assets come from their class and shared folders', () => {
  const required = {
    'src/game/ducatiModel.js': [
      'motogp/bikes/ducati/ducati.gltf',
      'motogp/bikes/ducati/chassis104.bin',
      'motogp/bikes/ducati/texture/brake001_d.png',
      'motogp/bikes/ducati/texture/cockpit001_d.png',
      'motogp/bikes/ducati/texture/chain.png',
      'motogp/bikes/ducati/texture/mechanics001_d.png',
      'motogp/bikes/ducati/texture/rim001_d.png',
      'motogp/riders texture/marc marquez/Marc Marquez Bike.png',
      'shared/tyre/motogp/tyre001_001_d.png',
    ],
    'src/game/riderAssets.js': [
      'shared/suit/suit001_male.gltf',
      'shared/suit/suit001_male.bin',
      'shared/boots/alpinestars/boots024.gltf',
      'shared/boots/alpinestars/boots024.bin',
      'shared/helmet/shoei spr pro/helmet078.gltf',
      'shared/helmet/shoei spr pro/helmet078.bin',
      'shared/helmet/shoei spr pro/visorClosed078.gltf',
      'shared/helmet/shoei spr pro/visorClosed078.bin',
      'motogp/riders texture/marc marquez/Marc Marquez Suit.png',
      'motogp/riders texture/marc marquez/Marc Marquez Boots.png',
      'motogp/riders texture/marc marquez/Marc Marquez Helmet.png',
      'motogp/riders texture/marc marquez/Marc Marquez Visor.png',
    ],
  };
  for (const [loader, assets] of Object.entries(required)) {
    const source = readFileSync(resolve(root, loader), 'utf8');
    const imports = new Set([...source.matchAll(/from ['"]([^'"]+\.(?:gltf|bin|png)\?url)['"]/g)].map(([, url]) => url));
    for (const asset of assets) {
      assert.ok(imports.has(`../../bahan 3d/${asset}?url`), `${loader} should import ${asset}`);
    }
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
      'shared/suit/suit001_male.gltf',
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

test('MotoGP and Moto3 cockpit speedometers stay hidden without removing the fairing', () => {
  for (const model of ['bahan 3d/motogp/bikes/ducati/ducati.gltf', 'bahan 3d/moto3/bikes/honda/chassis301.gltf']) {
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
    'bahan 3d/moto3/bikes/honda/chassis301.gltf',
    'bahan 3d/shared/boots/alpinestars/boots024.gltf',
    'bahan 3d/shared/helmet/arai rx7v/helmet063.gltf',
    'bahan 3d/shared/helmet/arai rx7v/visorClosed063.gltf',
    'bahan 3d/shared/helmet/shoei spr pro/helmet078.gltf',
    'bahan 3d/shared/helmet/shoei spr pro/visorClosed078.gltf',
    'bahan 3d/shared/suit/suit001_male.gltf',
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
