type BrowserFullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
  documentElement: HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
};

export function activeFullscreenElement(doc: Pick<Document, 'fullscreenElement'> & { webkitFullscreenElement?: Element | null }): Element | null;
export function canUseFullscreen(doc: BrowserFullscreenDocument): boolean;
export function requestGameFullscreen(doc: BrowserFullscreenDocument): Promise<boolean>;
export function exitGameFullscreen(doc: BrowserFullscreenDocument): Promise<boolean>;

export function installedDisplayMode(browser: {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: Navigator & { standalone?: boolean };
}): boolean;
export function isIOSDevice(browser: {
  navigator?: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>;
}): boolean;
export function appProvidesFullscreen(browser: {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: Navigator & { standalone?: boolean };
}): boolean;

export function needsMobileFullscreen(options: {
  mobile: boolean;
  landscape: boolean;
  immersive: boolean;
  available?: boolean;
  phase: 'menu' | 'running' | 'paused' | 'replay';
  photo?: boolean;
  results?: boolean;
  bypass?: boolean;
}): boolean;
