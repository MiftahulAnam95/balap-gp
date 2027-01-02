import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ArrowRight, Flag, SlidersHorizontal, Timer, Users, Volume2, VolumeX } from "lucide-react";
import { FullscreenButton } from "../FullscreenButton";
import { raceModeLabel, type RaceCondition } from "../game/raceConditions.js";
import { formatTime, loadRecord } from "../game/lapTimer.js";
import { ridersForClass } from "../game/riders.js";
import { classLabel } from "../game/classes.js";
import { trackPreview } from "../game/trackPreview.js";
import { Controls } from "../ui";
import { RIVAL_COUNT, type RaceOptions } from "../game/race.js";
import { RaceOptionsForm } from "./QuickRaceSetup";
import { MenuAssetNotice, TimeAttackSetup, type SetupProps } from "./TimeAttackSetup";
import { BrandWordmark, PanelHeader, TrackSilhouette } from "./ui";
import "./menu.css";

type Screen = "home" | "timeattack" | "quickrace" | "multiplayer" | "settings";

type MainMenuProps = SetupProps & {
  active: boolean;
  muted: boolean;
  onToggleMute: () => void;
  fullscreenAvailable: boolean;
  fullscreenActive: boolean;
  fullscreenInstalled: boolean;
  onToggleFullscreen: () => void;
  settings: ReactNode;
  race: RaceOptions;
  onRaceOptions: (race: RaceOptions) => void;
  condition: RaceCondition;
  onCondition: (condition: RaceCondition) => void;
  timeCondition: RaceCondition;
  onTimeCondition: (condition: RaceCondition) => void;
  onStartRace: (condition: RaceCondition) => void;
};

export function MainMenu({
  active,
  muted,
  onToggleMute,
  fullscreenAvailable,
  fullscreenActive,
  fullscreenInstalled,
  onToggleFullscreen,
  settings,
  race,
  onRaceOptions,
  condition,
  onCondition,
  timeCondition,
  onTimeCondition,
  onStartRace,
  ...setup
}: MainMenuProps) {
  const [screen, setScreen] = useState<Screen>("home");
  const panel = useRef<HTMLElement>(null);
  const lastScreen = useRef<Screen>("home");

  const rider = useMemo(() => ridersForClass(setup.classId).find((r) => r.id === setup.riderId) ?? ridersForClass(setup.classId)[0], [setup.classId, setup.riderId]);
  const track = useMemo(() => trackPreview(setup.trackId), [setup.trackId]);
  const record = useMemo(() => loadRecord(setup.trackId, setup.classId), [setup.trackId, setup.classId]);
  const solo = ridersForClass(setup.classId).length === 1;
  const fullscreenButton = <FullscreenButton
    available={fullscreenAvailable}
    active={fullscreenActive}
    installed={fullscreenInstalled}
    onToggle={onToggleFullscreen}
    className="gp-icon-button disabled:cursor-not-allowed disabled:opacity-70"
  />;

  const open = (next: Screen) => {
    lastScreen.current = screen;
    setScreen(next);
  };

  // Pulihkan fokus ke mode asal saat kembali, termasuk untuk navigasi keyboard.
  useEffect(() => {
    const origin = screen === "home" ? panel.current?.querySelector<HTMLElement>(`[data-screen="${lastScreen.current}"]`) : null;
    (origin ?? panel.current)?.focus({ preventScroll: true });
  }, [screen]);

  const { onStart, trackLoading, assetStatus } = setup;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === "Escape" && screen !== "home") {
        lastScreen.current = screen;
        setScreen("home");
      } else if (e.code === "Enter") {
        // Enter pada kontrol yang fokus tetap mengaktifkan kontrol itu sendiri,
        // bukan memotong proses pemuatan lewat pintasan menu.
        if (document.activeElement?.matches("button, a, input, select, textarea, [contenteditable]")) return;
        if (screen === "home") setScreen("timeattack");
        else if (!trackLoading && assetStatus.state === "ready") {
          if (screen === "timeattack") onStart();
          else if (screen === "quickrace") onStartRace(condition);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, screen, onStart, onStartRace, condition, trackLoading, assetStatus.state]);

  const moveFocus = (e: ReactKeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const target = e.target as HTMLElement;
    // Panah menavigasi menu utama, bukan mengambil alih tombol suara/atur sesi.
    if (target !== panel.current && !target.matches("[data-screen]")) return;
    const items: HTMLButtonElement[] = [];
    for (const id of ["timeattack", "quickrace", "multiplayer", "settings"]) {
      const button = panel.current?.querySelector<HTMLButtonElement>(`[data-screen="${id}"]`);
      if (button) items.push(button);
    }
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length]?.focus();
  };

  if (screen === "home") {
    return (
      <>
        <div aria-hidden="true" className="gp-home-scrim pointer-events-none absolute inset-0" />
        <section ref={panel} key="home" tabIndex={-1} aria-label="Menu utama" onKeyDown={moveFocus} className="gp-home-shell">
          <header className="gp-topbar">
            <h1 className="gp-topbar-brand"><BrandWordmark /></h1>
            <div className="gp-topbar-actions">
              <button type="button" onClick={onToggleMute} aria-label={muted ? "Nyalakan suara" : "Matikan suara"} aria-pressed={!muted} title={muted ? "Nyalakan suara" : "Matikan suara"} className="gp-icon-button">
                {muted ? <VolumeX size={17} strokeWidth={2} aria-hidden="true" /> : <Volume2 size={17} strokeWidth={2} aria-hidden="true" />}
              </button>
              {fullscreenButton}
            </div>
          </header>

          <div className="gp-home-stage">
            <div className="gp-hero">
              <p className="gp-hero-copy">Pilih mode, atur motor dan sirkuit, lalu mulai balapan.</p>

              <nav className="gp-mode-list gp-mode-list--menu" aria-label="Mode permainan">
                <button type="button" data-screen="timeattack" onClick={() => open("timeattack")} className="gp-mode-card is-primary">
                  <span className="gp-mode-body">
                    <span className="gp-mode-kicker">
                      <Timer size={13} strokeWidth={2.2} aria-hidden="true" />
                      TIME TRIAL
                    </span>
                    <strong className="wide">Time Attack</strong>
                    <span className="gp-mode-desc">Kejar waktu lap terbaikmu tanpa lawan.</span>
                  </span>
                  <span className="gp-mode-arrow" aria-hidden="true"><ArrowRight size={19} strokeWidth={2.4} /></span>
                </button>
                <button type="button" data-screen="quickrace" onClick={() => open("quickrace")} className="gp-mode-card is-secondary">
                  <span className="gp-mode-body">
                    <span className="gp-mode-kicker">
                      <Flag size={13} strokeWidth={2.2} aria-hidden="true" />
                      GRID RACE
                    </span>
                    <strong className="wide">Quick Race</strong>
                    <span className="gp-mode-desc">{solo ? "Balapan solo dari grid start." : `Lights out dari grid melawan ${RIVAL_COUNT} pembalap AI.`}</span>
                  </span>
                  <span className="gp-mode-arrow" aria-hidden="true"><ArrowRight size={19} strokeWidth={2.4} /></span>
                </button>
                <button type="button" data-screen="multiplayer" onClick={() => open("multiplayer")} className="gp-mode-card is-secondary">
                  <span className="gp-mode-body">
                    <span className="gp-mode-kicker">
                      <Users size={13} strokeWidth={2.2} aria-hidden="true" />
                      ONLINE
                    </span>
                    <strong className="wide">Multiplayer</strong>
                    <span className="gp-mode-desc">Balapan online antar pemain.</span>
                  </span>
                  <span className="gp-mode-arrow" aria-hidden="true"><ArrowRight size={19} strokeWidth={2.4} /></span>
                </button>
                <button type="button" data-screen="settings" onClick={() => open("settings")} className="gp-mode-card is-secondary">
                  <span className="gp-mode-body">
                    <span className="gp-mode-kicker">
                      <SlidersHorizontal size={13} strokeWidth={2.2} aria-hidden="true" />
                      PREFERENSI
                    </span>
                    <strong className="wide">Pengaturan</strong>
                    <span className="gp-mode-desc">Assist, kualitas grafis, audio, dan kontrol.</span>
                  </span>
                  <span className="gp-mode-arrow" aria-hidden="true"><ArrowRight size={19} strokeWidth={2.4} /></span>
                </button>
              </nav>
            </div>
          </div>

          <MenuAssetNotice status={setup.assetStatus} riderName={rider.name} onRetry={setup.onRetryAssets} floating />
          <footer className="gp-session-strip gp-session-strip--home" aria-label="Sesi terakhir">
            <div className="gp-session-rider">
              <span className="gp-session-badge wide tnum" style={{ background: rider.main, color: rider.paint ? rider.accent : "#f4f2ec" }}>{rider.number}</span>
              <span className="gp-session-text">
                <small>RIDER TERAKHIR</small>
                <strong>{rider.name}</strong>
              </span>
            </div>
            <div className="gp-session-track">
              <TrackSilhouette track={track} className="gp-session-map" />
              <span className="gp-session-text">
                <small>SIRKUIT TERAKHIR</small>
                <strong>{track.name}</strong>
              </span>
            </div>
            <div className="gp-session-record">
              <small>REKOR NORMAL · {classLabel(setup.classId).toUpperCase()}</small>
              <strong className="tnum">{record === null ? "Belum ada rekor" : formatTime(record)}</strong>
            </div>
            <span className="gp-session-action gp-session-action--static">
              <span>{classLabel(setup.classId)}</span>
            </span>
          </footer>
        </section>
      </>
    );
  }

  return (
    <>
      <div aria-hidden="true" className="gp-panel-scrim pointer-events-none absolute inset-0" />
      <section ref={panel} key={screen} tabIndex={-1} aria-label={screen === "settings" ? "Pengaturan" : screen === "quickrace" ? "Pengaturan Quick Race" : screen === "multiplayer" ? "Multiplayer" : "Pengaturan Time Attack"} className="gp-setup-panel">
        {screen === "timeattack" && (
          <>
            <PanelHeader
              eyebrow="TIME TRIAL"
              title="Time Attack"
              description="Pilih motor, rider, sirkuit, dan kondisi lintasan. Catat waktu lap terbaikmu."
              onBack={() => open("home")}
              actions={fullscreenButton}
            />
            <TimeAttackSetup
              {...setup}
              condition={timeCondition}
              onCondition={onTimeCondition}
              startLabel={timeCondition === "day" ? "Mulai Time Attack" : `Mulai Time Attack · ${raceModeLabel(timeCondition)}`}
            />
          </>
        )}
        {screen === "quickrace" && (
          <>
            <PanelHeader
              eyebrow={solo ? `${classLabel(setup.classId).toUpperCase()} · SOLO RACE` : "GRID RACE · QUICK RACE"}
              title="Quick Race"
              description={solo ? `${rider.name} di P1. Selesaikan balapan solo di lintasan.` : "Pilih posisi start dan tantang lima rider AI."}
              onBack={() => open("home")}
              actions={fullscreenButton}
            />
            <TimeAttackSetup {...setup} condition={condition} onCondition={onCondition} onStart={() => onStartRace(condition)} startLabel={condition === "day" ? "Ke grid start" : `Mulai ${raceModeLabel(condition)}`} raceOptionsPlacement="after-class" extra={<RaceOptionsForm value={race} onChange={onRaceOptions} classId={setup.classId} index="02" />} />
          </>
        )}
        {screen === "multiplayer" && (
          <>
            <PanelHeader
              eyebrow="ONLINE"
              title="Multiplayer"
              description="Balapan online antar pemain."
              onBack={() => open("home")}
              actions={fullscreenButton}
            />
            <div className="gp-setup-scroll">
              <div className="gp-coming-soon" role="status">
                <Users size={22} strokeWidth={2} aria-hidden="true" />
                <h3>Multiplayer segera hadir</h3>
                <p>Mode balapan online masih dalam pengembangan. Sementara itu, latih waktu lapmu di Time Attack atau balapan melawan AI di Quick Race.</p>
              </div>
            </div>
          </>
        )}
        {screen === "settings" && (
          <>
            <PanelHeader
              eyebrow="PREFERENSI"
              title="Pengaturan"
              description="Atur gameplay, trajectory assist, kualitas grafis, audio, dan kontrol."
              onBack={() => open("home")}
              actions={fullscreenButton}
            />
            <div className="gp-setup-scroll gp-settings-content">
              <div className="gp-settings-stack">{settings}</div>
              <section className="gp-controls-card" aria-labelledby="gp-controls-heading">
                <div className="gp-controls-heading">
                  <h3 id="gp-controls-heading">Kontrol keyboard</h3>
                  <span className="tnum">15 INPUT</span>
                </div>
                <Controls />
                <p className="gp-controls-note">Ctrl + W dapat menutup tab di beberapa browser. Gunakan <kbd>Q</kbd> untuk turun gigi sambil tetap menekan gas.</p>
              </section>
            </div>
          </>
        )}
      </section>
    </>
  );
}
