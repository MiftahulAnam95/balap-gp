export type ReplayFrame = {
  t: number;
  [key: string]: number;
};

export type ReplayLap = {
  frames: ReplayFrame[];
  lapTime: number;
  duration: number;
};

export function sampleReplay(frames: ReplayFrame[] | null | undefined, time: number): ReplayFrame | null;

export class ReplayRecorder {
  constructor(length?: number);
  lastLap: ReplayLap | null;
  readonly canReplay: boolean;
  reset(s?: number | null): void;
  resetCurrentLap(s?: number | null): void;
  update(p: object, dt: number, event?: { type: 'start' | 'lap'; time?: number } | null): void;
}

export class ReplayPlayer {
  lap: ReplayLap | null;
  time: number;
  playing: boolean;
  speed: number;
  readonly duration: number;
  load(lap: ReplayLap | null): boolean;
  stop(): void;
  update(dt: number): ReplayFrame | null;
  seek(time: number): void;
  toggle(): void;
  restart(): void;
}
