/** Browser WebKit lama memakai properti/event fullscreen berawalan webkit. */
export function activeFullscreenElement(doc) {
  return doc.fullscreenElement || doc.webkitFullscreenElement || null;
}

export function canUseFullscreen(doc) {
  const root = doc.documentElement;
  return Boolean(root && (
    (doc.fullscreenEnabled !== false && typeof root.requestFullscreen === 'function')
    || (doc.webkitFullscreenEnabled !== false && typeof root.webkitRequestFullscreen === 'function')
  ));
}

/** Panggil API langsung dari handler klik (sebelum await kehilangan user activation). */
export function requestGameFullscreen(doc) {
  if (activeFullscreenElement(doc)) return Promise.resolve(true);
  if (!canUseFullscreen(doc)) return Promise.resolve(false);
  const root = doc.documentElement;
  const request = doc.fullscreenEnabled !== false && typeof root.requestFullscreen === 'function'
    ? root.requestFullscreen : root.webkitRequestFullscreen;
  try {
    // Hint agar browser menyembunyikan UI navigasi saat Fullscreen API aktif.
    // Ini bukan jaminan bilah sistem hilang: keputusan akhir milik browser/OS.
    const result = request === root.requestFullscreen
      ? request.call(root, { navigationUI: 'hide' }) : request.call(root);
    // WebKit lama mengembalikan void; browser lain bisa menyelesaikan Promise
    // sebelum fullscreenchange. Keduanya perlu menunggu status aktual, bukan
    // menganggap resolve() sudah berarti tampil penuh.
    return Promise.resolve(result).then(() => {
      if (activeFullscreenElement(doc)) return true;
      return new Promise((resolve) => {
        let timer;
        const finish = () => {
          if (!activeFullscreenElement(doc)) return;
          clearTimeout(timer);
          doc.removeEventListener('fullscreenchange', finish);
          doc.removeEventListener('webkitfullscreenchange', finish);
          resolve(true);
        };
        doc.addEventListener('fullscreenchange', finish);
        doc.addEventListener('webkitfullscreenchange', finish);
        timer = setTimeout(() => {
          doc.removeEventListener('fullscreenchange', finish);
          doc.removeEventListener('webkitfullscreenchange', finish);
          resolve(Boolean(activeFullscreenElement(doc)));
        }, 1000);
      });
    }, () => false);
  } catch {
    return Promise.resolve(false);
  }
}

export function exitGameFullscreen(doc) {
  if (!activeFullscreenElement(doc)) return Promise.resolve(true);
  // Sebagian browser mengekspos dua metode sekaligus: jika yang aktif adalah
  // WebKit, metode exit standar justru menolak karena fullscreenElement kosong.
  const exit = !doc.fullscreenElement && doc.webkitFullscreenElement
    ? doc.webkitExitFullscreen ?? doc.exitFullscreen
    : doc.exitFullscreen ?? doc.webkitExitFullscreen;
  if (typeof exit !== 'function') return Promise.resolve(false);
  try {
    return Promise.resolve(exit.call(doc)).then(() => !activeFullscreenElement(doc), () => false);
  } catch {
    return Promise.resolve(false);
  }
}

/** Aplikasi terpasang dari Chrome/iOS tidak punya fullscreenElement meski tanpa UI browser. */
export function installedDisplayMode(browser) {
  return Boolean(browser.matchMedia?.('(display-mode: fullscreen)').matches
    || browser.matchMedia?.('(display-mode: standalone)').matches
    || browser.navigator?.standalone);
}

/** iPadOS dapat melaporkan dirinya sebagai Mac; gunakan juga jumlah titik sentuh. */
export function isIOSDevice(browser) {
  const agent = browser.navigator?.userAgent ?? '';
  return /iPhone|iPad|iPod/i.test(agent)
    || (/Macintosh/i.test(agent) && (browser.navigator?.maxTouchPoints ?? 0) > 1);
}

/**
 * Android 'standalone' hanya menyembunyikan toolbar browser: bilah baterai,
 * sinyal, dan navigasi OS masih dapat terlihat. Jangan menganggapnya setara
 * Fullscreen API; iOS standalone tetap fallback terbaik tanpa API elemen.
 */
export function appProvidesFullscreen(browser) {
  return Boolean(browser.matchMedia?.('(display-mode: fullscreen)').matches
    || (isIOSDevice(browser) && installedDisplayMode(browser)));
}

/** Jangan wajibkan API fullscreen pada browser yang sama sekali tidak menyediakannya. */
export function needsMobileFullscreen({ mobile, landscape, immersive, available = true, phase, photo = false, results = false, bypass = false }) {
  return Boolean(mobile && landscape && available && !immersive && !photo && !bypass
    && phase !== 'menu' && !(phase === 'running' && results));
}
