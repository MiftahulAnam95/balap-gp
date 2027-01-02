import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/game/input.js';

function withInput(run) {
  const original = globalThis.window;
  globalThis.window = new EventTarget();
  const input = new Input(() => {}, () => 'running');
  try { run(input); } finally { input.dispose(); globalThis.window = original; }
}

test('ketukan belok kiri/kanan berlaku pada read berikutnya, termasuk saat kedua jari ditahan', () => withInput((input) => {
  assert.equal(input.read().steer, 0);
  input.setTouch('right', true);
  assert.equal(input.read().steer, 1);
  input.setTouch('left', true);
  assert.equal(input.read().steer, -1, 'kiri langsung menang tanpa menunggu kanan dilepas');
  input.setTouch('right', true);
  assert.equal(input.read().steer, 1, 'kanan dan kiri simetris saat beralih cepat');
  input.setTouch('left', true);
  assert.equal(input.read().steer, -1, 'ketukan kiri ulang tetap memperbarui prioritas');
  input.setTouch('left', false);
  assert.equal(input.read().steer, 1);
  input.setTouch('right', false);
  assert.equal(input.read().steer, 0);
  input.clear();
  input.setTouch('left', true);
  assert.equal(input.read().steer, -1, 'ketukan baru langsung bekerja setelah input.clear()');
  input.setTouch('left', false);
  assert.equal(input.read().steer, 0);
}));
