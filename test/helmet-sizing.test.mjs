import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { HELMET_SCALE, fitHelmetPair } from '../src/game/helmetSizing.js';
import { RIDERS } from '../src/game/riders.js';

const models = {
  shoei: 'helmet078',
  hjc: 'helmet065_nospoiler',
  kabuto: 'helmet055_spoiler',
  agv: 'helmet031_spoiler',
  alpinestars: 'helmet_003',
};

function shellSize(brand) {
  const path = new URL(`../bahan 3d/shared/helmet/${brand}/${models[brand]}.gltf`, import.meta.url);
  const data = JSON.parse(readFileSync(path, 'utf8'));
  const position = data.accessors[data.meshes[0].primitives[0].attributes.POSITION];
  return position.min.map((min, axis) => position.max[axis] - min);
}

test('Kabuto dan Alpinestars membesar ringan hingga sebanding dengan model helm MotoGP lain', () => {
  const reference = ['shoei', 'hjc', 'agv'].map(shellSize);
  for (const [riderId, brand] of [['mir', 'kabuto'], ['acosta', 'alpinestars']]) {
    assert.equal(RIDERS.find((rider) => rider.id === riderId)?.helmet, brand);
    const before = shellSize(brand);
    const scale = HELMET_SCALE[brand];
    assert.ok(scale > 1 && scale <= 1.1, `${brand}: pembesaran tetap ringan`);
    for (let axis = 0; axis < 3; axis++) {
      const after = before[axis] * scale;
      const min = Math.min(...reference.map((size) => size[axis]));
      const max = Math.max(...reference.map((size) => size[axis]));
      assert.ok(after >= min - 0.004 && after <= max + 0.004,
        `${brand} sumbu ${axis}: ${after.toFixed(3)} m setara helm lain (${min.toFixed(3)}–${max.toFixed(3)} m)`);
    }
  }
  assert.equal(HELMET_SCALE.shoei, undefined);
  assert.equal(HELMET_SCALE.hjc, undefined);
  assert.equal(HELMET_SCALE.agv, undefined);
  assert.equal(HELMET_SCALE.arai, undefined);
});

test('helm dan visor memakai skala yang sama; helm lainnya serta source bersama tak berubah', () => {
  for (const brand of Object.keys(models).concat('arai')) {
    const source = new THREE.Group();
    const shell = source.clone();
    const visor = source.clone();
    const scale = fitHelmetPair(shell, visor, brand);
    assert.equal(scale, HELMET_SCALE[brand] ?? 1);
    assert.deepEqual(shell.scale.toArray(), [scale, scale, scale], `${brand}: hanya clone helm yang berubah`);
    assert.deepEqual(visor.scale.toArray(), shell.scale.toArray(), `${brand}: visor tetap pas pada cangkang`);
    assert.deepEqual(source.scale.toArray(), [1, 1, 1], `${brand}: source tetap utuh untuk rider berikutnya`);
  }
});
