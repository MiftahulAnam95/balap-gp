export type ReplayModeId = 'tv' | 'heli' | 'gyro' | 'chase' | 'first' | 'dolly';

export const REPLAY_MODES: { id: ReplayModeId; label: string }[];

export interface ReplayLapEntry {
  id: string;
  kind?: 'lap' | 'race';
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
  /** Jarak tempuh maju (m) dalam rekaman Quick Race; 0 di Time Attack. */
  prog: number;
}

export interface RaceReplayRider {
  info: { id: string; name: string; number: number; main: string; accent: string };
  isPlayer: boolean;
  data: Float32Array;
  count: number;
  duration: number;
  progress: Float32Array;
  finishTime: number | null;
  position: number;
  bestLap: number | null;
  lapsDone: number;
}

export interface RaceReplayEvent {
  type: 'pass' | 'finish' | 'lap';
  t: number;
  by?: number;
  on?: number;
  rider?: number;
  position?: number;
  lap?: number;
}

export interface RaceReplayClip extends ReplayLapEntry {
  kind: 'race';
  riders: RaceReplayRider[];
  events: RaceReplayEvent[];
  laps: number;
  difficulty: number;
  focusIndex: number;
}

export interface RaceReplayOrderRow {
  index: number;
  info: RaceReplayRider['info'];
  isPlayer: boolean;
  position: number;
  finished: boolean;
  lap: number;
  sample: ReplaySample;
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
  samples: ReplaySample[];
  focusIndex: number;
  raceClip: RaceReplayClip | null;
  readonly hasReplay: boolean;
  readonly hasRaceReplay: boolean;
  readonly isRaceReplay: boolean;
  readonly raceOrder: RaceReplayOrderRow[];
  startRacePlayback(): boolean;
  setRaceFocus(index: number): void;
  readonly activeModeLabel: string;
}
