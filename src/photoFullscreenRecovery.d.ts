export function createPhotoFullscreenRecovery(options: {
  doc: Pick<Document, 'fullscreenElement' | 'hidden'> & { webkitFullscreenElement?: Element | null };
  requestFullscreen: () => Promise<boolean>;
  isLandscape: () => boolean;
}): {
  markDownload(): void;
  onChange(): void;
  cancel(): void;
};
