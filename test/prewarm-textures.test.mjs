import test from 'node:test';
import assert from 'node:assert/strict';
import { prewarmModelTextures } from '../src/game/prewarmTextures.js';

test('atlas motor dan rider diunggah sekali saat loading, bukan mesh tersembunyi', () => {
  const a = {}, b = {}, hidden = {}, calls = [];
  const mesh = (texture, visible = true) => ({ visible, material: { map: texture }, children: [] });
  const model = {
    motorAsset: { root: { visible: true, children: [mesh(a), mesh(a), mesh(hidden, false)] } },
    assetRider: { root: { visible: true, children: [mesh(b), mesh(a)] } },
  };
  const renderer = { initTexture: (texture) => calls.push(texture) };
  const warmed = prewarmModelTextures(renderer, model);
  assert.deepEqual(calls, [a, b]);
  prewarmModelTextures(renderer, model, warmed);
  assert.deepEqual(calls, [a, b]);
  assert.equal(warmed.has(hidden), false);
  assert.deepEqual([...prewarmModelTextures(renderer, {})], [], 'belum ada aset tidak memanggil GPU');
  assert.throws(() => prewarmModelTextures({ ...renderer, getContext: () => ({ isContextLost: () => true }) }, model),
    /WebGL kehilangan konteks/, 'kehilangan konteks GPU harus menahan grid');
});
