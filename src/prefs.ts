import { RIDERS } from "./game/riders.js";
import { TRACK_IDS } from "./game/trackPreview.js";
import { DEFAULT_RACE, LAP_CHOICES, RIVAL_COUNT, type RaceOptions } from "./game/race.js";

const KEY = "balap-gp-prefs-v1";
export type Prefs = { riderId: string; trackId: string; auto: boolean; muted: boolean; race: RaceOptions };

const int = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

/** Pilihan tersimpan divalidasi: id yang sudah tidak ada kembali ke default. */
export function loadPrefs(): Prefs {
  let saved: Partial<Prefs> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // penyimpanan diblokir atau rusak: pakai default
  }
  return {
    riderId: RIDERS.some((r) => r.id === saved.riderId) ? saved.riderId! : RIDERS[0].id,
    trackId: TRACK_IDS.includes(saved.trackId ?? "") ? saved.trackId! : TRACK_IDS[0],
    auto: saved.auto !== false,
    muted: saved.muted === true,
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
