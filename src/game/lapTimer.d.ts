import type { RacingClass } from './classes.js';
import type { RaceCondition } from './raceConditions.js';
export function formatTime(t: number | null | undefined): string;
export function loadRecord(id: string, classId?: RacingClass, condition?: RaceCondition): number | null;
