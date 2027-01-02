import type { ReplayModeId, ReplaySystem } from './replay.js';
import type { PhotoMode } from './photoMode.js';
import type { Race, RaceOptions } from './race.js';
import type { RacingClass } from './classes.js';
import type { RaceCondition } from './raceConditions.js';
import type { GraphicsPreset } from '../prefs.js';

export type Phase = 'menu' | 'running' | 'paused' | 'replay';
export type LapEvent = { type: 'start' | 'lap'; time?: number; best?: boolean; record?: boolean };
export type GameMode = 'timeattack' | 'race';
export type RaceEvent = { type: 'go' } | { type: 'finish'; position: number };

export class Game {
  constructor(
    canvas: HTMLCanvasElement,
    cb: {
      onPhase: (p: Phase) => void;
      onLap: (e: LapEvent) => void;
      onMute: (m: boolean) => void;
      onHud: (g: Game) => void;
      onReplayChange?: () => void;
      onReplayLocked?: (mode: GameMode) => void;
      onRace?: (e: RaceEvent) => void;
    },
    initial?: { trackId?: string; riderId?: string; classId?: RacingClass; graphicsQuality?: GraphicsPreset; trajectoryAssist?: boolean },
  );
  phase: Phase;
  returnPhase: Phase;
  mode: GameMode;
  condition: RaceCondition;
  graphicsPreset: GraphicsPreset;
  trajectoryEnabled: boolean;
  /** Quick Race yang sedang berjalan; null di Time Attack dan menu. */
  race: Race | null;
  input: {
    setTouch(action: 'left' | 'right' | 'throttle' | 'brake' | 'rearBrake' | 'wheelie', pressed: boolean): void;
    setTouchAnalog(action: 'throttle' | 'brake', value: number): void;
    setTouchStick(steer: number, wheelie: number): void;
    setTouchLook(angle: number | null): void;
    tap(action: string): void;
    clear(): void;
  };
  trackId: string;
  classId: RacingClass;
  riderId: string;
  /** Motor/rider yang sedang dipilih; kesiapan lengkapnya dipantau dari menu. */
  bike: {
    whenReady(): Promise<void>;
    motorAsset: unknown | null;
    assetRider: unknown | null;
    topSurface: unknown | null;
  };
  readonly hasReplay: boolean;
  replay: ReplaySystem;
  photo: PhotoMode | null;
  audio: { muted: boolean };
  timer: {
    condition: RaceCondition;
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
  /** Pose yang diinterpolasi setiap frame; minimap mengikuti model 3D, bukan tick fisika. */
  view: { x: number; z: number };
  rivals: { view: { x: number; z: number } }[];
  physics: {
    v: number;
    topSpeedKmh: number;
    rpm: number;
    gear: number;
    throttle: number;
    brakeF: number;
    brakeR: number;
    lean: number;
    x: number;
    z: number;
    /** 0..1 slipstream dari motor di depan (hanya di Quick Race). */
    draft: number;
    loc: { s: number };
  };
  track: {
    id: string;
    name: string;
    N: number;
    px: Float64Array;
    pz: Float64Array;
    tx: Float64Array;
    tz: Float64Array;
    length: number;
    corners: unknown[];
    pitlane: null | {
      side: number;
      start: number;
      end: number;
      length: number;
      buildings: number;
    };
    pit: null | {
      active: Uint8Array;
      in: Float32Array;
      out: Float32Array;
      wall: Uint8Array;
      garages: Uint8Array;
      wallIn: Float32Array;
      wallOut: Float32Array;
      sEntry0: number;
      sSplit: number;
      sWall0: number;
      sGar0: number;
      sGar1: number;
      sWall1: number;
      sMerge: number;
      sExit1: number;
    };
    mainGrandstand: null | {
      side: number;
      start: number;
      end: number;
      length: number;
      count: number;
    };
  };
  primeAudio(): void;
  start(condition?: RaceCondition): void;
  prepareTimeAttack(onProgress?: (loaded: number, total: number) => void): Promise<void>;
  startTimeAttack(condition?: RaceCondition): Promise<boolean>;
  prepareRace(onProgress?: (loaded: number, total: number) => void): Promise<void>;
  startRace(options?: Partial<RaceOptions>, condition?: RaceCondition): Promise<boolean>;
  cancelRacePreparation(): void;
  setCondition(condition: RaceCondition): void;
  setGraphicsQuality(quality: GraphicsPreset): void;
  setTrajectoryAssist(enabled: boolean): void;
  pause(): void;
  resume(): void;
  restart(): void;
  toMenu(): void;
  setTrack(id: string): void;
  setClass(classId: RacingClass, riderId: string): void;
  setRider(id: string): void;
  setAuto(auto: boolean): void;
  setMuted(m: boolean): void;
  enterReplay(lapId?: string): boolean;
  exitReplay(resumeRace?: boolean): void;
  setReplayPlaying(playing: boolean): void;
  setReplaySpeed(speed: number): void;
  setReplayCamera(mode: ReplayModeId): void;
  setReplayFocus(index: number): void;
  cycleReplayCamera(): void;
  selectReplayLap(id: string): void;
  seekReplay(time: number): void;
  toggleReplayHud(): void;
  enterPhotoMode(): void;
  exitPhotoMode(): void;
  setPhotoPanning(enabled: boolean): void;
  capturePhoto(): Promise<Blob>;
  dispose(): void;
}
