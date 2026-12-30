import type { Rider } from './riders.js';

export const RIVAL_COUNT: number;
export const LAP_CHOICES: number[];
export const DEFAULT_RACE: { difficulty: number; laps: number; gridPos: number };

export type RaceOptions = { difficulty: number; laps: number; gridPos: number };

export interface RaceRider {
  info: Rider;
  isPlayer: boolean;
  /** Posisi saat ini (1 = terdepan). */
  position: number;
  lapsDone: number;
  /** Waktu balapan saat lap berjalan dimulai (dtk). */
  lapStart: number;
  /** Jarak tempuh sejak garis start (m); negatif saat masih di grid. */
  prog: number;
  /** Selisih waktu ke pemimpin balapan (dtk); NaN = tertinggal satu lap atau lebih. */
  gap: number;
  /** Selisih waktu ke rider tepat di depannya (dtk). */
  interval: number;
  lastLap: number | null;
  bestLap: number | null;
  /** Posisi di grid start. */
  grid: number;
  lapTimes: number[];
  /** Kecepatan tertinggi selama balapan (m/s). */
  topSpeed: number;
  /** Jumlah salipan yang dilakukan / dialami. */
  passes: number;
  passed: number;
  finished: boolean;
  finishTime: number | null;
  physics: { x: number; z: number; v: number; draft: number };
}

export class Race {
  state: 'countdown' | 'racing';
  readonly racing: boolean;
  /** Jumlah lampu merah yang menyala (0..5) selama hitung mundur. */
  lights: number;
  /** Waktu balapan sejak lampu padam (dtk). */
  clock: number;
  laps: number;
  /** Tingkat kesulitan AI dalam persen (0..100). */
  difficulty: number;
  gridPos: number;
  /** true setelah klasemen akhir ditetapkan. */
  done: boolean;
  player: RaceRider;
  /** Pemain di indeks 0, AI di indeks 1..n. */
  riders: RaceRider[];
  /** Rider terurut menurut posisi. */
  order: RaceRider[];
  winner: RaceRider | null;
  lapOf(r: RaceRider): number;
}
