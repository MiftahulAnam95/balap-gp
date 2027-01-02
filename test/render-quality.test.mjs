import test from 'node:test';
import assert from 'node:assert/strict';
import { renderQuality, nextFrameQuality, graphicsQuality } from '../src/game/renderQuality.js';
import { FramePacer } from '../src/game/framePacer.js';
import { PostFX } from '../src/game/postfx.js';
import { textureLimit, capTexture } from '../src/game/textureBudget.js';

test('High di ponsel DPR tinggi tidak turun di bawah 1,5x CSS saat frame lambat', () => {
  const { pixelRatio, minScale } = renderQuality(844, 390, 3, true, false);
  assert.equal(pixelRatio, 2, 'pada perangkat cepat target penuh 2x CSS');
  assert.equal(minScale, 0.75, 'upscale maksimal 2x → 1,5x, bukan menjadi 1x yang buram');
  assert.equal(Math.round(844 * pixelRatio * minScale), 1266);
  assert.equal(Math.round(390 * pixelRatio * minScale), 585);
  const medium = renderQuality(844, 390, 3, true, false, 'medium');
  assert.equal(medium.pixelRatio * medium.minScale, 1, 'Medium masih boleh turun sampai 1x');
  const low = renderQuality(844, 390, 3, true, false, 'low');
  assert.equal(low.pixelRatio * low.minScale, 0.8, 'Low tetap menyediakan jalur ringan');
});

test('target penuh mobile dibatasi luas piksel layar termasuk tablet landscape', () => {
  const tablet = renderQuality(1366, 1024, 3, true, false);
  assert.ok(tablet.pixelRatio > 1 && tablet.pixelRatio < 1.2);
  assert.ok(1366 * 1024 * tablet.pixelRatio ** 2 <= 1_600_001);
  assert.ok(tablet.pixelRatio * tablet.minScale >= 1, 'batas minimum satu piksel per CSS pixel');
  const lowDpr = renderQuality(844, 390, 1.25, true, false);
  assert.equal(lowDpr.pixelRatio, 1.25);
  assert.equal(lowDpr.minScale, 1, 'tidak memaksa render melebihi DPR perangkat');
  assert.deepEqual(renderQuality(844, 390, 1, true, false), { pixelRatio: 1, minScale: 1 });
  const widePhone = renderQuality(1280, 540, 3, true, false);
  assert.ok(widePhone.pixelRatio * widePhone.minScale >= 1.5, 'ponsel lebar tetap tajam dalam budget 1,6 MP');
  assert.ok(1280 * 540 * widePhone.pixelRatio ** 2 <= 1_600_001);
});

test('desktop dan tablet tetap memakai budget lama, replay mobile juga mempertahankan High yang tajam', () => {
  assert.deepEqual(renderQuality(844, 390, 3, false, false), { pixelRatio: 1.5, minScale: 0.55 });
  const replay = renderQuality(844, 390, 3, true, true);
  assert.ok(replay.pixelRatio > 1.9 && replay.pixelRatio < 2);
  assert.ok(Math.abs(replay.pixelRatio * replay.minScale - 1.5) < 1e-9);
  const tabletReplay = renderQuality(1366, 1024, 3, true, true);
  assert.equal(tabletReplay.minScale, 1);
  assert.ok(tabletReplay.pixelRatio * tabletReplay.minScale <= 1.2);
  assert.deepEqual(renderQuality(1920, 1080, 1, false, false), { pixelRatio: 1, minScale: 0.55 });
});

test('penurunan kualitas mendahulukan piksel, baru MSAA/bayangan; naik dalam urutan terbalik', () => {
  let scale = 0.82, tier = 0;
  for (let i = 0; i < 5; i++) ({ scale, tier } = nextFrameQuality('down', scale, 0.5, tier, true));
  assert.deepEqual({ scale, tier }, { scale: 0.5, tier: 2 });
  ({ scale, tier } = nextFrameQuality('down', scale, 0.5, tier, true));
  assert.deepEqual({ scale, tier }, { scale: 0.5, tier: 2 });
  ({ scale, tier } = nextFrameQuality('up', scale, 0.5, tier, true));
  assert.deepEqual({ scale, tier }, { scale: 0.5, tier: 1 });
  ({ scale, tier } = nextFrameQuality('up', scale, 0.5, tier, true));
  ({ scale, tier } = nextFrameQuality('up', scale, 0.5, tier, true));
  assert.equal(tier, 0);
  assert.equal(scale, 0.59);
  assert.deepEqual(nextFrameQuality('down', 0.55, 0.55, 0, false), { scale: 0.55, tier: 0 });
  const high = renderQuality(844, 390, 3, true, false);
  let phone = { scale: 1, tier: 0 };
  for (let i = 0; i < 10; i++) phone = nextFrameQuality('down', phone.scale, high.minScale, phone.tier, true);
  assert.equal(phone.scale * high.pixelRatio, 1.5, 'berulang kali turun tidak pernah mengaburkan High');
  assert.equal(phone.tier, 2, 'efek lain boleh turun setelah batas piksel');
});

test('hanya mobile yang kewalahan mengurangi efek; foto selalu memulihkan detail dan genangan', () => {
  const mobile = graphicsQuality(true, 0, null, 'wet');
  assert.deepEqual(mobile, { samples: 2, shadowSize: 1024, castShadow: true,
    reflectionInterval: 4, reflectionVisible: true });
  assert.deepEqual(graphicsQuality(true, 1, null, 'wet'), { samples: 0, shadowSize: 512,
    castShadow: true, reflectionInterval: 6, reflectionVisible: true });
  assert.deepEqual(graphicsQuality(true, 2, null, 'wet'), { samples: 0, shadowSize: 512,
    castShadow: false, reflectionInterval: 6, reflectionVisible: false });
  assert.deepEqual(graphicsQuality(true, 2, {}, 'wet'), graphicsQuality(false, 0, null, 'wet'));
  assert.deepEqual(graphicsQuality(false, 2, null, 'day'), { samples: 4, shadowSize: 2048,
    castShadow: true, reflectionInterval: 3, reflectionVisible: false });
});

test('ganti MSAA membuat target dan depth texture baru, bukan framebuffer rusak', () => {
  let resets = 0;
  const post = new PostFX({ resetState() { resets++; } });
  try {
    post.setSize(844, 390, 0.82);
    const original = post.rt;
    post.setSamples(2);
    assert.notEqual(post.rt, original);
    assert.notEqual(post.rt.depthTexture, original.depthTexture);
    assert.equal(post.rt.samples, 2);
    assert.equal(post.rt.width, Math.round(844 * 0.82));
    assert.equal(post.material.uniforms.tColor.value, post.rt.texture);
    assert.equal(post.material.uniforms.tDepth.value, post.rt.depthTexture);
    const mobile = post.rt;
    post.setSamples(2);
    assert.equal(post.rt, mobile, 'tidak alokasi ulang bila tingkat sama');
    post.setSamples(0);
    assert.notEqual(post.rt, mobile);
    post.setSamples(4);
    assert.equal(post.rt.samples, 4);
    assert.equal(post.material.uniforms.tDepth.value, post.rt.depthTexture);
    assert.equal(resets, 3, 'state GPU direset sekali per perubahan, bukan tiap frame');
  } finally { post.dispose(); }
});

function feed(pacer, fps, seconds) {
  const directions = [];
  for (let i = 0; i < fps * seconds; i++) {
    const direction = pacer.sample(1 / fps);
    if (direction) directions.push(direction);
  }
  return directions;
}

test('atlas mobile dikecilkan sebelum upload sementara desktop tetap 2K', () => {
  assert.equal(textureLimit(844, 390, true), 1024);
  assert.equal(textureLimit(390, 844, true), 1024);
  assert.equal(textureLimit(1366, 1024, true), 2048);
  assert.equal(textureLimit(844, 390, false), 2048);
  const calls = [];
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: (tag) => {
    assert.equal(tag, 'canvas');
    return { width: 0, height: 0, getContext: () => ({ drawImage: (...args) => calls.push(args) }) };
  } };
  try {
    const original = { width: 4096, height: 2048 };
    const texture = { image: original, needsUpdate: false };
    assert.equal(capTexture(texture, 1024), true);
    assert.deepEqual([texture.image.width, texture.image.height], [1024, 512]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], original);
    assert.equal(texture.needsUpdate, true);
    assert.equal(capTexture(texture, 1024), false, 'tekstur yang sudah 1K tidak dialokasikan ulang');
    assert.equal(calls.length, 1);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('frame pacing mengabaikan satu lonjakan, cepat turun pada lag persisten, pelan pulih', () => {
  const pacer = new FramePacer();
  assert.deepEqual(feed(pacer, 60, 1), []);
  assert.equal(pacer.sample(1.5), null, 'satu tab switch/compile tidak langsung menurunkan kualitas');
  assert.ok(!feed(pacer, 60, 2).includes('down'));
  pacer.reset();
  assert.ok(feed(pacer, 45, 4).includes('down'), 'di bawah 50 FPS beberapa detik harus menurunkan beban');
  assert.deepEqual(feed(pacer, 60, 3), [], 'jangan segera alokasikan ulang resource setelah penurunan');
  assert.ok(feed(pacer, 60, 7).includes('up'), 'pulihkan kualitas jika perangkat stabil');
  pacer.reset();
  assert.ok(feed(pacer, 30, 2).includes('down'), 'lag berat perlu respons lebih cepat');
  assert.deepEqual(feed(pacer, 54, 4), [], 'di zona netral tidak bolak-balik');
});
