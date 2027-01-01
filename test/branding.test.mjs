import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dimensions = (path) => {
  const bytes = readFileSync(new URL(`../${path}`, import.meta.url));
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path} harus PNG valid`);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

// Ikon install disimpan sebagai PNG RGB 8-bit. Baca scanline-nya agar pengujian
// memeriksa letak logo yang benar-benar tampak, bukan hanya dimensi kanvas.
const iconBounds = (path) => {
  const bytes = readFileSync(new URL(`../${path}`, import.meta.url));
  const [width, height] = dimensions(path);
  assert.equal(bytes[24], 8, `${path}: bit depth`);
  assert.equal(bytes[25], 2, `${path}: PNG RGB`);
  const chunks = [];
  for (let pos = 8; pos < bytes.length;) {
    const length = bytes.readUInt32BE(pos);
    if (bytes.toString('ascii', pos + 4, pos + 8) === 'IDAT') chunks.push(bytes.subarray(pos + 8, pos + 8 + length));
    pos += length + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 3;
  let previous = new Uint8Array(stride);
  let minX = width, minY = height, maxX = 0, maxY = 0, maxRadius = 0;
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(stride);
    const offset = y * (stride + 1);
    const filter = raw[offset];
    for (let i = 0; i < stride; i++) {
      const left = i >= 3 ? row[i - 3] : 0;
      const up = previous[i];
      const upperLeft = i >= 3 ? previous[i - 3] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upperLeft;
        const dl = Math.abs(p - left), du = Math.abs(p - up), dc = Math.abs(p - upperLeft);
        predictor = dl <= du && dl <= dc ? left : du <= dc ? up : upperLeft;
      } else assert.equal(filter, 0, `${path}: filter PNG tidak dikenal`);
      row[i] = (raw[offset + 1 + i] + predictor) & 255;
    }
    for (let x = 0; x < width; x++) {
      const i = x * 3;
      if (row[i] + row[i + 1] + row[i + 2] <= 200) continue;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      maxRadius = Math.max(maxRadius, Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2));
    }
    previous = row;
  }
  return { minX, minY, maxX, maxY, maxRadius };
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

test('ikon instalasi Chrome memakai manifest dan bidang logo terpusat yang aman untuk mask Android', () => {
  const html = source('index.html');
  assert.match(html, /rel="manifest"[^>]*href="\/manifest\.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon"[^>]*href="\/app-icon-192\.png"/);
  const manifest = JSON.parse(source('public/manifest.webmanifest'));
  assert.equal(manifest.name, 'GPART Racing');
  assert.equal(manifest.display, 'fullscreen');
  assert.equal(manifest.orientation, 'landscape');
  assert.equal(manifest.background_color, '#0c0f15');
  assert.deepEqual(manifest.icons.map(({ src, sizes, purpose }) => [src, sizes, purpose]), [
    ['app-icon-192.png', '192x192', 'any'],
    ['app-icon-512.png', '512x512', 'any'],
    ['app-icon-maskable-512.png', '512x512', 'maskable'],
  ]);
  for (const { src, sizes, purpose } of manifest.icons) {
    const path = `public/${src}`;
    const size = Number(sizes.split('x')[0]);
    assert.deepEqual(dimensions(path), [size, size], `${path}: ikon persegi untuk layar install dan home screen`);
    const { minX, minY, maxX, maxY, maxRadius } = iconBounds(path);
    assert.ok(maxX - minX > size * 0.5, `${path}: logo terbaca, bukan placeholder`);
    assert.ok(Math.abs((minX + maxX + 1) / 2 - size / 2) <= size * 0.02, `${path}: logo di tengah horizontal`);
    assert.ok(Math.abs((minY + maxY + 1) / 2 - size / 2) <= size * 0.02, `${path}: logo di tengah vertikal`);
    if (purpose === 'maskable') assert.ok(maxRadius <= size / 3, `${path}: seluruh logo aman dalam lingkaran mask Android`);
  }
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
