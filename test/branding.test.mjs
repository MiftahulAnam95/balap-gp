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
  const menu = source('src/menu/MainMenu.tsx');
  assert.match(menu, /<h1[^>]*><BrandWordmark \/><\/h1>/, 'logo header adalah judul menu utama');
  assert.equal((menu.match(/<BrandWordmark \/>/g) ?? []).length, 1, 'logo hanya sekali di menu utama');
  assert.doesNotMatch(menu, /gp-hero-title|gpartRacingLogo/, 'tidak ada logo besar kedua di hero');
  assert.match(source('src/App.tsx'), /GPART Racing dimainkan/);
  assert.deepEqual(dimensions('src/assets/gpart-racing.png'), [1200, 299]);
  assert.deepEqual(dimensions('public/favicon.png'), [512, 512]);
});

test('gambar sponsor pitwall lokal adalah satu panel panorama yang dapat diulang', () => {
  assert.deepEqual(dimensions('src/assets/gpart-pitwall.png'), [2048, 400]);
  assert.match(source('src/game/textures.js'), /gpart-pitwall\.png/);
});

test('logo utama muncul di kanan atas hanya saat HUD replay disembunyikan pada kedua mode', () => {
  assert.match(source('src/ReplayBrand.tsx'), /gpart-racing\.png/);
  for (const overlay of ['src/ReplayOverlay.tsx', 'src/RaceReplayOverlay.tsx']) {
    assert.match(source(overlay), /\{rp\.hideHud && <ReplayBrand \/>\}/, `${overlay}: watermark hanya saat Hide UI`);
  }
  assert.match(source('src/replay.css'), /\.replay-brand\s*\{[^}]*top: var\(--top\);[^}]*right: var\(--right\);/);
});
