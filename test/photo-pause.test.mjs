import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { PhotoMode } from '../src/game/photoMode.js';
import { REPLAY_MODES } from '../src/game/replay.js';
import { Input } from '../src/game/input.js';

test('photo camera takes the live paused bike pose without requiring replay samples', () => {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.12, 4200);
  camera.position.set(11, 2, 17);
  const sample = { x: 12, z: 18, course: 0.4, lean: 0.12, brake: 0.3 };
  const source = { sample, playing: false, mode: 'first', justCut: false };
  const photo = new PhotoMode(camera, source);
  assert.equal(photo.resume, false);
  assert.ok(photo.target.distanceTo(new Vector3(sample.x, photo.target.y, sample.z)) < 1);
  assert.ok(photo.update(1 / 60, camera.aspect));
  const firstPosition = photo.camera.position.clone();
  photo.orbit(0.5, 0.1);
  photo.setZoom(1.5);
  assert.ok(photo.update(1 / 60, camera.aspect));
  assert.ok(photo.camera.position.distanceTo(firstPosition) > 0.1);
  assert.equal(sample.course, 0.4, 'orbit does not alter the live pose');
  assert.equal(photo.update(1 / 60, camera.aspect), false, 'no redraw for a static photo');
});

test('panning foto tidak menggerakkan kamera atau mengubah Dolly Zoom pada replay', () => {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.12, 4200);
  camera.position.set(3, 2, 6);
  const sample = { x: 2, z: 3, course: 0.6, lean: 0.2, brake: 0 };
  const photo = new PhotoMode(camera, { sample, mode: 'dolly', playing: false, justCut: false });
  assert.equal(photo.panning, false, 'kamera replay Dolly tidak mengaktifkan efek foto otomatis');
  assert.ok(REPLAY_MODES.some((mode) => mode.id === 'dolly' && mode.label === 'Dolly Zoom'),
    'Dolly Zoom tetap tersedia di pilihan kamera replay');
  photo.update(1 / 60, camera.aspect);
  const frozen = photo.camera.position.clone();
  photo.setPanning(true);
  photo.setPanningStrength(0.8);
  assert.equal(photo.update(1 / 60, camera.aspect), true, 'efek baru harus menggambar ulang pratinjau');
  assert.ok(photo.camera.position.distanceTo(frozen) < 1e-9, 'panning adalah blur latar, bukan sapuan kamera');
  assert.equal(photo.update(2, camera.aspect), false, 'foto statis tidak memutar kamera otomatis');
  photo.setPanningStrength(10);
  assert.equal(photo.panningStrength, 1);
  photo.setPanningStrength(-1);
  assert.equal(photo.panningStrength, 0);
  photo.reset();
  assert.equal(photo.panning, false);
  assert.equal(photo.panningStrength, 0.65);
  assert.equal(sample.course, 0.6);
});

test('P opens paused photo; Escape closes it without asking to resume the race', () => {
  globalThis.window = new EventTarget();
  let phase = 'paused';
  let photo = false;
  const actions = [];
  const input = new Input((action) => {
    actions.push(action);
    if (action === 'photo') photo = !photo;
    if (action === 'pause') phase = 'running';
  }, () => photo ? 'photo' : phase);
  const key = (code, opts = {}) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false, ctrlKey: false, metaKey: false }, opts);
    window.dispatchEvent(event);
    return event;
  };
  try {
    key('KeyP', { ctrlKey: true });
    assert.deepEqual(actions, [], 'Ctrl+P is not intercepted');
    assert.ok(key('KeyP').defaultPrevented);
    assert.equal(photo, true);
    key('Escape');
    assert.equal(photo, false);
    assert.equal(phase, 'paused');
    assert.deepEqual(actions, ['photo', 'photo']);
    key('Escape');
    assert.equal(phase, 'running');
  } finally { input.dispose(); }
});
