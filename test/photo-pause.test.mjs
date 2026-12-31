import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { PhotoMode } from '../src/game/photoMode.js';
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
