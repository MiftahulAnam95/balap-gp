import type { RacingClass } from './classes.js';
export type Rider = {
  id: string;
  name: string;
  number: number;
  bike?: 'ducati' | 'yamaha' | 'honda' | 'aprilia' | 'ktm';
  helmet?: 'shoei' | 'hjc' | 'kabuto' | 'agv' | 'alpinestars';
  boots?: 'alpinestars' | 'dainese';
  main: string;
  accent: string;
  paint: boolean;
  classId: RacingClass;
};
/** Lima rider MotoGP (tetap tersedia untuk balapan MotoGP). */
export const RIDERS: Rider[];
export const MOTO2_RIDERS: Rider[];
export const MOTO3_RIDERS: Rider[];
export function ridersForClass(classId: RacingClass): Rider[];
export function findRider(id?: string, classId?: RacingClass): Rider;
