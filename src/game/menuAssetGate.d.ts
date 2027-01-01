export type MenuAssetStatus = {
  key: string | null;
  state: 'loading' | 'ready' | 'error';
  error: string | null;
};

export type ReadyBike = {
  whenReady(): Promise<void>;
  motorAsset: unknown | null;
  assetRider: unknown | null;
  topSurface: unknown | null;
};

export function createMenuAssetGate(onChange: (status: MenuAssetStatus) => void): {
  readonly status: MenuAssetStatus;
  readyFor(key: string): boolean;
  watch(bike: ReadyBike, key: string, name: string): Promise<void>;
  invalidate(): void;
};
