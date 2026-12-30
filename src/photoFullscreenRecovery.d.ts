export function createPhotoFullscreenRecovery(options: {
  doc: Pick<Document, 'fullscreenElement' | 'hidden'>;
  requestFullscreen: () => Promise<boolean>;
  isLandscape: () => boolean;
}): {
  markDownload(): void;
  onChange(): void;
  cancel(): void;
};
