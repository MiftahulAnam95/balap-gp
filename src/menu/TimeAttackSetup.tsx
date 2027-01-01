import { useMemo, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, CloudRain, LoaderCircle, Sun, Sunset } from "lucide-react";
import { raceModeLabel, type RaceCondition } from "../game/raceConditions.js";
import { formatTime, loadRecord } from "../game/lapTimer.js";
import { ridersForClass } from "../game/riders.js";
import { RACING_CLASSES, classLabel, type RacingClass } from "../game/classes.js";
import { TRACK_IDS, trackPreview } from "../game/trackPreview.js";
import type { MenuAssetStatus } from "../game/menuAssetGate.js";
import { RiderGrid, SectionHeading, SetupClassSelector, TrackGrid } from "./ui";

export type SetupProps = {
  classId: RacingClass;
  onClass: (id: RacingClass) => void;
  riderId: string;
  onRider: (id: string) => void;
  trackId: string;
  onTrack: (id: string) => void;
  trackLoading: boolean;
  assetStatus: MenuAssetStatus;
  onRetryAssets: () => void;
  onStart: () => void;
};

/** Indikator loading/error untuk pilihan pemain (bukan unduhan seluruh grid AI). */
export function MenuAssetNotice({ status, riderName, onRetry, floating = false }: {
  status: MenuAssetStatus;
  riderName: string;
  onRetry?: () => void;
  floating?: boolean;
}) {
  if (status.state === "ready") return null;
  const loading = status.state === "loading";
  return (
    <div className={`gp-asset-notice is-${status.state}${floating ? " is-floating" : ""}`} role={loading ? "status" : "alert"}>
      {loading
        ? <LoaderCircle className="gp-asset-spin" size={19} strokeWidth={2.2} aria-hidden="true" />
        : <AlertTriangle size={19} strokeWidth={2.1} aria-hidden="true" />}
      <div className="gp-asset-notice-copy">
        <strong>{loading ? "Memuat motor & rider…" : "Model 3D belum siap"}</strong>
        <span>{loading ? `${riderName} · menyiapkan model 3D` : status.error}</span>
      </div>
      {onRetry && !loading && <button type="button" onClick={onRetry} className="gp-asset-retry">Coba lagi</button>}
      {loading && <span className="gp-asset-progress" aria-hidden="true" />}
    </div>
  );
}

/** Kelas, rider, dan sirkuit yang sama untuk Time Attack maupun Quick Race. */
export function TimeAttackSetup({
  classId,
  onClass,
  riderId,
  onRider,
  trackId,
  onTrack,
  trackLoading,
  assetStatus,
  onRetryAssets,
  onStart,
  extra,
  condition,
  onCondition,
  raceOptionsPlacement = "after-track",
  startLabel = "Mulai Time Attack",
}: SetupProps & { extra?: ReactNode; condition: RaceCondition; onCondition: (condition: RaceCondition) => void; raceOptionsPlacement?: "after-class" | "after-track"; startLabel?: string }) {
  const tracks = useMemo(() => TRACK_IDS.map((id) => ({ ...trackPreview(id), record: loadRecord(id, classId, condition) })), [classId, condition]);
  const track = tracks.find((t) => t.id === trackId) ?? tracks[0];
  const riders = ridersForClass(classId);
  const activeRider = riders.find((r) => r.id === riderId) ?? riders[0];
  const raceFirst = Boolean(extra) && raceOptionsPlacement === "after-class";

  return (
    <>
      <div className="gp-setup-scroll">
        <section className="gp-setup-group" aria-labelledby="pick-class">
          <SectionHeading index="01" title="Kelas motor" trailing={<span className="gp-setup-tag">{RACING_CLASSES.length} KELAS</span>} />
          <SetupClassSelector value={classId} onChange={onClass} />
        </section>

        {raceFirst && extra}

        <section className="gp-setup-group" aria-labelledby="pick-rider">
          <SectionHeading index={raceFirst ? "03" : "02"} title="Pilih rider" trailing={<span className="gp-setup-tag">{riders.length === 1 ? `${classLabel(classId).toUpperCase()} SOLO` : `${riders.length} RIDER`}</span>} />
          <RiderGrid riders={riders} value={riderId} onSelect={onRider} />
          <MenuAssetNotice status={assetStatus} riderName={activeRider.name} />
        </section>

        <section className="gp-setup-group" aria-labelledby="pick-track">
          <SectionHeading index={raceFirst ? "04" : "03"} title="Pilih sirkuit" trailing={<span className="gp-setup-tag">{(track.length / 1000).toFixed(2).replace(".", ",")} KM</span>} />
          <TrackGrid tracks={tracks} value={trackId} onSelect={onTrack} />
          <fieldset className="gp-track-condition">
            <legend>KONDISI LINTASAN · {track.name.toUpperCase()}</legend>
            <div className="gp-condition-options">
              {(["day", "wet", "afternoon"] as const).map((value) => {
                const Icon = value === "day" ? Sun : value === "wet" ? CloudRain : Sunset;
                return (
                  <button key={value} type="button" data-condition={value} aria-pressed={condition === value} onClick={() => onCondition(value)} className={`gp-condition-option is-${value}${condition === value ? " is-active" : ""}`}>
                    <Icon size={17} strokeWidth={2} aria-hidden="true" />
                    <span><strong>{raceModeLabel(value)}</strong><small>{value === "day" ? "Cerah" : value === "wet" ? "Aspal basah" : "Matahari terbenam"}</small></span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <dl className="gp-track-facts tnum">
            <div><dt>PANJANG LINTASAN</dt><dd>{(track.length / 1000).toFixed(2).replace(".", ",")} km</dd></div>
            <div><dt>TIKUNGAN</dt><dd>{track.corners} tikungan</dd></div>
            <div><dt>REKOR {classLabel(classId).toUpperCase()}</dt><dd className={track.record !== null ? "is-record" : ""}>{track.record === null ? "Belum ada" : formatTime(track.record)}</dd></div>
          </dl>
          {trackId === "sentul" && (
            <p className="gp-track-credit">
              Layout referensi: <a href="https://commons.wikimedia.org/wiki/File:Sental_International_Circuit.svg" target="_blank" rel="noreferrer">Will Pittenger</a> · CC BY-SA 3.0
            </p>
          )}
        </section>
        {!raceFirst && extra}
      </div>
      <div className="gp-setup-footer">
        <div className="gp-setup-footer-meta">
          <small>SESI TERPILIH</small>
          <strong>{activeRider.name} · {track.name} · {raceModeLabel(condition)}</strong>
        </div>
        {assetStatus.state === "error" && <button type="button" onClick={onRetryAssets} className="gp-setup-retry">Coba lagi</button>}
        <button type="button" disabled={trackLoading || assetStatus.state !== "ready"} data-loading={assetStatus.state === "loading" || (trackLoading && assetStatus.state === "ready")} onClick={onStart} className="gp-setup-cta">
          <span>{assetStatus.state === "loading" ? "Memuat motor & rider…" : assetStatus.state === "error" ? "Model belum siap" : trackLoading ? "Menyiapkan sirkuit…" : startLabel}</span>
          <span className="gp-setup-cta-icon">
            {assetStatus.state === "loading" || (trackLoading && assetStatus.state === "ready")
              ? <LoaderCircle className="gp-asset-spin" size={18} strokeWidth={2.4} aria-hidden="true" />
              : <ArrowRight size={18} strokeWidth={2.4} aria-hidden="true" />}
          </span>
        </button>
      </div>
    </>
  );
}
