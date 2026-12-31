import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dimensions = (path) => {
  const bytes = readFileSync(new URL(`../${path}`, import.meta.url));
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path} harus PNG valid`);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

test('logo GPART Racing dipakai pada menu, layar lain, judul tab, dan favicon', () => {
  const html = source('index.html');
  assert.match(html, /<title>GPART Racing<\/title>/);
  assert.match(html, /name="application-name" content="GPART Racing"/);
  assert.match(html, /rel="icon"[^>]*href="\/favicon\.png"/);
  assert.match(source('src/menu/ui.tsx'), /alt="GPART Racing"/);
  assert.match(source('src/menu/MainMenu.tsx'), /<h1[^>]*><img[^>]*alt="GPART Racing"/);
  assert.match(source('src/App.tsx'), /GPART Racing dimainkan/);
  assert.deepEqual(dimensions('src/assets/gpart-racing.png'), [1200, 299]);
  assert.deepEqual(dimensions('public/favicon.png'), [512, 512]);
});

test('gambar sponsor pitwall lokal adalah satu panel panorama yang dapat diulang', () => {
  assert.deepEqual(dimensions('src/assets/gpart-pitwall.png'), [2048, 400]);
  assert.match(source('src/game/textures.js'), /gpart-pitwall\.png/);
});
