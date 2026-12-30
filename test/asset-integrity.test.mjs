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
      assert.ok(existsSync(asset), `${loader} imports missing asset: ${url}. Restore the .bin/.png files in bahan 3d before deploying.`);
      count++;
    }
  }
  assert.ok(count >= 18, 'both the Ducati and rider asset sets should be checked');
});

test('all external glTF buffers and textures remain complete', () => {
  const models = [
    'bahan 3d/boots/boots024.gltf',
    'bahan 3d/helmet/helmet078.gltf',
    'bahan 3d/helmet/visorClosed078.gltf',
    'bahan 3d/motor/ducati/ducati.gltf',
    'bahan 3d/suit/suit001_male.gltf',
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
