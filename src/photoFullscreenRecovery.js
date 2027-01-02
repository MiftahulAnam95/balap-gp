import { activeFullscreenElement } from './mobileFullscreen.js';

/**
 * Android browsers may leave Fullscreen API mode when their download UI opens.
 * Retry only for the download that was started in fullscreen, never for an
 * intentional exit (the caller cancels before its fullscreen toggle).
 * A browser can still reject this retry without a fresh user gesture.
 */
export function createPhotoFullscreenRecovery({ doc, requestFullscreen, isLandscape }) {
  let pending = false;
  let timer = null;

  const cancel = () => {
    pending = false;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  return {
    markDownload() {
      cancel();
      if (!activeFullscreenElement(doc)) return;
      pending = true;
      // The browser might show a download sheet before firing fullscreenchange.
      timer = setTimeout(cancel, 10000);
    },
    onChange() {
      if (!pending || activeFullscreenElement(doc) || doc.hidden || !isLandscape()) return;
      cancel(); // only one attempt; don't fight the browser or the exit button
      void requestFullscreen();
    },
    cancel,
  };
}
