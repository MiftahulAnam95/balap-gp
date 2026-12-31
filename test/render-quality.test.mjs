import test from 'node:test';
import assert from 'node:assert/strict';
import { renderQuality } from '../src/game/renderQuality.js';

test('layar ponsel DPR tinggi tetap tajam meski FPS adaptif menurunkan skala', () => {
  const { pixelRatio, minScale } = renderQuality(844, 390, 3, true, false);
  assert.equal(pixelRatio, 2, 'framebuffer ponsel 2x CSS, bukan 1,5x');
  assert.equal(minScale, 0.75, 'target 3D tidak boleh lebih kecil dari 1,5x CSS');
  assert.ok(Math.round(844 * pixelRatio * minScale) >= 1266);
  assert.ok(Math.round(390 * pixelRatio * minScale) >= 585);
});

test('resolusi 3D adaptif tetap terbatas pada layar besar dan DPR rendah', () => {
  const tablet = renderQuality(1366, 1024, 3, true, false);
  assert.equal(tablet.pixelRatio, 1.5, 'tablet besar tidak dialokasikan framebuffer 2x');
  assert.ok(tablet.pixelRatio * tablet.minScale >= 1.1, 'tidak kembali menjadi sub-pixel CSS');
  const lowDpr = renderQuality(844, 390, 1.25, true, false);
  assert.equal(lowDpr.pixelRatio, 1.25);
  assert.equal(lowDpr.minScale, 1, 'tidak memaksa skala lebih dari 1 pada layar DPR rendah');
});

test('desktop dan replay close-up mempertahankan kebijakan resolusi sebelumnya', () => {
  assert.deepEqual(renderQuality(844, 390, 3, false, false), { pixelRatio: 1.5, minScale: 0.55 });
  const replay = renderQuality(844, 390, 3, true, true);
  assert.ok(replay.pixelRatio > 1.9 && replay.pixelRatio < 2);
  assert.equal(replay.minScale, 0.82);
  assert.deepEqual(renderQuality(1920, 1080, 1, false, false), { pixelRatio: 1, minScale: 0.55 });
});
