import test from 'node:test';
import assert from 'node:assert/strict';
import { selectHelmetContactHeight, softenTopSurface } from '../src/game/topSurface.js';

test('tepi tangki diratakan menjadi upper envelope kontinu tanpa menghilangkan perlindungan kontak', () => {
  const nx = 32;
  const nz = 3;
  const raw = new Float32Array(nx * nz).fill(0.7);
  // Panel sisi 70 cm -> atas tangki 98 cm pada satu sel grid 1 cm.
  for (let z = 0; z < nz; z++)
    for (let x = 15; x < 26; x++) raw[z * nx + x] = 0.98;
  const soft = softenTopSurface(raw, nx, nz, 0.01);
  for (let x = 0; x < nx - 1; x++) {
    const a = soft[nx + x];
    const b = soft[nx + x + 1];
    // Di bawah dada (~95 cm) tidak ada kontak; di daerah kontak tepi wajib landai.
    if (Math.min(a, b) >= 0.94)
      assert.ok(Math.abs(a - b) <= 0.0061, `sel ${x} tidak membuat punggung tersentak: ${a} -> ${b}`);
    assert.ok(a >= raw[nx + x], 'permukaan tidak boleh turun di bawah mesh asli');
  }
  assert.ok(Math.abs(soft[nx + 15] - 0.98) < 1e-6);
  assert.ok(soft[nx + 11] > 0.95, 'kontak sudah dimulai sebelum probe mencapai tepi panel');
});

test('helm Arai dan Pedro memakai permukaan asli, dada dan MotoGP lainnya tetap memakai envelope', () => {
  const nx = 32;
  const raw = new Float32Array(nx * 3).fill(0.7);
  for (let z = 0; z < 3; z++)
    for (let x = 15; x < 26; x++) raw[z * nx + x] = 0.98;
  const soft = softenTopSurface(raw, nx, 3, 0.01);
  const surface = (x) => soft[nx + x];
  surface.rawHeight = (x) => raw[nx + x];
  assert.ok(surface(11) > surface.rawHeight(11) + 0.2, 'envelope menonjol di luar windscreen');
  for (const classId of ['moto2', 'moto3']) {
    const helmetHeight = selectHelmetContactHeight(classId, surface);
    assert.equal(helmetHeight(11), raw[nx + 11], `${classId}: tidak menabrak windscreen semu`);
    assert.equal(helmetHeight(15), raw[nx + 15], `${classId}: tetap melindungi permukaan asli`);
  }
  assert.equal(selectHelmetContactHeight('motogp', surface, 'acosta'), surface.rawHeight,
    'Pedro tidak lagi menabrak windscreen semu KTM');
  for (const riderId of ['marquez', 'mir', 'quartararo', 'bezzecchi'])
    assert.equal(selectHelmetContactHeight('motogp', surface, riderId), surface,
      `${riderId}: peta kontak tidak berubah`);
  assert.equal(selectHelmetContactHeight('motogp', surface), surface, 'fallback MotoGP tetap sama');
  assert.equal(selectHelmetContactHeight('moto3', surface), surface.rawHeight);
  assert.equal(selectHelmetContactHeight('motogp', () => 0.8, 'acosta')(11), 0.8,
    'Pedro tanpa peta asli tetap terlindungi');
  assert.equal(selectHelmetContactHeight('moto3', () => 0.8)(11), 0.8, 'fallback tanpa peta asli');
  assert.equal(selectHelmetContactHeight('moto2', null), null, 'aset belum dimuat');
});

test('sel jauh dari motor tetap kosong dan peta input tidak berubah', () => {
  const raw = new Float32Array(25 * 25).fill(-Infinity);
  raw[12 * 25 + 12] = 1;
  const soft = softenTopSurface(raw, 25, 25, 0.01);
  assert.equal(soft[0], -Infinity);
  assert.equal(soft[12 * 25 + 12], 1);
  assert.ok(soft[12 * 25 + 7] > 0.95);
  assert.equal(raw[12 * 25 + 7], -Infinity);
});
