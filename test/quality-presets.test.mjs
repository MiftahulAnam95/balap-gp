import test from 'node:test';
import assert from 'node:assert/strict';
import { graphicsQuality, normalizeGraphicsQuality, renderQuality } from '../src/game/renderQuality.js';

test('High tetap hasil lama; Low/Medium mengubah DPR dan budget piksel tanpa menyentuh HUD', () => {
  for (const [w, h, dpr, mobile] of [[844, 390, 3, true], [1920, 1080, 2, false], [1366, 1024, 3, true]]) {
    const args = [w, h, dpr, mobile, false];
    const high = renderQuality(...args, 'high');
    assert.deepEqual(high, renderQuality(...args));
    const medium = renderQuality(...args, 'medium');
    const low = renderQuality(...args, 'low');
    assert.ok(low.pixelRatio < medium.pixelRatio && medium.pixelRatio < high.pixelRatio,
      `resolusi nyata ${w}×${h}: low/medium/high berbeda`);
    assert.ok(w * h * low.pixelRatio ** 2 <= 800_001);
    assert.ok(w * h * medium.pixelRatio ** 2 <= 1_200_001);
    assert.ok(low.minScale <= 1 && medium.minScale <= 1);
  }
  assert.equal(normalizeGraphicsQuality('alien'), 'high');
  assert.equal(normalizeGraphicsQuality('medium'), 'medium');
});

test('preset mengurangi MSAA, bayangan, dan refleksi tanpa menonaktifkan kualitas foto', () => {
  for (const mobile of [true, false]) {
    const high = graphicsQuality(mobile, 0, null, 'wet', 'high');
    const medium = graphicsQuality(mobile, 0, null, 'wet', 'medium');
    const low = graphicsQuality(mobile, 0, null, 'wet', 'low');
    assert.deepEqual(high, graphicsQuality(mobile, 0, null, 'wet'));
    assert.ok(medium.samples < high.samples && low.samples <= medium.samples);
    assert.ok(medium.shadowSize < high.shadowSize && low.shadowSize <= medium.shadowSize);
    assert.equal(low.castShadow, false);
    assert.equal(low.reflectionVisible, false);
    assert.deepEqual(graphicsQuality(mobile, 2, {}, 'wet', 'low'),
      graphicsQuality(false, 0, null, 'wet'), 'ekspor foto memakai jalur penuh lama');
  }
  const down = graphicsQuality(true, 2, null, 'wet', 'medium');
  assert.equal(down.castShadow, false, 'adaptasi mobile tetap dapat menurunkan efek lebih jauh');
  assert.equal(down.reflectionVisible, false);
});
