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

test('card sesi tidak melampaui tepi kanan slot Replay pada landscape sentuh', () => {
  assert.match(css, /main\.touch-device \.hud:not\(\.replay-hud\) \.hud-session\s*\{[^}]*display: flex;[^}]*width: max-content;[^}]*flex-direction: column;/s,
    'lebar sesi mengikuti baris tombol, termasuk slot Replay yang selalu ada');
  assert.match(css, /main\.touch-device \.hud:not\(\.replay-hud\) \.hud-session-card\s*\{[^}]*width: 100%;[^}]*max-width: calc\(50vw[^;]+;[^}]*min-width: 0;/s,
    'card mengikuti lebar tombol, tetapi tetap menyisakan ruang untuk kamera/notch');
});

test('Wheelie dan tombol belok sedikit lebih besar tanpa mengubah ukuran kontrol portrait', () => {
  assert.match(css, /--turn-width: clamp\(56px, 17vh, 84px\);/);
  assert.match(css, /--turn-height: clamp\(46px, 18vh, 68px\);/);
  assert.match(css, /\.touch-steering\s*\{[^}]*grid-template-rows: 48px var\(--turn-height\);/s);
  assert.match(css, /main\.touch-device \.hud:not\(\.replay-hud\) \.touch-steering \.touch-wheelie\s*\{[^}]*width: 48px;[^}]*height: 48px;/s);
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 300px\)\s*\{[^}]*--turn-height: 46px;/s);
  assert.match(controls, /action="left" label="KIRI"[^\n]*className="h-20 w-20 max-\[700px\]:h-16 max-\[700px\]:w-16"/);
  assert.match(controls, /action="wheelie" label="WHEELIE"[^\n]*iconOnly\s*className="touch-wheelie h-12 w-12 max-\[700px\]:h-11 max-\[700px\]:w-11"/);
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
