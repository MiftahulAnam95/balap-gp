export type RacingClass = 'motogp' | 'moto2' | 'moto3';
export const RACING_CLASSES: RacingClass[];
export function normalizeClass(id: unknown): RacingClass;
export function classLabel(id: RacingClass): string;
export function machineLabel(id: RacingClass): string;
