export type ReplayModeId = 'tv' | 'heli' | 'gyro' | 'chase' | 'first' | 'dolly';

export const REPLAY_MODES: { id: ReplayModeId; label: string }[];

export interface ReplayLapEntry {
  id: string;
  lapNumber: number;
  duration: number;
  count: number;
  data: Float32Array;
  isBest: boolean;
}

export interface ReplaySample {
  t: number;
  x: number;
  z: number;
  course: number;
  slip: number;
  v: number;
  speed: number;
  lean: number;
  steer: number;
  throttle: number;
  brake: number;
  brakeF: number;
  brakeR: number;
  suspF: number;
  suspR: number;
  wheelie: number;
  wheelF: number;
  wheelR: number;
  disc: number;
  discHeat: number;
  rpm: number;
  gear: number;
  surface: number;
  latAccel: number;
  wheelspin: number;
  s: number;
  accel: number;
  yawRate: number;
  legWave: number;
  legSide: number;
  slide: number;
  loc: { s: number };
}

export class ReplaySystem {
  laps: ReplayLapEntry[];
  bestLapEntry: ReplayLapEntry | null;
  activeLap: ReplayLapEntry | null;
  time: number;
  playing: boolean;
  speed: number;
  mode: ReplayModeId;
  hideHud: boolean;
  sample: ReplaySample;
  readonly hasReplay: boolean;
  readonly activeModeLabel: string;
}
