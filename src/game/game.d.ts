import type { ReplayPlayer, ReplayRecorder } from './replay.js';

export type Phase = 'menu' | 'running' | 'paused' | 'replay' | 'photo';
export type LapEvent = { type: 'start' | 'lap'; time?: number; best?: boolean; record?: boolean };
export class Game {
  constructor(
    canvas: HTMLCanvasElement,
    cb: {
      onPhase: (p: Phase) => void;
      onLap: (e: LapEvent) => void;
      onMute: (m: boolean) => void;
      onHud: (g: Game) => void;
      onReplayAvailability?: (available: boolean) => void;
    },
  );
  phase: Phase;
  audio: { muted: boolean };
  timer: {
    lap: number;
    lapTime: number;
    last: number | null;
    best: number | null;
    record: number | null;
    clock: number;
    delta: number | null;
    laps: number[];
    wrongWay: boolean;
  };
  physics: { v: number; rpm: number; gear: number; throttle: number; brakeF: number; brakeR: number; lean: number; x: number; z: number; loc: { s: number } };
  track: { N: number; px: Float64Array; pz: Float64Array; tx: Float64Array; tz: Float64Array; length: number; corners: unknown[] };
  replay: ReplayRecorder;
  replayPlayer: ReplayPlayer;
  replayAvailable: boolean;
  readonly canReplay: boolean;
  readonly tvCameraLabel: string;
  start(): void;
  pause(): void;
  resume(): void;
  restart(): void;
  toMenu(): void;
  startReplay(): boolean;
  stopReplay(): void;
  toggleReplay(): void;
  restartReplay(): void;
  seekReplay(time: number): void;
  startPhotoMode(): boolean;
  stopPhotoMode(): void;
  orbitPhoto(dx: number, dy: number): void;
  zoomPhoto(delta: number): void;
  resetPhotoCamera(): void;
  capturePhoto(): string | null;
  downloadPhoto(): boolean;
  setAuto(auto: boolean): void;
  setTouchControl(control: 'throttle' | 'brake' | 'left' | 'right', active: boolean): void;
  setCameraSwipe(angle: number): void;
  setMuted(m: boolean): void;
  dispose(): void;
}
