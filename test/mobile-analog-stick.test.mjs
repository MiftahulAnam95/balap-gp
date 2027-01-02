import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Input } from '../src/game/input.js';
import { stickValueFromPoint } from '../src/game/analogControl.js';
import { BikePhysics } from '../src/game/physics.js';
import { createTrack } from '../src/game/track.js';

const at = (x, y) => stickValueFromPoint(x, y, 100, 100, 40);

test('stik PS memberi steering analog simetris dengan dead zone, travel terbatas, dan wheelie hanya ke bawah', () => {
  assert.deepEqual(at(100, 100), { steer: 0, wheelie: 0, x: 0, y: 0 });
  assert.equal(at(103, 101).steer, 0, 'jari dekat pusat tidak membelokkan motor');
  assert.equal(at(100, 104).wheelie, 0, 'drift ringan tidak memicu wheelie');
  const left = at(80, 100), right = at(120, 100);
  assert.ok(left.steer < -0.4 && left.steer > -0.5, 'tarikan separuh tidak menjadi tombol digital');
  assert.equal(right.steer, -left.steer);
  assert.equal(at(100, 40).wheelie, 0, 'stik ke atas tidak memicu wheelie');
  assert.equal(at(100, 160).wheelie, 1, 'tarik ke bawah penuh mengaktifkan wheelie');
  const diagonal = at(140, 140);
  assert.ok(diagonal.steer > 0.6 && diagonal.wheelie > 0.6, 'berbelok sambil wheelie tetap mungkin');
  assert.ok(Math.hypot(diagonal.x, diagonal.y) <= 40.00001, 'thumb tetap di dalam cincin');
  assert.equal(at(-1000, 100).steer, -1, 'geser ke luar pad tetap dijepit');
  assert.deepEqual(at(NaN, 110), at(100, 100), 'koordinat tidak valid tidak mengunci kontrol');
  assert.deepEqual(stickValueFromPoint(120, 130, 100, 100, 0), at(100, 100));
});

test('stik dan tombol gas/rem hidup bersamaan; digital/keyboard tetap menang dan clear memusatkan ulang', () => {
  const savedWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const input = new Input(() => {}, () => 'running');
  const key = (type, code) => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, 'code', { value: code });
    window.dispatchEvent(event);
  };
  try {
    const stick = at(120, 100);
    input.setTouchStick(stick.steer, stick.wheelie);
    input.setTouch('throttle', true);
    input.setTouch('brake', true);
    assert.deepEqual([input.read().steer, input.read().wheelie, input.read().throttle, input.read().brake, input.read().rearBrake],
      [stick.steer, 0, 1, 1, 1], 'gas/rem mode tombol tidak berubah');
    input.setTouch('brake', false);
    input.setTouchStick(at(132, 132).steer, at(132, 132).wheelie);
    assert.ok(input.read().steer > 0.6 && input.read().wheelie > 0.6, 'diagonal belok & wheelie sekaligus');
    key('keydown', 'ArrowLeft');
    assert.equal(input.read().steer, -1, 'keyboard belok tetap prioritas ketika stik digeser');
    key('keyup', 'ArrowLeft');
    assert.ok(input.read().steer > 0.6, 'lepas keyboard kembali ke posisi stik');
    input.setTouchStick(100, NaN);
    assert.equal(input.read().steer, 1, 'input dijepit ke -1..1');
    assert.equal(input.read().wheelie, 0, 'input wheelie tidak valid kembali netral');
    input.setTouchStick(-100, 100);
    assert.deepEqual([input.read().steer, input.read().wheelie], [-1, 1]);
    input.clear();
    assert.deepEqual([input.read().steer, input.read().wheelie, input.read().throttle, input.read().brake],
      [0, 0, 0, 0], 'jeda/blur mencegah motor terus belok atau wheelie');
    input.setTouchStick(0.4, 0.7);
    input.setTouchStick(0, 0);
    assert.deepEqual([input.read().steer, input.read().wheelie], [0, 0], 'melepas stik memusatkan input');
  } finally {
    input.dispose();
    globalThis.window = savedWindow;
  }
});

test('tarik stik ke bawah + tombol gas mengangkat roda lewat fisika yang sama', () => {
  const savedWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const input = new Input(() => {}, () => 'running');
  try {
    const p = new BikePhysics(createTrack('samudra'), 'motogp');
    p.placeAt(70, 0);
    p.v = 20;
    p.gear = 2;
    p.rpm = p.gearRpm(2);
    input.setTouch('throttle', true);
    input.setTouchStick(0, 1);
    for (let i = 0; i < 180; i++) p.step(1 / 120, input.read());
    assert.ok(p.wheelie > 0.5, 'stik tidak hanya mengubah tampilan: roda benar-benar naik');
    input.setTouchStick(0, 0);
    for (let i = 0; i < 150; i++) p.step(1 / 120, input.read());
    assert.ok(p.wheelie < 0.08, 'melepaskan stik mengakhiri wheelie tanpa tombol terpisah');
  } finally {
    input.dispose();
    globalThis.window = savedWindow;
  }
});

test('mode Analog PS hanya mengganti belok/wheelie, gas/rem lama dan mode slider tetap ada', () => {
  const src = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
  const controls = src('TouchControls.tsx');
  const app = src('App.tsx');
  const hud = src('Hud.tsx');
  const css = src('index.css');
  assert.match(app, /\["Analog PS", "analog"\]/);
  assert.match(app, /controlMode=\{controlMode\}/);
  assert.match(hud, /<SteeringControls game=\{game\} mode=\{controlMode\}/);
  assert.match(controls, /mode === "analog" \? <AnalogStick game=\{game\} \/> : \(/,
    'mode analog tidak merender tiga tombol lama');
  const stick = controls.match(/function AnalogStick\([\s\S]*?(?=\/\*\* Dua tombol belok)/)?.[0];
  assert.ok(stick, 'komponen stik tetap ada');
  assert.match(stick, /aria-label="Stik analog: geser kiri kanan untuk belok, tarik ke bawah untuk wheelie"/,
    'instruksi aksesibilitas tetap tersedia walau tulisan pada stik hilang');
  assert.match(stick, /<span className="touch-analog-ring"[\s\S]*<span className="touch-analog-thumb"/,
    'ring dan thumb visual tidak dihapus');
  assert.doesNotMatch(stick, /touch-analog-hint|>BELOK|>↓ WHEELIE/,
    'tidak ada lagi tulisan belok/wheelie pada pad stik');
  assert.doesNotMatch(css, /\.touch-analog-hint/, 'CSS petunjuk visual yang tidak dipakai dibuang');
  assert.match(controls, /mode === "slider" \? \(\s*<AxisSlider game=\{game\} axis="drive" \/>\s*\) : \([\s\S]*?action="brake"[\s\S]*?action="throttle"/,
    'slider punya satu pedal, sedangkan Analog PS masih memakai dua tombol gas/rem');
  assert.match(controls, /mode === "slider" \? <AxisSlider game=\{game\} axis="steer" \/>/,
    'slider belok hanya hidup pada mode kedua, bukan Analog PS');
  assert.match(css, /\.touch-steering\[data-steering="analog"\]\s*\{[^}]*display: flex;[^}]*grid-template-rows: none;/s);
  assert.match(controls, /onPointerCancel=\{release\}[\s\S]*onLostPointerCapture=\{lostCapture\}[\s\S]*onTouchCancel=\{touchEnd\}/,
    'stik dibersihkan ketika gestur dibatalkan');
  assert.match(controls, /if \(touch\.current === null && !e\.currentTarget\.hasPointerCapture\(e\.pointerId\)\) release\(e\)/,
    'fallback touchmove tetap berfungsi jika pointer capture tidak tersedia');
});
