/** Aplikasi terpasang dari Chrome/iOS tidak punya fullscreenElement meski tanpa UI browser. */
export function installedDisplayMode(browser) {
  return Boolean(browser.matchMedia?.('(display-mode: fullscreen)').matches
    || browser.matchMedia?.('(display-mode: standalone)').matches
    || browser.navigator?.standalone);
}

/** Gate hanya pada sesi aktif ponsel landscape; menu, hasil, dan mode foto tetap bebas. */
export function needsMobileFullscreen({ mobile, landscape, immersive, phase, photo = false, results = false, bypass = false }) {
  return Boolean(mobile && landscape && !immersive && !photo && !bypass
    && phase !== 'menu' && !(phase === 'running' && results));
}
