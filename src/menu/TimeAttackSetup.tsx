import { useMemo, type ReactNode } from "react";
import { formatTime, loadRecord } from "../game/lapTimer.js";
import { RIDERS } from "../game/riders.js";
import { TRACK_IDS, trackPreview } from "../game/trackPreview.js";

export type SetupProps = {
  riderId: string;
  onRider: (id: string) => void;
  trackId: string;
  onTrack: (id: string) => void;
  trackLoading: boolean;
  onStart: () => void;
};

const choice = (selected: boolean) =>
  "rounded-xl text-left outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper " +
  (selected ? "bg-paper text-ink" : "bg-paper/10 text-paper hover:bg-paper/18");

/**
 * Pilih rider & sirkuit. Dipakai Time Attack dan Quick Race; `extra` menambah opsi khusus mode
 * (mis. kesulitan AI) di bawah pilihan sirkuit.
 */
export function TimeAttackSetup({
  riderId,
  onRider,
  trackId,
  onTrack,
  trackLoading,
  onStart,
  extra,
  startLabel = "Mulai balapan",
}: SetupProps & { extra?: ReactNode; startLabel?: string }) {
  const tracks = useMemo(() => TRACK_IDS.map((id) => ({ ...trackPreview(id), record: loadRecord(id) })), []);
  const track = tracks.find((t) => t.id === trackId) ?? tracks[0];

  return (
    <>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-4">
        <section aria-labelledby="pick-rider">
          <h3 id="pick-rider" className="mb-3 text-lg font-bold short:mb-1.5 short:text-sm">Pilih rider</h3>
          <div className="grid grid-cols-3 gap-2 short:gap-1.5">
            {RIDERS.map((r) => (
              <button key={r.id} type="button" aria-pressed={r.id === riderId} onClick={() => onRider(r.id)} className={`flex items-center gap-2.5 p-2.5 short:flex-col short:items-start short:gap-1.5 short:p-2 ${choice(r.id === riderId)}`}>
                <span
                  className="wide tnum grid size-10 shrink-0 place-items-center rounded-lg border border-paper/25 text-lg font-extrabold short:size-8 short:text-sm"
                  style={{ background: r.main, color: r.id === "marquez" ? "#f4f2ec" : r.accent }}
                >
                  {r.number}
                </span>
                <span className="min-w-0 text-sm font-bold leading-tight short:text-xs">{r.name}</span>
              </button>
            ))}
          </div>
          <p className="mt-2.5 text-[13px] text-mute short:hidden">Semua rider memakai motor dengan performa yang sama.</p>
        </section>

        <section aria-labelledby="pick-track" className="mt-7 short:mt-3">
          <h3 id="pick-track" className="mb-3 text-lg font-bold short:mb-1.5 short:text-sm">Pilih sirkuit</h3>
          <div className="grid grid-cols-3 gap-2">
            {tracks.map((t) => (
              <button key={t.id} type="button" aria-pressed={t.id === trackId} onClick={() => onTrack(t.id)} className={`flex flex-col p-3 short:p-2 ${choice(t.id === trackId)}`}>
                <svg viewBox={t.viewBox} className="mb-3 h-20 w-full short:mb-1 short:h-8" aria-hidden="true">
                  <path d={t.path} fill="none" stroke="currentColor" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                </svg>
                <span className="text-[15px] font-bold leading-tight short:text-xs">{t.name}</span>
              </button>
            ))}
          </div>
          <dl className="tnum mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {[
              ["Panjang", `${(track.length / 1000).toFixed(2).replace(".", ",")} km`],
              ["Tikungan", String(track.corners)],
              ["Rekormu", track.record === null ? "Belum ada" : formatTime(track.record)],
            ].map(([label, value]) => (
              <div key={label} className="flex gap-1.5">
                <dt className="text-mute">{label}</dt>
                <dd className="font-bold">{value}</dd>
              </div>
            ))}
          </dl>
          {trackId === "sentul" && (
            <p className="mt-2 text-xs text-mute">
              Layout referensi:{" "}
              <a
                href="https://commons.wikimedia.org/wiki/File:Sental_International_Circuit.svg"
                target="_blank"
                rel="noreferrer"
                className="underline decoration-paper/30 underline-offset-2 hover:decoration-paper"
              >
                Will Pittenger
              </a>{" "}
              (CC BY-SA 3.0)
            </p>
          )}
        </section>
        {extra}
      </div>
      <button
        type="button"
        disabled={trackLoading}
        onClick={onStart}
        className="wide mt-3 w-full shrink-0 rounded-xl bg-hot px-5 py-4 text-left text-lg font-extrabold text-paper outline-none transition-colors hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper disabled:cursor-wait disabled:bg-paper/15 disabled:text-paper short:mt-2 short:py-2.5 short:text-base"
      >
        {trackLoading ? "Menyiapkan sirkuit…" : startLabel}
      </button>
    </>
  );
}
