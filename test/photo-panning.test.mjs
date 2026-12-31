import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import { PostFX } from '../src/game/postfx.js';

test('panning memblur latar pada pratinjau dan PNG yang disimpan tanpa merusak resolusi', async () => {
  const buffer = { width: 800, height: 450, ratio: 1 };
  const shots = [];
  let post;
  const renderer = {
    getContext: () => ({ isContextLost: () => false }),
    getSize: (out) => out.set(800, 450),
    getPixelRatio: () => 1,
    setDrawingBufferSize: (width, height, ratio) => Object.assign(buffer, { width, height, ratio }),
    setRenderTarget() {},
    render() {},
    domElement: {
      toBlob(callback) {
        // Konversi asinkron: resolusi dan post-process harus bertahan sampai
        // piksel benar-benar disalin, tidak dipulihkan di finally lebih awal.
        setTimeout(() => {
          shots.push({ ...buffer, pan: post.material.uniforms.panSpan.value });
          callback(new Blob(['foto'], { type: 'image/png' }));
        }, 0);
      },
    },
  };
  post = new PostFX(renderer);
  post.setSize(800, 450);
  const camera = new PerspectiveCamera(60, 16 / 9, 0.12, 4200);
  camera.position.set(0, 2, 5);
  camera.focus = 5;
  const scene = new Scene();
  try {
    post.render(scene, camera, 0, 0, 0, 0.8);
    assert.ok(post.material.uniforms.panSpan.value > 0.025);
    assert.equal(post.material.uniforms.lens.value.x, 0, 'panning menggantikan bokeh radial');
    post.render(scene, camera, 0, 0, camera.focus, 0);
    assert.equal(post.material.uniforms.panSpan.value, 0, 'mode normal tidak tertinggal panning');
    assert.ok(post.material.uniforms.lens.value.x > 0);

    const pending = post.capture(scene, camera, 0.8, 0);
    assert.equal(buffer.width, 1920, 'foto dibuat ulang pada resolusi asli, bukan pratinjau 800px');
    const blob = await pending;
    assert.equal(blob.type, 'image/png');
    assert.deepEqual(shots, [{ width: 1920, height: 1080, ratio: 1, pan: 0.8 * 0.035 }]);
    assert.deepEqual(buffer, { width: 800, height: 450, ratio: 1 });
    assert.equal(post.material.uniforms.panSpan.value, 0.8 * 0.035, 'pratinjau kembali dengan efek yang sama');
    assert.equal(post.valid, false);
  } finally {
    post.dispose();
  }
});
