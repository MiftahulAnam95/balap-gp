import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPrefs, savePrefs } from '../src/prefs.ts';

test('Trajectory Assist default ON hanya di mobile; preferensi eksplisit OFF/ON tetap tersimpan', () => {
  const previous = globalThis.localStorage;
  const store = { value: null, getItem() { return this.value; }, setItem(_key, value) { this.value = value; } };
  globalThis.localStorage = store;
  try {
    assert.equal(loadPrefs(true).trajectoryAssist, true, 'instalasi baru di mobile ON');
    assert.equal(loadPrefs(false).trajectoryAssist, false, 'instalasi baru di desktop OFF');
    store.value = JSON.stringify({ classId: 'moto2', graphicsQuality: 'medium' });
    assert.equal(loadPrefs(true).trajectoryAssist, true, 'preferensi lama tanpa pilihan mewarisi default mobile');
    assert.equal(loadPrefs(true).classId, 'moto2', 'migrasi tidak menghilangkan pilihan lain');
    assert.equal(loadPrefs(false).trajectoryAssist, false, 'preferensi lama di desktop tetap OFF');
    store.value = JSON.stringify({ trajectoryAssist: false });
    assert.equal(loadPrefs(true).trajectoryAssist, false, 'mematikan di pengaturan mobile selalu dihormati');
    savePrefs(loadPrefs(true));
    assert.equal(loadPrefs(true).trajectoryAssist, false, 'OFF bertahan setelah reload');
    store.value = JSON.stringify({ trajectoryAssist: true });
    assert.equal(loadPrefs(false).trajectoryAssist, true, 'ON yang disimpan juga dihormati di desktop');
  } finally {
    globalThis.localStorage = previous;
  }
});
