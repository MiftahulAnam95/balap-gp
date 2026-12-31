export const DOLLY_NEAR: number;
export const DOLLY_FAR: number;
export const DOLLY_RATE: number;
export const MIN_ZOOM: number;
export const MAX_ZOOM: number;

export class PhotoMode {
  panning: boolean;
  panningStrength: number;
  zoom: number;
  distance: number;
  orbit(dx: number, dy: number): void;
  setZoom(value: number): void;
  setPanning(enabled: boolean): void;
  setPanningStrength(strength: number): void;
  reset(): void;
}
