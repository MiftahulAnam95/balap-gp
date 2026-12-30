import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Flag, Maximize2, Minimize2, SlidersHorizontal, Timer, Volume2, VolumeX } from "lucide-react";
import { formatTime, loadRecord } from "../game/lapTimer.js";
import { findRider } from "../game/riders.js";
import { RACING_CLASSES, classLabel } from "../game/classes.js";
import { trackPreview } from "../game/trackPreview.js";
import { Controls } from "../ui";
import type { RaceOptions } from "../game/race.js";
import { RaceOptionsForm } from "./QuickRaceSetup";
import { TimeAttackSetup, type SetupProps } from "./TimeAttackSetup";
import "./menu.css";

type Screen = "home" | "timeattack" | "quickrace" | "settings";

type MainMenuProps = SetupProps & {
  active: boolean;
  muted: boolean;
  onToggleMute: () => void;
  fullscreenAvailable: boolean;
  fullscreenActive: boolean;
  onToggleFullscreen: () => void;
  settings: ReactNode;
  race: RaceOptions;
  onRaceOptions: (race: RaceOptions) => void;
  onStartRace: () => void;
};

function ScreenHeader({
  eyebrow,
  title,
  description,
  onBack,
}: {
  eyebrow: string;
  title: string;
  description: string;
  onBack: () => void;
}) {
  return (
    <header className="menu-panel-header">
      <button type="button" onClick={onBack} aria-label="Kembali ke menu utama" className="menu-back-button">
        <ArrowLeft size={20} strokeWidth={2} aria-hidden="true" />
      </button>
      <div className="min-w-0">
        <p className="menu-eyebrow">{eyebrow}</p>
        <h2 className="wide menu-panel-title">{title}</h2>
        <p className="menu-panel-description">{description}</p>
      </div>
    </header>
  );
}

export function MainMenu({ active, muted, onToggleMute, fullscreenAvailable, fullscreenActive, onToggleFullscreen, settings, race, onRaceOptions, onStartRace, ...setup }: MainMenuProps) {
  const [screen, setScreen] = useState<Screen>("home");
  const panel = useRef<HTMLElement>(null);
  const lastScreen = useRef<Screen>("home");

  const rider = useMemo(() => findRider(setup.riderId, setup.classId), [setup.riderId, setup.classId]);
  const track = useMemo(() => trackPreview(setup.trackId), [setup.trackId]);
  const record = useMemo(() => loadRecord(setup.trackId, setup.classId), [setup.trackId, setup.classId]);
  const solo = setup.classId === "moto3";

  const open = (next: Screen) => {
    lastScreen.current = screen;
    setScreen(next);
  };

  // Pulihkan fokus ke mode asal saat kembali, termasuk untuk navigasi keyboard.
  useEffect(() => {
    const origin = screen === "home" ? panel.current?.querySelector<HTMLElement>(`[data-screen="${lastScreen.current}"]`) : null;
    (origin ?? panel.current)?.focus({ preventScroll: true });
  }, [screen]);

  const { onStart } = setup;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === "Escape" && screen !== "home") {
        lastScreen.current = screen;
        setScreen("home");
      } else if (e.code === "Enter" && !(document.activeElement instanceof HTMLButtonElement)) {
        if (screen === "home") open("timeattack");
        else if (screen === "timeattack") onStart();
        else if (screen === "quickrace") onStartRace();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, screen, onStart, onStartRace]);

  const moveFocus = (e: ReactKeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const target = e.target as HTMLElement;
    if (target.closest(".menu-home-class-switch")) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const classes = [...(panel.current?.querySelectorAll<HTMLButtonElement>(".menu-home-class-switch button") ?? [])];
      const index = classes.indexOf(target as HTMLButtonElement);
      const next = classes[(index + (e.key === "ArrowRight" ? 1 : -1) + classes.length) % classes.length];
      if (!next) return;
      e.preventDefault();
      next.focus();
      next.click();
      return;
    }
    // Panah menavigasi mode, bukan mengambil alih tombol suara/atur sesi.
    if (target !== panel.current && !target.matches("[data-screen]")) return;
    const items = ["timeattack", "quickrace", "settings"]
      .map((id) => panel.current?.querySelector<HTMLButtonElement>(`[data-screen="${id}"]`))
      .filter((button): button is HTMLButtonElement => Boolean(button));
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length]?.focus();
  };

  if (screen === "home") {
    return (
      <>
        <div aria-hidden="true" className="menu-home-scrim pointer-events-none absolute inset-0" />
        <section ref={panel} key="home" tabIndex={-1} aria-label="Menu utama" onKeyDown={moveFocus} className="menu-home-shell">
          <header className="menu-home-header">
            <div className="menu-brand" aria-label="Balap GP">
              <span className="menu-brand-mark" aria-hidden="true"><i /><i /></span>
              <span className="menu-brand-type"><strong className="wide">BALAP<span> GP</span></strong><small>RACING EXPERIENCE</small></span>
            </div>
            <div className="menu-header-actions">
              <span className="menu-edition">3 SIRKUIT <span aria-hidden="true">/</span> 2 KELAS</span>
              <button type="button" onClick={onToggleMute} aria-label={muted ? "Nyalakan suara" : "Matikan suara"} aria-pressed={!muted} className="menu-icon-button">
                {muted ? <VolumeX size={19} strokeWidth={2} aria-hidden="true" /> : <Volume2 size={19} strokeWidth={2} aria-hidden="true" />}
              </button>
              <button type="button" data-screen="settings" onClick={() => open("settings")} aria-label="Buka pengaturan" className="menu-settings-button">
                <SlidersHorizontal size={18} strokeWidth={2} aria-hidden="true" />
                <span>Pengaturan</span>
              </button>
              {fullscreenAvailable && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  aria-label={fullscreenActive ? "Keluar layar penuh" : "Aktifkan layar penuh"}
                  aria-pressed={fullscreenActive}
                  title={fullscreenActive ? "Keluar layar penuh" : "Aktifkan layar penuh"}
                  className="menu-icon-button"
                >
                  {fullscreenActive ? <Minimize2 size={19} strokeWidth={2} aria-hidden="true" /> : <Maximize2 size={19} strokeWidth={2} aria-hidden="true" />}
                </button>
              )}
            </div>
          </header>

          <div className="menu-home-main">
            <div className="menu-home-content">
              <p className="menu-eyebrow menu-home-eyebrow"><span className="menu-eyebrow-line" /> PILIH SESIMU</p>
              <h1 className="wide menu-home-title">Temukan <span>ritmemu.</span></h1>
              <p className="menu-home-description">Dari satu lap terbaik hingga balapan di grid. Pilih kelas, lalu mulai berkendara.</p>

              <div className="menu-home-class-row">
                <span className="menu-home-class-label">KELAS MOTOR</span>
                <div role="group" aria-label="Pilih kelas motor" className="menu-home-class-switch">
                  {RACING_CLASSES.map((id) => (
                    <button key={id} type="button" aria-pressed={setup.classId === id} onClick={() => setup.onClass(id)}>{classLabel(id)}</button>
                  ))}
                </div>
                <span className="menu-home-class-detail">{solo ? "Honda · Veda" : "6 rider · 5 AI"}</span>
              </div>

              <nav className="menu-mode-list" aria-label="Mode permainan">
                <button type="button" data-screen="timeattack" onClick={() => open("timeattack")} className="menu-mode-card menu-mode-primary">
                  <span className="menu-mode-index tnum">01</span>
                  <span className="menu-mode-copy">
                    <span className="menu-mode-caption"><Timer size={14} strokeWidth={2} aria-hidden="true" /> REKOR PRIBADI</span>
                    <strong className="wide">Time Attack</strong>
                    <span className="menu-mode-hint">Kejar satu lap terbaikmu.</span>
                  </span>
                  <span className="menu-mode-arrow"><ArrowRight size={21} strokeWidth={2.3} aria-hidden="true" /></span>
                </button>
                <button type="button" data-screen="quickrace" onClick={() => open("quickrace")} className="menu-mode-card menu-mode-secondary">
                  <span className="menu-mode-index tnum">02</span>
                  <span className="menu-mode-copy">
                    <span className="menu-mode-caption"><Flag size={14} strokeWidth={2} aria-hidden="true" /> {solo ? `SOLO · ${race.laps} LAP` : `5 AI · ${race.laps} LAP`}</span>
                    <strong className="wide">Quick Race</strong>
                    <span className="menu-mode-hint">{solo ? "Balapan solo bersama Veda." : "Start dari grid melawan 5 AI."}</span>
                  </span>
                  <span className="menu-mode-arrow"><ArrowRight size={21} strokeWidth={2.3} aria-hidden="true" /></span>
                </button>
              </nav>
            </div>
          </div>

          <footer className="menu-session-bar" aria-label="Pilihan sesi saat ini">
            <div className="menu-session-item menu-session-rider">
              <span className="menu-session-label">RIDER AKTIF</span>
              <strong><span className="menu-session-number tnum">#{rider.number}</span> {rider.name}</strong>
            </div>
            <div className="menu-session-item menu-session-track">
              <svg viewBox={track.viewBox} aria-hidden="true"><path d={track.path} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>
              <span><span className="menu-session-label">SIRKUIT</span><strong>{track.name}</strong></span>
            </div>
            <div className="menu-session-item menu-session-record">
              <span className="menu-session-label">REKOR {classLabel(setup.classId).toUpperCase()}</span>
              <strong className="tnum">{record === null ? "Belum ada" : formatTime(record)}</strong>
            </div>
            <button type="button" onClick={() => open("timeattack")} className="menu-session-edit">Atur sesi <ArrowRight size={16} strokeWidth={2} aria-hidden="true" /></button>
          </footer>
        </section>
      </>
    );
  }

  return (
    <>
      <div aria-hidden="true" className="menu-scrim pointer-events-none absolute inset-0" />
      <section ref={panel} key={screen} tabIndex={-1} aria-label={screen === "settings" ? "Pengaturan" : screen === "quickrace" ? "Pengaturan Quick Race" : "Pengaturan Time Attack"} className="menu-panel absolute inset-y-0 left-0 flex flex-col outline-none">
        {screen === "timeattack" && (
          <>
            <ScreenHeader eyebrow="01 / MODE SOLO" title="Time Attack" description="Satu lap. Satu kesempatan untuk lebih cepat." onBack={() => open("home")} />
            <TimeAttackSetup {...setup} />
          </>
        )}
        {screen === "quickrace" && (
          <>
            <ScreenHeader eyebrow="02 / BALAPAN" title="Quick Race" description={solo ? "Veda di grid, tanpa lawan AI." : "Pilih grid dan hadapi lima lawan AI."} onBack={() => open("home")} />
            <TimeAttackSetup {...setup} onStart={onStartRace} startLabel="Ke grid start" extra={<RaceOptionsForm value={race} onChange={onRaceOptions} classId={setup.classId} />} />
          </>
        )}
        {screen === "settings" && (
          <>
            <ScreenHeader eyebrow="PREFERENSI" title="Pengaturan" description="Sesuaikan cara kamu berkendara." onBack={() => open("home")} />
            <div className="menu-setup-scroll menu-settings-content">
              {settings}
              <div className="mt-8 [@media(pointer:coarse)]:hidden">
                <h3 className="mb-4 text-lg font-bold">Kontrol keyboard</h3>
                <Controls />
                <p className="mt-5 text-[13px] leading-relaxed text-mute">
                  Ctrl + W menutup tab di sebagian besar browser. Untuk turun gigi sambil gas, pakai Q.
                </p>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}
