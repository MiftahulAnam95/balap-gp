import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhotoFullscreenRecovery } from '../src/photoFullscreenRecovery.js';

function setup() {
  const doc = { fullscreenElement: {}, hidden: false };
  let requests = 0;
  let landscape = true;
  const recovery = createPhotoFullscreenRecovery({
    doc,
    isLandscape: () => landscape,
    requestFullscreen: async () => { requests++; return true; },
  });
  return { doc, recovery, requests: () => requests, setLandscape: (value) => { landscape = value; } };
}

test('photo download retries fullscreen once if Android exits it', () => {
  const { doc, recovery, requests } = setup();
  recovery.markDownload();
  doc.fullscreenElement = null;
  recovery.onChange();
  recovery.onChange();
  assert.equal(requests(), 1);
  recovery.cancel();
});

test('download foto dengan API WebKit juga mengembalikan fullscreen sesudah keluar sendiri', () => {
  const doc = { fullscreenElement: null, webkitFullscreenElement: {}, hidden: false };
  let requests = 0;
  const recovery = createPhotoFullscreenRecovery({ doc, isLandscape: () => true,
    requestFullscreen: async () => { requests++; return true; } });
  recovery.markDownload();
  doc.webkitFullscreenElement = null;
  recovery.onChange();
  assert.equal(requests, 1);
  recovery.cancel();
});

test('a deliberate fullscreen exit does not trigger photo recovery', () => {
  const { doc, recovery, requests } = setup();
  recovery.markDownload();
  recovery.cancel();
  doc.fullscreenElement = null;
  recovery.onChange();
  assert.equal(requests(), 0);
});

test('do not retry for downloads outside fullscreen or while a dialog hides the tab', () => {
  const { doc, recovery, requests, setLandscape } = setup();
  doc.fullscreenElement = null;
  recovery.markDownload();
  recovery.onChange();
  assert.equal(requests(), 0);

  doc.fullscreenElement = {};
  recovery.markDownload();
  doc.fullscreenElement = null;
  doc.hidden = true;
  recovery.onChange();
  setLandscape(false);
  doc.hidden = false;
  recovery.onChange();
  assert.equal(requests(), 0);
  setLandscape(true);
  recovery.onChange();
  assert.equal(requests(), 1);
  recovery.cancel();
});
