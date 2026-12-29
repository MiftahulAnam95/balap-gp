import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector2 } from 'three';
import { createTrack, startDistance, START_AFTER_LAST } from '../src/game/track.js';
import { ReplaySystem } from '../src/game/replay.js';
import { DOLLY_NEAR, DOLLY_FAR, PhotoMode, riderFocus } from '../src/game/photoMode.js';

test('Time Attack grid starts shortly after the final corner on both circuits', () => {
  for (const id of ['tanjung', 'samudra']) {
    const track = createTrack(id);
    const last = track.corners[track.corners.length - 1];
    const distance = startDistance(track);
    assert.ok(Math.abs(distance - (last.end * track.ds + START_AFTER_LAST)) < 1e-6);
    assert.ok(distance < track.length);
  }
});

function setup(id) {
  const track = createTrack(id);
  const replay = new ReplaySystem(track);
  const camera = new PerspectiveCamera(60, 844 / 390, 0.12, 4200);
  const pose = track.pose(0);
  Object.assign(replay.sample, { x: pose.x, z: pose.z, course: pose.heading, v: 70 });
  return { camera, replay };
}

function viewHeight(camera, target) {
  return camera.getViewSize(camera.position.distanceTo(target), new Vector2()).y;
}

for (const id of ['tanjung', 'samudra']) {
  test(`${id}: mobile TV and Heli frame the rider more tightly`, () => {
    const { camera, replay } = setup(id);
    const focus = riderFocus(camera.position.clone(), replay.sample);
    for (const mode of ['tv', 'heli']) {
      replay.setCameraMode(mode);
      replay.updateCamera(1 / 60, camera, null, null, false);
      const wide = viewHeight(camera, focus);
      replay.justCut = true;
      replay.updateCamera(1 / 60, camera, null, null, true);
      const close = viewHeight(camera, focus);
      assert.ok(close < wide && close > 2, `${mode}: ${close} vs ${wide}`);
    }
  });
}

test('Dolly Zoom changes distance and field of view, not the scale at the rider', () => {
  const { camera, replay } = setup('samudra');
  replay.setCameraMode('dolly');
  replay.updateCamera(1 / 60, camera, null, null, true);
  const near = camera.fov;
  const height = viewHeight(camera, replay.aimPos);
  replay.time = 3.5;
  replay.updateCamera(1 / 60, camera, null, null, true);
  assert.ok(camera.fov < near);
  assert.ok(Math.abs(viewHeight(camera, replay.aimPos) - height) < 1e-6);
});

test('Photo orbit, manual dolly and autoplay do not move the replay camera or clock', () => {
  const { camera, replay } = setup('tanjung');
  replay.time = 8.2;
  replay.updateCamera(1 / 60, camera, null, null, true);
  const saved = camera.clone();
  const photo = new PhotoMode(camera, replay);
  photo.orbit(0.5, 0.2);
  photo.setZoom(1.3);
  photo.dolly = true;
  photo.setDistance(DOLLY_NEAR);
  photo.update(0, camera.aspect);
  const height = viewHeight(photo.camera, photo.target);
  photo.auto = true;
  photo.update(1, camera.aspect);
  assert.ok(photo.distance > DOLLY_NEAR);
  photo.setDistance(DOLLY_FAR);
  photo.update(0, camera.aspect);
  assert.equal(photo.update(1, camera.aspect), false);
  assert.ok(Math.abs(viewHeight(photo.camera, photo.target) - height) < 1e-6);
  assert.equal(replay.time, 8.2);
  assert.ok(camera.position.equals(saved.position));
  assert.ok(camera.quaternion.equals(saved.quaternion));
  assert.equal(camera.fov, saved.fov);
});