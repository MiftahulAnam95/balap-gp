import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { requireBikeAssets } from '../src/game/bikeReadiness.js';

const complete = () => ({ motorAsset: {}, assetRider: {}, topSurface: () => 0 });

test('motor, pembalap, dan peta kontak wajib lengkap sebelum masuk trek', async () => {
  let finish;
  const bike = { whenReady: () => new Promise((resolve) => { finish = resolve; }) };
  const waiting = requireBikeAssets(bike, 'Marc Márquez');
  let done = false;
  void waiting.then(() => { done = true; }, () => {});
  await Promise.resolve();
  assert.equal(done, false, 'waktu/animasi loading tidak boleh meloloskan model belum siap');
  Object.assign(bike, complete());
  finish();
  await waiting;
  assert.equal(done, true);
  for (const missing of ['motorAsset', 'assetRider', 'topSurface']) {
    const partial = { ...complete(), whenReady: () => Promise.resolve() };
    delete partial[missing];
    await assert.rejects(requireBikeAssets(partial, 'Marc Márquez'),
      (error) => error.message.includes('Marc Márquez') && error.cause?.message.includes('belum terpasang'));
  }
});

test('gagal jaringan tetap menahan grid dan memberi pesan retry', async () => {
  await assert.rejects(requireBikeAssets({ whenReady: () => Promise.reject(new Error('offline')) }, 'Marc Márquez'),
    (error) => /gagal dimuat.*coba lagi/.test(error.message) && error.cause?.message === 'offline');
});

test('UI Time Attack memakai persiapan dan start yang memverifikasi aset, bukan start sinkron', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const game = readFileSync(new URL('../src/game/game.js', import.meta.url), 'utf8');
  assert.match(app, /kind === "race" \? game\.prepareRace\.bind\(game\) : game\.prepareTimeAttack\.bind\(game\)/);
  assert.match(app, /: await game\.startTimeAttack\(selected\)/);
  assert.doesNotMatch(app, /else game\.start\(selected\)/);
  assert.match(game, /async prepareTimeAttack\(onProgress\)[\s\S]*?await requireBikeAssets\(this\.bike, player\.name\);[\s\S]*?prewarmModelTextures\(this\.renderer, this\.bike\)/);
  assert.match(game, /async startTimeAttack\(condition = 'day'\)[\s\S]*?await this\.prepareTimeAttack\(\);[\s\S]*?launchId !== this\.raceLaunchId[\s\S]*?this\.start\(condition\)/);
  assert.match(game, /preloadMenuRiders\(\) \{[\s\S]*?if \(this\.mobileDevice \|\| this\.classId !== 'motogp'\) return/,
    'ponsel Time Attack tidak mem-parse empat model Quick Race di belakang menu');
  assert.match(game, /async prepareRace\(onProgress\)[\s\S]*?this\.ensureRivals\(rivals, false\)/,
    'Quick Race tetap memuat seluruh peserta saat diminta');
});
