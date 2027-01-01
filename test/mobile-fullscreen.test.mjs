import test from 'node:test';
import assert from 'node:assert/strict';
import { installedDisplayMode, needsMobileFullscreen } from '../src/mobileFullscreen.js';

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
  assert.equal(needsMobileFullscreen({ ...session, bypass: true }), false, 'browser yang menolak fullscreen tidak mengunci game');
});

test('WebAPK Chrome dan mode standalone iOS dianggap immersive meski fullscreenElement kosong', () => {
  const browser = (mode, standalone = false) => ({
    matchMedia: (query) => ({ matches: query.includes(mode) }),
    navigator: { standalone },
  });
  assert.equal(installedDisplayMode(browser('fullscreen')), true);
  assert.equal(installedDisplayMode(browser('standalone')), true);
  assert.equal(installedDisplayMode(browser('none', true)), true);
  assert.equal(installedDisplayMode(browser('none')), false);
});
