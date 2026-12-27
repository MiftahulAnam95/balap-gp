export type Phase = 'menu' | 'running' | 'paused';
export type LapEvent = { type: 'start' | 'lap'; time?: number; best?: boolean; record?: boolean };
export class Game {
  constructor(
    canvas: HTMLCanvasElement,
    cb: {
      onPhase: (p: Phase) => void;
      onLap: (e: LapEvent) => void;
      onMute: (m: boolean) => void;
      onHud: (g: Game) => void;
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
  start(): void;
  pause(): void;
  resume(): void;
  restart(): void;
  toMenu(): void;
  setAuto(auto: boolean): void;
  setTouchControl(control: 'throttle' | 'brake' | 'left' | 'right', active: boolean): void;
  setCameraSwipe(angle: number): void;
  setMuted(m: boolean): void;
  dispose(): void;
}
