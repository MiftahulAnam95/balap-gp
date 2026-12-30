import { useMemo, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { formatTime, loadRecord } from "../game/lapTimer.js";
import { ridersForClass } from "../game/riders.js";
import { RACING_CLASSES, classLabel, type RacingClass } from "../game/classes.js";
import { TRACK_IDS, trackPreview } from "../game/trackPreview.js";

export type SetupProps = {
  classId: RacingClass;
  onClass: (id: RacingClass) => void;
  riderId: string;
  onRider: (id: string) => void;
  trackId: string;
  onTrack: (id: string) => void;
  trackLoading: boolean;
  onStart: () => void;
};

/** Kelas, rider, dan sirkuit yang sama untuk Time Attack maupun Quick Race. */
export function TimeAttackSetup({
  classId,
  onClass,
  riderId,
  onRider,
  trackId,
  onTrack,
  trackLoading,
  onStart,
  extra,
  startLabel = "Mulai Time Attack",
}: SetupProps & { extra?: ReactNode; startLabel?: string }) {
  const tracks = useMemo(() => TRACK_IDS.map((id) => ({ ...trackPreview(id), record: loadRecord(id, classId) })), [classId]);
  const track = tracks.find((t) => t.id === trackId) ?? tracks[0];
  const riders = ridersForClass(classId);

  return (
    <>
      <div className="menu-setup-scroll">
        <section aria-labelledby="pick-class" className="menu-setup-section">
          <div className="menu-setup-heading"><h3 id="pick-class">Kelas motor</h3><span>01</span></div>
          <div role="group" aria-label="Kelas motor" className="menu-setup-classes">
            {RACING_CLASSES.map((id) => (
              <button key={id} type="button" aria-pressed={classId === id} onClick={() => onClass(id)}>{classLabel(id)}</button>
            ))}
          </div>
          <p className="menu-setup-note">{classId === "moto3" ? "Honda · Veda Ega Pratama · sekitar 175 km/jam" : "MotoGP · enam rider · sekitar 350 km/jam"}</p>
        </section>

        <section aria-labelledby="pick-rider" className="menu-setup-section">
          <div className="menu-setup-heading"><h3 id="pick-rider">Pilih rider</h3><span>02</span></div>
          <div className={`menu-rider-grid ${riders.length === 1 ? "single" : ""}`}>
            {riders.map((r) => (
              <button key={r.id} type="button" aria-pressed={r.id === riderId} onClick={() => onRider(r.id)} className="setup-choice menu-rider-choice">
                <span className="menu-rider-number wide tnum" style={{ background: r.main, color: r.paint ? r.accent : "#f4f2ec" }}>{r.number}</span>
                <span className="menu-rider-name">{r.name}</span>
              </button>
            ))}
          </div>
        </section>

        <section aria-labelledby="pick-track" className="menu-setup-section">
          <div className="menu-setup-heading"><h3 id="pick-track">Pilih sirkuit</h3><span>03</span></div>
          <div className="menu-track-grid">
            {tracks.map((t, i) => (
              <button key={t.id} type="button" aria-pressed={t.id === trackId} onClick={() => onTrack(t.id)} className="setup-choice menu-track-choice">
                <span className="menu-track-index tnum">0{i + 1}</span>
                <svg viewBox={t.viewBox} className="menu-track-map" aria-hidden="true"><path d={t.path} fill="none" stroke="currentColor" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>
                <span className="menu-track-name">{t.name}</span>
              </button>
            ))}
          </div>
          <dl className="menu-track-facts tnum">
            <div><dt>PANJANG</dt><dd>{(track.length / 1000).toFixed(2).replace(".", ",")} km</dd></div>
            <div><dt>TIKUNGAN</dt><dd>{track.corners}</dd></div>
            <div><dt>REKORMU</dt><dd>{track.record === null ? "Belum ada" : formatTime(track.record)}</dd></div>
          </dl>
          {trackId === "sentul" && (
            <p className="menu-track-credit">
              Layout referensi: <a href="https://commons.wikimedia.org/wiki/File:Sental_International_Circuit.svg" target="_blank" rel="noreferrer">Will Pittenger</a> (CC BY-SA 3.0)
            </p>
          )}
        </section>
        {extra}
      </div>
      <button type="button" disabled={trackLoading} onClick={onStart} className="wide menu-setup-start">
        <span>{trackLoading ? "Menyiapkan sirkuit…" : startLabel}</span>
        <span className="menu-start-arrow"><ArrowRight size={20} strokeWidth={2.4} aria-hidden="true" /></span>
      </button>
    </>
  );
}
