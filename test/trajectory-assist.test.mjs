import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTrack, HALF_WIDTH, SURFACE } from '../src/game/track.js';
import { lineOffset, makeBrakePlanner } from '../src/game/trajectoryPlan.js';
import { TrajectoryAssist, trajectoryAssistVisible } from '../src/game/trajectoryAssist.js';

test('Trajectory Assist hanya tampil di gameplay, bukan menu atau replay', () => {
  for (const phase of ['menu', 'running', 'paused', 'replay']) {
    assert.equal(trajectoryAssistVisible(false, phase), false, `${phase}: preferensi OFF`);
    assert.equal(trajectoryAssistVisible(true, phase), phase === 'running' || phase === 'paused',
      `${phase}: replay tetap tersembunyi saat diputar, dijeda, maupun di-seek`);
  }
});

for (const id of ['tanjung', 'samudra', 'sentul']) {
  test(`Trajectory Assist mengikuti racing line di atas aspal ${id} dan dibersihkan saat ganti sirkuit`, () => {
    const track = createTrack(id);
    const scene = new THREE.Scene();
    const overlay = new TrajectoryAssist(scene, track);
    const positions = overlay.green.geometry.getAttribute('position');
    const uv = overlay.green.geometry.getAttribute('uv');
    assert.equal(positions.count, (track.N + 1) * 2);
    assert.equal(uv.count, positions.count, 'marka punya UV agar cat aus mengikuti jarak trek');
    assert.equal(overlay.green.geometry.getAttribute('normal').getY(0), 1);
    assert.equal(overlay.green.geometry.index.count, track.N * 6);
    for (const mesh of [overlay.green, overlay.red]) {
      assert.equal(mesh.material.type, 'MeshStandardMaterial', 'marka matte mengikuti cahaya aspal');
      assert.equal(mesh.material.transparent, true);
      assert.equal(mesh.material.opacity, 0.5, 'kedua marka masing-masing maksimal 50% opacity');
      assert.equal(mesh.material.roughness, 1);
      assert.equal(mesh.material.depthWrite, false);
      assert.equal(mesh.material.toneMapped, true);
      assert.equal(mesh.material.alphaMap, overlay.wear);
    }
    assert.equal(overlay.wear.wrapT, THREE.RepeatWrapping);
    const { data, width } = overlay.wear.image;
    const alphaAt = (x, y) => data[(y * width + x) * 4 + 1];
    assert.ok(alphaAt(0, 18) < alphaAt(16, 18) / 4, 'tepian memudar ke dalam aspal');
    assert.ok(alphaAt(16, 18) <= 255, 'tekstur tak pernah menambah opacity di atas 50%');
    for (let i = 0; i < track.N; i += 17) {
      const d = lineOffset(track, i);
      assert.ok(Math.abs(d) <= HALF_WIDTH - .6);
      assert.equal(track.surfaceAt(i, d), SURFACE.TRACK, `${id}: tidak menggambar di pit/gravel`);
      const cx = (positions.getX(2 * i) + positions.getX(2 * i + 1)) / 2;
      const cz = (positions.getZ(2 * i) + positions.getZ(2 * i + 1)) / 2;
      assert.ok(Math.hypot(cx - (track.px[i] - track.tz[i] * d),
        cz - (track.pz[i] + track.tx[i] * d)) < .002);
      assert.ok(Math.abs(positions.getY(2 * i) - .014) < 1e-6);
      assert.equal(uv.getX(2 * i), 0);
      assert.equal(uv.getX(2 * i + 1), 1);
    }
    assert.equal(overlay.red.geometry.drawRange.count, 0, 'tidak ada zona rem saat berhenti');
    overlay.update(0, track.corners[0].start * track.ds - 240, 67, 'day', true);
    assert.ok(overlay.red.geometry.drawRange.count > 0, 'zona rem di depan sebelum apex');
    assert.ok(overlay.red.geometry.drawRange.count <= overlay.maxSegments * 6);
    const brakeUv = overlay.red.geometry.getAttribute('uv');
    assert.equal(brakeUv.count, overlay.maxSegments * 6);
    assert.equal(brakeUv.getX(0), 0);
    assert.equal(brakeUv.getX(1), 1);
    assert.ok(brakeUv.getY(2) > brakeUv.getY(0), 'tekstur mengikuti arah segmen rem');
    assert.ok(Math.abs(overlay.brakePositions[1] - .018) < 1e-6);
    const oldCount = overlay.red.geometry.drawRange.count;
    const oldUvVersion = brakeUv.version;
    overlay.root.visible = false;
    overlay.update(1, 0, 0, 'day', true);
    assert.equal(overlay.red.geometry.drawRange.count, oldCount, 'OFF: tanpa hitungan/unggah baru');
    assert.equal(brakeUv.version, oldUvVersion, 'OFF: tanpa upload tekstur rem');
    overlay.root.visible = true;
    overlay.update(0, 0, 0, 'day', true);
    assert.equal(overlay.red.geometry.drawRange.count, 0, 'STOP: rem tidak ditampilkan');
    let released = 0;
    overlay.wear.addEventListener('dispose', () => { released++; });
    overlay.dispose();
    assert.equal(released, 1, 'tekstur cat milik kedua marka dibuang sekali');
    assert.equal(scene.children.length, 0, 'mesh lama dilepas, tidak bocor lintasan');
  });

  test(`titik rem ${id} menyesuaikan kecepatan, jarak tikungan, dan aspal basah`, () => {
    const track = createTrack(id);
    const brakeAt = makeBrakePlanner(track);
    const apex = track.corners[0].apex;
    const ahead = (meters) => (apex - Math.round(meters / track.ds) + track.N) % track.N;
    const v = 65;
    const onset = (condition) => {
      for (let distance = 450; distance >= 0; distance -= 2) {
        if (brakeAt(ahead(distance), v, condition)) return distance;
      }
      return 0;
    };
    assert.ok(onset('day') >= 125, 'kecepatan 65 m/s memerlukan ruang pengereman sesuai radius apex');
    assert.ok(onset('wet') > onset('day') + 35,
      `aspal basah memulai zona lebih awal: day ${onset('day')}, wet ${onset('wet')}`);
    assert.ok(!brakeAt(ahead(180), 5, 'day'), 'kecepatan rendah tanpa alarm rem');
    assert.ok(!brakeAt(ahead(180), Number.NaN, 'wet'), 'nilai speed rusak tidak mengisi buffer');
    assert.ok([0, track.N - 1].every((i) => typeof brakeAt(i, 50, 'day') === 'boolean'),
      'loop start/finish tidak terputus');
  });
}
