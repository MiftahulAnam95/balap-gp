export type TrackPreview = { id: string; name: string; length: number; corners: number; path: string; viewBox: string };
export const TRACK_IDS: string[];
export function trackPreview(id: string): TrackPreview;
