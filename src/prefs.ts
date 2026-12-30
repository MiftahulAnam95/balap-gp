import { RIDERS } from "./game/riders.js";
import { TRACK_IDS } from "./game/trackPreview.js";

const KEY = "balap-gp-prefs-v1";
export type Prefs = { riderId: string; trackId: string; auto: boolean; muted: boolean };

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
  };
}

export function savePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // mode privat: game tetap jalan tanpa menyimpan
  }
}
