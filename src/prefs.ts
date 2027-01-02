import { normalizeClass, type RacingClass } from "./game/classes.js";
import { findRider } from "./game/riders.js";
import { TRACK_IDS } from "./game/trackPreview.js";
import { DEFAULT_RACE, LAP_CHOICES, RIVAL_COUNT, type RaceOptions } from "./game/race.js";

const KEY = "balap-gp-prefs-v1";
export type GraphicsPreset = "low" | "medium" | "high";
export type ControlMode = "current" | "slider" | "analog";
export type Prefs = {
  classId: RacingClass;
  riderIds: Record<RacingClass, string>;
  trackId: string;
  auto: boolean;
  muted: boolean;
  trajectoryAssist: boolean;
  graphicsQuality: GraphicsPreset;
  controlMode: ControlMode;
  race: RaceOptions;
};

const int = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

/** Validasi pilihan lama: ID rider kloning yang sudah dihapus kembali ke Marc, ID kelas lain tetap terpisah. */
export function loadPrefs(mobile = false): Prefs {
  let saved: Partial<Prefs> & { riderId?: string } = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // penyimpanan diblokir atau rusak: pakai default
  }
  return {
    classId: normalizeClass(saved.classId),
    riderIds: {
      motogp: findRider(saved.riderIds?.motogp ?? saved.riderId, "motogp").id,
      moto2: findRider(saved.riderIds?.moto2, "moto2").id,
      moto3: findRider(saved.riderIds?.moto3, "moto3").id,
    },
    trackId: TRACK_IDS.includes(saved.trackId ?? "") ? saved.trackId! : TRACK_IDS[0],
    auto: saved.auto !== false,
    muted: saved.muted === true,
    // Preferensi lama yang belum menyimpan pilihan mengikuti perangkat; pilihan
    // eksplisit false/true selalu menang, termasuk sesudah membuka di desktop.
    trajectoryAssist: typeof saved.trajectoryAssist === "boolean" ? saved.trajectoryAssist : mobile,
    graphicsQuality: saved.graphicsQuality === "low" || saved.graphicsQuality === "medium"
      ? saved.graphicsQuality : "high", // High = adaptif, dengan batas ketajaman minimum di ponsel
    controlMode: saved.controlMode === "slider" || saved.controlMode === "analog"
      ? saved.controlMode : "current",
    race: {
      difficulty: int(saved.race?.difficulty, 0, 100, DEFAULT_RACE.difficulty),
      laps: LAP_CHOICES.includes(saved.race?.laps ?? -1) ? saved.race!.laps : DEFAULT_RACE.laps,
      gridPos: int(saved.race?.gridPos, 1, RIVAL_COUNT + 1, DEFAULT_RACE.gridPos),
    },
  };
}

export function savePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // mode privat: game tetap jalan tanpa menyimpan
  }
}
