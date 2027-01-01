import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMenuAssetGate } from '../src/game/menuAssetGate.js';

function deferredBike() {
  let resolve, reject;
  const pending = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  const bike = { whenReady: () => pending, motorAsset: null, assetRider: null, topSurface: null };
  return { bike, resolve, reject, install: () => Object.assign(bike, {
    motorAsset: {}, assetRider: {}, topSurface: () => 0,
  }) };
}

test('pemuatan pilihan lama tidak boleh membuka start untuk rider yang baru', async () => {
  const history = [];
  const gate = createMenuAssetGate((s) => history.push({ ...s }));
  const marc = deferredBike();
  const veda = deferredBike();
  const oldRequest = gate.watch(marc.bike, 'motogp:marquez', 'Marc Márquez');
  assert.equal(gate.readyFor('motogp:marquez'), false);
  const latest = gate.watch(veda.bike, 'moto3:veda', 'Veda Pratama');
  marc.install(); marc.resolve();
  await oldRequest;
  assert.equal(gate.status.key, 'moto3:veda');
  assert.equal(gate.status.state, 'loading', 'promise lama yang selesai belakangan diabaikan');
  assert.equal(gate.readyFor('motogp:marquez'), false);
  assert.equal(gate.readyFor('moto3:veda'), false);
  veda.install(); veda.resolve();
  await latest;
  assert.equal(gate.readyFor('moto3:veda'), true);
  assert.deepEqual(history.map((s) => s.state), ['loading', 'loading', 'ready']);
});

test('kegagalan atau model parsial tetap mengunci sesi; retry pilihan yang sama berhasil', async () => {
  const gate = createMenuAssetGate(() => {});
  const failed = deferredBike();
  const first = gate.watch(failed.bike, 'motogp:mir', 'Joan Mir');
  failed.reject(new Error('offline'));
  await first;
  assert.equal(gate.readyFor('motogp:mir'), false);
  assert.match(gate.status.error, /Joan Mir.*coba lagi/);

  const partial = deferredBike();
  const second = gate.watch(partial.bike, 'motogp:mir', 'Joan Mir');
  partial.motorAsset = {}; partial.assetRider = {}; // permukaan kontak belum ada
  partial.resolve();
  await second;
  assert.equal(gate.status.state, 'error');
  assert.equal(gate.readyFor('motogp:mir'), false);

  const retry = deferredBike();
  const third = gate.watch(retry.bike, 'motogp:mir', 'Joan Mir');
  assert.equal(gate.status.state, 'loading');
  retry.install(); retry.resolve();
  await third;
  assert.equal(gate.readyFor('motogp:mir'), true);
  gate.invalidate();
  assert.equal(gate.readyFor('motogp:mir'), false);
});

test('Time Attack dan Quick Race memakai tombol terkunci, Enter dan handler memeriksa pilihan terpasang', () => {
  const setup = readFileSync(new URL('../src/menu/TimeAttackSetup.tsx', import.meta.url), 'utf8');
  const menu = readFileSync(new URL('../src/menu/MainMenu.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(setup, /disabled=\{trackLoading \|\| assetStatus\.state !== "ready"\}/);
  assert.match(setup, /<MenuAssetNotice status=\{assetStatus\}/);
  assert.match(setup, /assetStatus\.state === "error" && <button[^>]+onClick=\{onRetryAssets\}/);
  assert.match(menu, /screen === "timeattack"[\s\S]*?<TimeAttackSetup[\s\S]*?screen === "quickrace"[\s\S]*?<TimeAttackSetup/);
  assert.match(menu, /else if \(!trackLoading && assetStatus\.state === "ready"\)/);
  assert.match(app, /game\.classId !== classId \|\| game\.riderId !== riderId \|\| !assetGate\.readyFor\(assetKey\)/);
});
