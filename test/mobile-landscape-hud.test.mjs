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

test('Wheelie dan tombol belok lebih besar dengan jarak 15px (+5px), portrait tetap', () => {
  assert.match(css, /--turn-width: clamp\(62px, 18\.5vh, 90px\);/);
  assert.match(css, /--turn-height: clamp\(50px, 19\.5vh, 72px\);/);
  assert.match(css, /\.touch-steering\s*\{[^}]*grid-template-rows: 48px var\(--turn-height\);[^}]*column-gap: 15px;[^}]*row-gap: var\(--stack-gap\);/s);
  assert.match(css, /main\.touch-device \.hud:not\(\.replay-hud\) \.touch-steering \.touch-wheelie\s*\{[^}]*width: 48px;[^}]*height: 48px;/s);
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 300px\)\s*\{[^}]*--turn-height: 50px;/s);
  assert.match(controls, /action="left" label="KIRI"[^\n]*className="h-20 w-20 max-\[700px\]:h-16 max-\[700px\]:w-16"/);
  assert.match(controls, /action="wheelie" label="WHEELIE"[^\n]*iconOnly\s*className="touch-wheelie h-12 w-12 max-\[700px\]:h-11 max-\[700px\]:w-11"/);
});

test('kontrol gas, rem, belok, wheelie, dan slider memakai kaca transparan pada mobile', () => {
  assert.equal((controls.match(/touch-drive-control/g) ?? []).length, 2,
    'tombol tahan dan dua sumbu slider berbagi gaya kaca; tombol kamera tetap terpisah');
  assert.match(controls, /data-control=\{action\}/, 'tombol lama tetap bernama menurut aksinya');
  assert.match(controls, /data-control=\{axis\}/, 'slider memberi identitas sumbu untuk kontrol baru');
  assert.doesNotMatch(controls, /bg-ink\/(?:50|65)/, 'pedal dan belok tidak punya latar hitam cadangan');
  const glass = css.match(/main\.touch-device \.touch-drive-control\s*\{([^}]+)\}/)?.[1];
  assert.ok(glass);
  assert.match(glass, /background: linear-gradient\(155deg,[^;]+;/s);
  assert.match(glass, /backdrop-filter: blur\(3px\) saturate\(1\.25\);/);
  assert.match(css, /\.touch-drive-control\[data-control="throttle"\]\[data-pressed="true"\]/);
  assert.match(css, /\.touch-drive-control:is\(\[data-control="brake"\], \[data-control="wheelie"\]\)\[data-pressed="true"\]/);
  assert.match(css, /\.touch-axis-track--horizontal\s*\{[^}]*background: linear-gradient\(/s);
  assert.match(css, /\.touch-axis-track--vertical\s*\{[^}]*background: linear-gradient\(/s);
  assert.match(css, /\.touch-drive-slider\[data-direction="gas"\]/,
    'pedal gabungan menandai sisi gas secara visual');
  assert.match(css, /\.touch-drive-slider\[data-direction="brake"\]/,
    'pedal gabungan menandai sisi rem secara visual');
});

test('Slider Controls memakai dua sumbu aksesibel, wheelie terpisah, dan reset gestur tanpa mengubah mode lain', () => {
  const slider = controls.slice(controls.indexOf('function AxisSlider('), controls.indexOf('export function TapButton('));
  assert.match(slider, /role="slider"[\s\S]*aria-orientation=\{axis === "steer" \? "horizontal" : "vertical"\}/);
  assert.match(slider, /aria-valuemin=\{-100\}[\s\S]*aria-valuemax=\{100\}/);
  assert.match(slider, /steeringSliderValueFromX\(x, rect\.left, rect\.width\)/);
  assert.match(slider, /driveSliderValueFromY\(y, rect\.top, rect\.height\)/);
  assert.match(slider, /setTouchAnalog\("throttle", Math\.max\(0, amount\)\)[\s\S]*setTouchAnalog\("brake", Math\.max\(0, -amount\)\)/);
  assert.match(slider, /onPointerCancel=\{release\}[\s\S]*onLostPointerCapture=\{lostCapture\}[\s\S]*onTouchCancel=\{touchEnd\}/);
  assert.match(slider, /window\.addEventListener\("blur", reset\)/);
  assert.match(controls, /action="wheelie" label="WHEELIE"[\s\S]*mode === "slider" \? <AxisSlider game=\{game\} axis="steer" \/>/);
  assert.match(source('App.tsx'), /Slider Controls: geser slider mendatar untuk belok kiri\/kanan; satu slider tegak ke atas untuk gas, ke bawah untuk rem/);
});

test('satu tombol REM mobile tetap berkaca, mini-map saja tanpa card/background', () => {
  assert.doesNotMatch(controls, /<HoldButton\s+game=\{game\}\s+action="rearBrake"/);
  assert.doesNotMatch(controls, /label="REM (?:DPN|BLK)"/);
  assert.match(controls, /<HoldButton\s+game=\{game\}\s+action="brake"\s+label="REM"/);
  assert.match(controls, /mode === "slider" \? \(\s*<AxisSlider game=\{game\} axis="drive" \/>/,
    'hanya mode slider mengganti pedal lama dengan satu slider gas/rem');
  const glass = css.match(/main\.touch-device \.hud:not\(\.replay-hud\) \.hud-map\s*\{([^}]+)\}/)?.[1];
  assert.ok(glass);
  assert.match(glass, /padding: 0;[^}]*border: 0;[^}]*background: none;[^}]*box-shadow: none;/s);
  assert.match(glass, /backdrop-filter: none;[^}]*pointer-events: none;/s,
    'slot map tak menangkap sentuhan yang ditujukan ke tombol belok');
  assert.doesNotMatch(glass, /linear-gradient|blur\(3px\)/,
    'trek SVG saja yang terlihat, bukan panel kaca di sekelilingnya');
});

test('belok kiri/kanan langsung membaca touchstart sekalipun pointerdown lambat dan tidak tersangkut setelah clear', () => {
  const hold = controls.slice(controls.indexOf('function HoldButton('), controls.indexOf('/** Dua slider berpusat'));
  assert.match(hold, /const down = [\s\S]*?pointers\.current\.add\(e\.pointerId\);[\s\S]*?set\(true\);/);
  assert.doesNotMatch(hold, /if \(!active\) set\(true\)/,
    'status React yang tertinggal tidak boleh menunda pembaruan input game');
  assert.match(hold, /onTouchStart=\{needsTouchFallback \? touchStart : undefined\}/);
  assert.match(hold, /onTouchEnd=\{needsTouchFallback \? touchEnd : undefined\}/);
  assert.match(hold, /onTouchCancel=\{needsTouchFallback \? touchEnd : undefined\}/);
  assert.match(css, /\.touch-steering\s*\{[^}]*column-gap: 15px;[^}]*padding-inline-start: 12px;[^}]*touch-action: none;/s,
    'tombol kiri menjauhi gesture Back tepi layar, jarak kiri-kanan sekarang 15px');
});

test('tombol fullscreen gameplay setinggi tombol KAMERA/PUTAR namun area sentuh tetap 44px', () => {
  const app = source('App.tsx');
  assert.match(app, /className="fullscreen-retry[^\"]*size-11/);
  assert.match(css, /\.touch-camera > button \{ height: 34px;[^}]*\}/);
  assert.match(css, /\.fullscreen-retry\s*\{[^}]*height: 34px;/s);
  assert.match(css, /\.fullscreen-retry::before \{[^}]*inset: -5px 0;/);
  assert.match(css, /\.touch-camera > button \{ height: 32px;[^}]*\}/);
  assert.match(css, /\.fullscreen-retry \{ height: 32px; \}/);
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
