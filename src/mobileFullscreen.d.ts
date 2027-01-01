export function installedDisplayMode(browser: {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: Navigator & { standalone?: boolean };
}): boolean;

export function needsMobileFullscreen(options: {
  mobile: boolean;
  landscape: boolean;
  immersive: boolean;
  phase: 'menu' | 'running' | 'paused' | 'replay';
  photo?: boolean;
  results?: boolean;
  bypass?: boolean;
}): boolean;
