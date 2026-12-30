import test from 'node:test';
import assert from 'node:assert/strict';
import { createTreeGeometry, TREE_VARIANTS } from '../src/game/trees.js';

test('tree shapes are varied and use fewer triangles at long range', () => {
  const proportions = new Set();
  for (let variant = 0; variant < TREE_VARIANTS.length; variant++) {
    const near = createTreeGeometry(variant);
    const far = createTreeGeometry(variant, true);
    const attrs = near.attributes;
    assert.ok(near.index.count > far.index.count * 2, `${TREE_VARIANTS[variant].name}: distant LOD`);
    assert.ok(near.boundingBox.max.y > 6, 'a tree needs a visible trunk and crown');
    assert.ok(near.boundingBox.min.y > -0.1, 'roots should stay near ground level');
    assert.ok(attrs.position.count === attrs.color.count && attrs.position.count === attrs.uv.count);
    assert.ok(attrs.position.array.every(Number.isFinite));
    assert.ok(attrs.normal.array.every(Number.isFinite));
    assert.ok(attrs.uv.array.every((v) => v >= 0 && v <= 1));
    proportions.add(Math.round((near.boundingBox.max.y / (near.boundingBox.max.x - near.boundingBox.min.x)) * 10));
    near.dispose();
    far.dispose();
  }
  assert.ok(proportions.size > 1, 'the silhouettes should not all have the same proportions');
});