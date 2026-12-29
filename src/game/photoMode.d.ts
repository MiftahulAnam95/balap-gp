export const DOLLY_NEAR: number;
export const DOLLY_FAR: number;
export const DOLLY_RATE: number;
export const MIN_ZOOM: number;
export const MAX_ZOOM: number;

export class PhotoMode {
  dolly: boolean;
  auto: boolean;
  zoom: number;
  distance: number;
  orbit(dx: number, dy: number): void;
  setZoom(value: number): void;
  setDistance(meters: number): void;
  reset(): void;
}