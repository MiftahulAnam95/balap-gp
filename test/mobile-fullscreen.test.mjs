import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activeFullscreenElement, appProvidesFullscreen, canUseFullscreen, exitGameFullscreen, installedDisplayMode, isIOSDevice, needsMobileFullscreen, requestGameFullscreen } from '../src/mobileFullscreen.js';

const session = { mobile: true, landscape: true, immersive: false, phase: 'running' };

test('ponsel landscape wajib layar penuh saat balapan, jeda, dan replay; menu/hasil/foto tetap bisa dipakai', () => {
  for (const phase of ['running', 'paused', 'replay'])
    assert.equal(needsMobileFullscreen({ ...session, phase }), true, `${phase}: gate fullscreen`);
  assert.equal(needsMobileFullscreen({ ...session, phase: 'menu' }), false);
  assert.equal(needsMobileFullscreen({ ...session, results: true }), false, 'hasil balapan tidak ditutupi gate');
  assert.equal(needsMobileFullscreen({ ...session, phase: 'replay', results: true }), true, 'replay balapan tetap perlu fullscreen');
  assert.equal(needsMobileFullscreen({ ...session, phase: 'paused', photo: true }), false, 'unduhan foto tidak terhalang');
  assert.equal(needsMobileFullscreen({ ...session, mobile: false }), false, 'desktop bebas memilih fullscreen');
  assert.equal(needsMobileFullscreen({ ...session, landscape: false }), false, 'portrait memiliki gate rotasi sendiri');
  assert.equal(needsMobileFullscreen({ ...session, immersive: true }), false, 'ketukan fullscreen menutup gate');
  assert.equal(needsMobileFullscreen({ ...session, bypass: true }), false, 'pemain boleh melanjutkan tanpa fullscreen');
  assert.equal(needsMobileFullscreen({ ...session, available: false }), false,
    'iPhone/browser tanpa API tidak boleh dikunci oleh gate yang mustahil dipenuhi');
});

test('Android standalone tidak sama dengan fullscreen; WebAPK fullscreen dan iOS standalone tetap fallback', () => {
  const browser = (mode, agent, standalone = false) => ({
    matchMedia: (query) => ({ matches: query === `(display-mode: ${mode})` }),
    navigator: { userAgent: agent, maxTouchPoints: 5, standalone },
  });
  const android = 'Mozilla/5.0 (Linux; Android 14)';
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)';
  assert.equal(installedDisplayMode(browser('standalone', android)), true);
  assert.equal(appProvidesFullscreen(browser('standalone', android)), false,
    'Chrome Android standalone menyembunyikan toolbar, tetapi bukan bilah OS');
  assert.equal(needsMobileFullscreen({ ...session, immersive: appProvidesFullscreen(browser('standalone', android)) }), true,
    'balapan Android standalone tanpa Fullscreen API aktif tetap meminta fullscreen');
  assert.equal(appProvidesFullscreen(browser('none', android, true)), false,
    'flag navigator.standalone pada Android bukan alasan melewatkan API fullscreen');
  assert.equal(appProvidesFullscreen(browser('fullscreen', android)), true);
  assert.equal(installedDisplayMode(browser('none', ios, true)), true);
  assert.equal(appProvidesFullscreen(browser('standalone', ios)), true,
    'iPhone/iPad di layar utama tak mempunyai Fullscreen API elemen');
  assert.equal(appProvidesFullscreen(browser('none', ios, true)), true);
  assert.equal(appProvidesFullscreen(browser('none', android)), false);
  assert.equal(installedDisplayMode(browser('none', android)), false);
});

test('iPhone dan iPadOS dikenali untuk petunjuk pemasangan, tanpa mengklaim Safari mendukung Fullscreen API', () => {
  assert.equal(isIOSDevice({ navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', maxTouchPoints: 5 } }), true);
  assert.equal(isIOSDevice({ navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 } }), true);
  assert.equal(isIOSDevice({ navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 } }), false);
  assert.equal(isIOSDevice({ navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 } }), false);
});

test('API fullscreen standar dipanggil langsung saat klik dan tidak mengulang permintaan yang aktif', async () => {
  const doc = new EventTarget();
  doc.fullscreenElement = null;
  doc.fullscreenEnabled = true;
  let requests = 0, exits = 0;
  doc.documentElement = { requestFullscreen(options) {
    requests++;
    assert.deepEqual(options, { navigationUI: 'hide' }, 'minta UI navigasi disembunyikan bila browser mendukung');
    doc.fullscreenElement = this;
    doc.dispatchEvent(new Event('fullscreenchange'));
    return Promise.resolve();
  } };
  doc.exitFullscreen = () => {
    exits++;
    doc.fullscreenElement = null;
    doc.dispatchEvent(new Event('fullscreenchange'));
    return Promise.resolve();
  };
  const entered = requestGameFullscreen(doc);
  assert.equal(requests, 1, 'native request harus sinkron pada user activation, sebelum await');
  assert.equal(await entered, true);
  assert.equal(activeFullscreenElement(doc), doc.documentElement);
  assert.equal(await requestGameFullscreen(doc), true);
  assert.equal(requests, 1, 'tombol tidak meminta ulang saat sudah fullscreen');
  assert.equal(await exitGameFullscreen(doc), true);
  assert.equal(exits, 1);
});

test('WebKit mobile tanpa fullscreenEnabled standar masuk/keluar lewat API dan event berawalan webkit', async () => {
  const doc = new EventTarget();
  doc.webkitFullscreenElement = null;
  doc.fullscreenEnabled = false;
  doc.webkitFullscreenEnabled = true;
  let requests = 0, exits = 0;
  doc.documentElement = { webkitRequestFullscreen(options) {
    requests++;
    assert.equal(options, undefined, 'WebKit lama tidak diberi opsi navigasi yang mungkin tidak didukung');
    queueMicrotask(() => {
      doc.webkitFullscreenElement = this;
      doc.dispatchEvent(new Event('webkitfullscreenchange'));
    });
    // WebKit lama mengembalikan void, bukan Promise.
  } };
  doc.webkitExitFullscreen = () => {
    exits++;
    doc.webkitFullscreenElement = null;
    doc.dispatchEvent(new Event('webkitfullscreenchange'));
  };
  doc.exitFullscreen = () => { throw new Error('API standar tidak sedang aktif'); };
  assert.equal(canUseFullscreen(doc), true);
  const entered = requestGameFullscreen(doc);
  assert.equal(requests, 1, 'ketukan tidak ditunda sampai UI/render berikutnya');
  assert.equal(await entered, true, 'event vendor menyelesaikan permintaan tanpa Promise');
  assert.equal(activeFullscreenElement(doc), doc.documentElement);
  assert.equal(await exitGameFullscreen(doc), true);
  assert.equal(exits, 1);
  assert.equal(activeFullscreenElement(doc), null);
});

test('Promise fullscreen yang resolve sebelum fullscreenchange tetap menunggu status aktif', async () => {
  const doc = new EventTarget();
  doc.fullscreenElement = null;
  doc.fullscreenEnabled = true;
  doc.documentElement = { requestFullscreen() {
    setTimeout(() => {
      doc.fullscreenElement = this;
      doc.dispatchEvent(new Event('fullscreenchange'));
    }, 0);
    return Promise.resolve();
  } };
  assert.equal(await requestGameFullscreen(doc), true,
    'fulfillment dan event dari browser tak selalu datang di urutan yang sama');
});

test('browser tanpa dukungan atau yang menolak fullscreen tetap dapat melewati gate tanpa error', async () => {
  const doc = { documentElement: {}, fullscreenEnabled: false };
  assert.equal(canUseFullscreen(doc), false);
  assert.equal(await requestGameFullscreen(doc), false);
  doc.fullscreenEnabled = true;
  doc.documentElement.requestFullscreen = () => Promise.reject(new DOMException('NotAllowed', 'NotAllowedError'));
  assert.equal(canUseFullscreen(doc), true);
  assert.equal(await requestGameFullscreen(doc), false);
  assert.equal(await exitGameFullscreen(doc), true);
});

test('tombol fullscreen tidak disembunyikan di desktop, menu detail, atau mode aplikasi', () => {
  const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const app = source('App.tsx');
  const menu = source('menu/MainMenu.tsx');
  const button = source('FullscreenButton.tsx');
  const floating = app.match(/className="fullscreen-retry[^"]*"/)?.[0];
  assert.ok(floating, 'tombol fullscreen dipasang di gameplay');
  assert.match(app, /const installed = !fullscreenActive && appProvidesFullscreen\(window\)/,
    'Android standalone bukan immersive dan API fullscreen aktif tidak boleh menonaktifkan tombol');
  assert.doesNotMatch(app, /installedDisplayMode\(window\)/,
    'jangan melewatkan request pada Android standalone dengan menganggapnya fullscreen');
  assert.match(floating, /\bflex\b/, 'tombol harus terlihat juga pada pointer desktop');
  assert.doesNotMatch(floating, /\bhidden\b|pointer:coarse/, 'jangan batasi ke layar sentuh');
  assert.match(menu, /actions=\{fullscreenButton\}/, 'tombol tetap ada saat memilih mode');
  assert.doesNotMatch(button, /disabled=/, 'ikon harus dapat diklik walau API fullscreen tidak tersedia');
  assert.match(button, /Opsi layar penuh/, 'tombol tanpa API membuka petunjuk');
  assert.match(button, /Info tampilan aplikasi/, 'mode aplikasi tetap menyediakan penjelasan yang bisa diketuk');
  assert.match(button, /data-fullscreen-toggle/, 'auto fullscreen tidak boleh menyalip aksi tombol ini');
  assert.match(app, /document\.addEventListener\("click", onFirstGesture, true\)/,
    'auto fullscreen harus retry langsung saat ketukan menu pertama, bukan hanya onload');
  assert.match(app, /available: fullscreenAvailable/, 'browser tanpa API tidak dipaksa membuka gate');
  assert.match(app, /replay-fullscreen[\s\S]*?phase === "running"/, 'tombol replay terpisah dari tombol gameplay');
  assert.match(source('menu/menu.css'), /\.gp-launch\.is-closing \{ pointer-events: none;/,
    'setelah sesi aktif animasi launch tidak lagi menghalangi ketukan fullscreen');
});
