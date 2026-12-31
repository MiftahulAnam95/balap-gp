export type RaceCondition = 'day' | 'wet' | 'afternoon';
export type RaceConditionPreset = {
  label: string;
  sunDirection: readonly [number, number, number];
  sunColor: number;
  sunIntensity: number;
  skyLight: number;
  groundLight: number;
  fill: number;
  horizon: number;
  zenith: readonly [number, number, number];
  fog: number;
  environment: number;
};
export const RACE_CONDITIONS: Readonly<Record<RaceCondition, RaceConditionPreset>>;
export function normalizeCondition(value: unknown): RaceCondition;
export function raceModeLabel(value?: RaceCondition): string;
export function raceSessionLabel(value?: RaceCondition): string;
