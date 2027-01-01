import type { ReactNode } from "react";
import { ArrowLeft, Check, Flag, Gauge, Zap } from "lucide-react";
import gpartRacingLogo from "../assets/gpart-racing.png";
import { RACING_CLASSES, classLabel, machineLabel, type RacingClass } from "../game/classes.js";

export { gpartRacingLogo };

export type RiderDisplay = {
  id: string;
  name: string;
  number: number;
  main: string;
  accent: string;
  paint?: boolean;
  bike?: 'ducati' | 'yamaha' | 'honda' | 'aprilia' | 'ktm';
  classId: RacingClass;
};

export type TrackDisplay = {
  id: string;
  name: string;
  path: string;
  viewBox: string;
  length: number;
  corners: number;
  record: number | null;
};

export function BrandWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`gp-brand ${compact ? "is-compact" : ""}`}>
      <img className="gp-brand-logo" src={gpartRacingLogo} alt="GPART Racing" width={1200} height={299} />
    </span>
  );
}

export function Eyebrow({ children, tone = "accent", dot = false }: { children: ReactNode; tone?: "accent" | "muted"; dot?: boolean }) {
  return (
    <p className={`gp-eyebrow ${tone === "muted" ? "is-muted" : ""}`}>
      {dot ? <span className="gp-eyebrow-dot" aria-hidden="true" /> : <span className="gp-eyebrow-line" aria-hidden="true" />}
      <span>{children}</span>
    </p>
  );
}

export function PanelHeader({
  step,
  eyebrow,
  title,
  description,
  onBack,
  actions,
}: {
  step?: string;
  eyebrow: string;
  title: string;
  description: string;
  onBack: () => void;
  actions?: ReactNode;
}) {
  return (
    <header className="gp-panel-header">
      <div className="gp-panel-topbar">
        <button type="button" onClick={onBack} aria-label="Kembali ke menu utama" className="gp-back-button">
          <ArrowLeft size={18} strokeWidth={2} aria-hidden="true" />
          <span>Kembali</span>
        </button>
        <span className="gp-panel-brand"><BrandWordmark compact /></span>
        {actions && <div className="gp-panel-actions">{actions}</div>}
      </div>
      <div className="gp-panel-intro">
        <div className="gp-panel-eyebrow">
          <Eyebrow>{eyebrow}</Eyebrow>
          {step && <span className="gp-panel-step tnum">{step}</span>}
        </div>
        <h2 className="wide gp-panel-title">{title}</h2>
        <p className="gp-panel-description">{description}</p>
      </div>
    </header>
  );
}

export function SectionHeading({ index, title, trailing }: { index: string; title: string; trailing?: ReactNode }) {
  return (
    <div className="gp-section-heading">
      <div className="gp-section-heading-main">
        <span className="gp-section-index tnum">{index}</span>
        <h3>{title}</h3>
      </div>
      {trailing && <div className="gp-section-trailing">{trailing}</div>}
    </div>
  );
}

export function TrackSilhouette({ track, className = "" }: { track: Pick<TrackDisplay, "path" | "viewBox">; className?: string }) {
  return (
    <svg viewBox={track.viewBox} className={className} aria-hidden="true">
      <path d={track.path} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const CLASS_META: Record<RacingClass, { tagline: string; Icon: typeof Gauge }> = {
  motogp: { tagline: "350 km/jam", Icon: Gauge },
  moto2: { tagline: "308 km/jam", Icon: Zap },
  moto3: { tagline: "175 km/jam", Icon: Flag },
};

export function SetupClassSelector({ value, onChange }: { value: RacingClass; onChange: (id: RacingClass) => void }) {
  return (
    <div role="group" aria-label="Kelas motor" className="gp-setup-classes">
      {RACING_CLASSES.map((id) => {
        const meta = CLASS_META[id];
        const active = value === id;
        return (
          <button key={id} type="button" aria-pressed={active} onClick={() => onChange(id)} className={`gp-setup-class ${active ? "is-active" : ""}`}>
            <span className="gp-setup-class-icon"><meta.Icon size={18} strokeWidth={2} aria-hidden="true" /></span>
            <span className="gp-setup-class-text">
              <strong className="wide">{classLabel(id)}</strong>
              <small>{meta.tagline}</small>
            </span>
            <span className="gp-choice-check" aria-hidden="true">{active && <Check size={14} strokeWidth={3} />}</span>
          </button>
        );
      })}
    </div>
  );
}

const BIKE_NAMES: Record<NonNullable<RiderDisplay["bike"]>, string> = {
  ducati: "Ducati", yamaha: "Yamaha", honda: "Honda", aprilia: "Aprilia", ktm: "KTM",
};

export function RiderGrid({ riders, value, onSelect }: { riders: RiderDisplay[]; value: string; onSelect: (id: string) => void }) {
  const single = riders.length === 1;
  return (
    <div role="group" aria-label="Pilih rider" className={`gp-rider-grid ${single ? "is-single" : ""}`}>
      {riders.map((rider) => {
        const active = rider.id === value;
        return (
          <button
            key={rider.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(rider.id)}
            className={`gp-rider-tile ${active ? "is-active" : ""}`}
            style={{ ["--livery" as string]: rider.main, ["--livery-accent" as string]: rider.accent }}
          >
            <span className="gp-rider-number wide tnum" style={{ background: rider.main, color: rider.paint ? rider.accent : "#f4f2ec" }}>
              {rider.number}
            </span>
            <span className="gp-rider-copy">
              <strong>{rider.name}</strong>
              <small>{rider.bike ? `${BIKE_NAMES[rider.bike]} · Livery original` : single ? `${machineLabel(rider.classId)} · #${rider.number}` : "Livery original"}</small>
            </span>
            <span className="gp-choice-check" aria-hidden="true">{active && <Check size={13} strokeWidth={3} />}</span>
          </button>
        );
      })}
    </div>
  );
}

export function TrackGrid({ tracks, value, onSelect }: { tracks: TrackDisplay[]; value: string; onSelect: (id: string) => void }) {
  return (
    <div role="group" aria-label="Pilih sirkuit" className="gp-track-grid">
      {tracks.map((track, index) => {
        const active = track.id === value;
        return (
          <button key={track.id} type="button" aria-pressed={active} onClick={() => onSelect(track.id)} className={`gp-track-tile ${active ? "is-active" : ""}`}>
            <div className="gp-track-tile-top">
              <span className="tnum">0{index + 1}</span>
              <span className="gp-track-tile-check" aria-hidden="true">{active && <Check size={12} strokeWidth={3} />}</span>
            </div>
            <TrackSilhouette track={track} className="gp-track-tile-map" />
            <div className="gp-track-tile-bottom">
              <strong>{track.name}</strong>
              <small className="tnum">{(track.length / 1000).toFixed(2).replace(".", ",")} km · {track.corners} tikungan</small>
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function MachinePill({ classId }: { classId: RacingClass }) {
  return (
    <span className="gp-machine-pill">
      <span className="gp-machine-dot" style={{ backgroundColor: { motogp: "#ff4b24", moto2: "#e1c450", moto3: "#4b93ff" }[classId] }} aria-hidden="true" />
      {machineLabel(classId)}
    </span>
  );
}
