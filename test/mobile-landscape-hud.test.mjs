import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
const hud = source('Hud.tsx');
const controls = source('TouchControls.tsx');
const css = source('index.css');

test('HUD kiri memakai satu urutan flow pada landscape sentuh tanpa mengubah Replay/portrait/desktop', () => {
  const left = hud.slice(hud.indexOf('<div className="hud-left-stack">'), hud.indexOf('{/* Kanan atas: waktu */}'));
  const items = ['hud-session-card', 'hud-session-actions', 'hud-map', 'hud-left-steering'];
  assert.ok(items.every((item, i) => left.indexOf(item) > (i ? left.indexOf(items[i - 1]) : -1)),
    'header dan sirkuit, aksi sesi, minimap, lalu wheelie/belok ada dalam satu stack');
  assert.match(css, /@media \(orientation: landscape\)\s*\{\s*main\.touch-device \.hud:not\(\.replay-hud\) \.hud-left-stack/);
  assert.match(css, /main\.touch-device \.hud:not\(\.replay-hud\) \.hud-left-stack\s*\{[^}]*display: flex;[^}]*flex-direction: column;/s);
  assert.match(css, /main\.touch-device \.touch-controls > \.touch-steering \{ display: none; \}/);
  assert.match(css, /\.hud-left-steering \{ display: none; \}/, 'portrait dan desktop tidak mendapat set belok tambahan');
  assert.match(controls, /className="touch-steering pointer-events-auto flex items-center gap-2"/,
    'susunan kontrol di portrait tetap seperti semula');
});

test('Replay kondisional memiliki slot tetap tanpa membungkus Reset/Jeda, nama sirkuit tetap hanya satu baris', () => {
  assert.match(hud, /<div className="hud-replay-slot">\s*\{hasReplay && \(/);
  assert.match(css, /\.hud-replay-slot \{ display: contents; \}/, 'desktop dan portrait tidak memesan slot kosong');
  assert.match(css, /grid-template-columns: max-content max-content 74px;/);
  assert.match(css, /\.hud-replay-slot\s*\{[^}]*display: block;[^}]*width: 74px;[^}]*height: 34px;/s);
  assert.match(hud, /<span className="hud-session-condition">/);
  assert.match(css, /\.hud-session-condition \{ display: none; \}/,
    'kondisi/AI tetap disimpan untuk desktop tetapi tidak mengisi baris nama sirkuit di landscape');
  assert.match(css, /\.hud-session-title\s*\{[^}]*white-space: nowrap;/s);
});

test('ukuran mini map tidak bergantung rasio trek; kedua SVG diskalakan uniform dengan viewBox sama', () => {
  const viewBoxes = [...hud.matchAll(/<svg viewBox=\{map\.box\} preserveAspectRatio="xMidYMid meet"/g)];
  assert.equal(viewBoxes.length, 2, 'trek dan titik berbagi viewBox dan pusat yang sama');
  assert.match(css, /\.hud-map\s*\{[^}]*width: var\(--map-width\);[^}]*aspect-ratio: 3 \/ 2;/s);
  assert.match(css, /\.minimap \{ width: 100%; height: 100%; \}/);
  assert.match(css, /\.minimap-track\s*\{[^}]*position: absolute;[^}]*height: 100%;/s);
  assert.doesNotMatch(css, /\.hud:not\(\.replay-hud\) \.hud-map \{ transform: scale/,
    'ukuran trek berubah di dalam slot, bukan dengan menggeser atau menskala posisi container');
});
