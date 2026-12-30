import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const loaders = ['src/game/ducatiModel.js', 'src/game/riderAssets.js'];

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
  assert.ok(count >= 21, 'Ducati, rider, and shared tyre assets should all be checked');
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

test('all external glTF buffers and textures remain complete', () => {
  const models = [
    'bahan 3d/motogp/bikes/ducati/ducati.gltf',
    'bahan 3d/shared/boots/alpinestars/boots024.gltf',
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
