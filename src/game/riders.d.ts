export type Rider = { id: string; name: string; number: number; main: string; accent: string; paint: boolean };
export const RIDERS: Rider[];
export function findRider(id: string): Rider;
