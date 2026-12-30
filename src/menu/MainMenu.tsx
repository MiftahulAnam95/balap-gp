import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Flag, SlidersHorizontal, Users } from "lucide-react";
import { formatTime, loadRecord } from "../game/lapTimer.js";
import { findRider } from "../game/riders.js";
import { classLabel } from "../game/classes.js";
import { trackPreview } from "../game/trackPreview.js";
import { Controls } from "../ui";
import type { RaceOptions } from "../game/race.js";
import { RaceOptionsForm, difficultyLevel } from "./QuickRaceSetup";
import { TimeAttackSetup, type SetupProps } from "./TimeAttackSetup";

type Screen = "home" | "timeattack" | "quickrace" | "settings";

type MainMenuProps = SetupProps & {
  active: boolean;
  auto: boolean;
  muted: boolean;
  onToggleMute: () => void;
  settings: ReactNode;
  race: RaceOptions;
  onRaceOptions: (race: RaceOptions) => void;
  onStartRace: () => void;
};

function ScreenHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="flex shrink-0 items-center gap-3 pb-5 short:pb-3">
      <button
        type="button"
        onClick={onBack}
        aria-label="Kembali ke menu utama"
        className="-ml-2 grid size-11 shrink-0 place-items-center rounded-xl text-paper outline-none transition-colors hover:bg-paper/10 focus-visible:outline-2 focus-visible:outline-paper"
      >
        <ArrowLeft className="size-6" strokeWidth={2.25} aria-hidden="true" />
      </button>
      <h2 className="wide text-3xl font-extrabold tracking-tight short:text-2xl">{title}</h2>
    </header>
  );
}

function StatusPill({
  dotColor,
  dotClass,
  label,
  onClick,
}: {
  dotColor?: string;
  dotClass?: string;
  label: string;
  onClick?: () => void;
}) {
  const cls =
    "inline-flex items-center gap-2 rounded-full border border-paper/12 bg-paper/10 px-3.5 py-1.5 text-xs font-semibold text-paper/90 backdrop-blur-sm transition-colors outline-none short:px-2.5 short:py-1 short:text-[11px] " +
    (onClick ? "hover:bg-paper/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper" : "");

  const dot = (
    <span
      aria-hidden="true"
      className={`size-2.5 shrink-0 rounded-full ${dotColor ? "ring-1 ring-paper/40 " : ""}${dotClass ?? ""}`}
      style={dotColor ? { backgroundColor: dotColor } : undefined}
    />
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        {dot}
        <span className="max-w-[9.5rem] truncate">{label}</span>
      </button>
    );
  }
  return (
    <span className={cls}>
      {dot}
      <span className="truncate">{label}</span>
    </span>
  );
}

export function MainMenu({ active, auto, muted, onToggleMute, settings, race, onRaceOptions, onStartRace, ...setup }: MainMenuProps) {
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

  // Fokus mengikuti layar: kembali ke kartu asal di menu utama, atau ke panel yang baru dibuka.
  useEffect(() => {
    const origin =
      screen === "home" ? panel.current?.querySelector<HTMLElement>(`[data-screen="${lastScreen.current}"]`) : null;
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
    e.preventDefault();
    const items = [...(panel.current?.querySelectorAll<HTMLButtonElement>("[data-screen]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length]?.focus();
  };

  if (screen === "home") {
    return (
      <>
        <div aria-hidden="true" className="menu-home-scrim pointer-events-none absolute inset-0" />
        <section
          ref={panel}
          key="home"
          tabIndex={-1}
          aria-label="Menu utama"
          onKeyDown={moveFocus}
          className="absolute inset-0 flex flex-col justify-between px-[max(clamp(1.25rem,4vw,3.5rem),env(safe-area-inset-left))] py-[max(clamp(0.85rem,3vh,1.75rem),env(safe-area-inset-top))] outline-none"
        >
          {/* Bar atas: brand di kiri, pill status di kanan */}
          <header className="flex shrink-0 items-center justify-between gap-4">
            <h1 className="wide text-xl font-extrabold tracking-tight sm:text-2xl short:text-lg">
              Balap<span className="text-lime"> GP</span>
            </h1>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <StatusPill dotColor={rider.main} label={`${classLabel(setup.classId)} · #${rider.number} ${rider.name}`} onClick={() => open("timeattack")} />
              <StatusPill dotClass="bg-paper" label={track.name} onClick={() => open("timeattack")} />
              <StatusPill
                dotClass={muted ? "bg-mute" : "bg-gain"}
                label={muted ? "Suara Mati" : "Suara Nyala"}
                onClick={onToggleMute}
              />
            </div>
          </header>

          {/* Grid bento 3 kolom sesuai tata letak */}
          <nav
            aria-label="Mode permainan"
            className="mx-auto my-auto flex min-h-0 w-full max-w-[70rem] flex-1 items-center justify-center py-4 short:py-2"
          >
            <div className="grid h-[clamp(20rem,56vh,29rem)] w-full grid-cols-[0.95fr_1.22fr_1.25fr] gap-3.5 sm:gap-4 short:h-full short:gap-2.5">
              {/* Quick Race: MotoGP melawan 5 AI; Moto3 solo. */}
              <button
                type="button"
                data-screen="quickrace"
                onClick={() => open("quickrace")}
                className="group flex h-full min-h-0 flex-col justify-between rounded-2xl bg-paper p-5 text-left text-ink outline-none transition hover:bg-white active:scale-[0.995] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper sm:rounded-3xl sm:p-6 short:p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="tnum inline-flex items-center rounded-full bg-ink px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-paper short:px-2 short:py-0.5 short:text-[10px]">
                    {solo ? "Moto3 · Solo" : `MotoGP · 5 AI · ${race.difficulty}%`}
                  </span>
                  <Flag className="size-5 shrink-0 text-ink/60 short:size-4" strokeWidth={2.2} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="tnum truncate text-xs font-bold text-ink/65 sm:text-sm short:text-[11px]">
                    {solo ? `${race.laps} lap · start P1` : `${difficultyLevel(race.difficulty).name} · ${race.laps} lap · start P${race.gridPos}`}
                  </p>
                  <div className="mt-2 flex items-end justify-between gap-3 short:mt-1">
                    <div>
                      <span className="wide block text-2xl font-extrabold leading-none tracking-tight sm:text-[1.7rem] short:text-base">
                        Quick Race
                      </span>
                      <span className="mt-1.5 block text-sm font-medium text-ink/65 short:hidden">
                        {solo ? "Balapan solo bersama Veda." : "Balapan dari grid melawan AI."}
                      </span>
                    </div>
                    <ArrowRight
                      className="size-5 shrink-0 text-ink/70 transition-transform group-hover:translate-x-0.5 short:size-4"
                      strokeWidth={2.25}
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </button>

              {/* Kolom 2: Time Attack (Kartu utama aktif) */}
              <button
                type="button"
                data-screen="timeattack"
                onClick={() => open("timeattack")}
                className="group flex h-full min-h-0 flex-col justify-between rounded-2xl bg-hot p-5 text-left text-paper outline-none transition hover:brightness-110 active:scale-[0.995] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper sm:rounded-3xl sm:p-6 short:p-3.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="inline-flex items-center rounded-full bg-paper px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-ink short:px-2 short:py-0.5 short:text-[10px]">
                    Mode Aktif
                  </span>
                  <svg
                    viewBox={track.viewBox}
                    className="h-11 w-16 shrink-0 text-paper/35 transition-colors group-hover:text-paper/55 short:h-7 short:w-11"
                    aria-hidden="true"
                  >
                    <path
                      d={track.path}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={3}
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                </div>

                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-paper/80 sm:text-sm short:text-[11px]">
                    {classLabel(setup.classId)} · #{rider.number} {rider.name} · {track.name}
                  </p>
                  {record !== null && (
                    <p className="tnum mt-0.5 text-xs font-extrabold text-paper/70 short:hidden">
                      Rekor {formatTime(record)}
                    </p>
                  )}
                  <div className="mt-2 flex items-end justify-between gap-3 short:mt-1">
                    <div>
                      <span className="wide block text-2xl font-extrabold leading-none tracking-tight sm:text-[2.1rem] short:text-lg">
                        Time Attack
                      </span>
                      <span className="mt-1.5 block text-sm font-semibold text-paper/80 short:mt-0.5 short:text-xs">
                        Pilih rider &amp; sirkuit
                      </span>
                    </div>
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-paper text-ink transition-transform group-hover:translate-x-0.5 short:size-8">
                      <ArrowRight className="size-5 short:size-4" strokeWidth={2.35} aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </button>

              {/* Kolom 3: Multiplayer (atas) + Settings (bawah) */}
              <div className="grid h-full min-h-0 grid-rows-2 gap-3.5 sm:gap-4 short:gap-2.5">
                <button
                  type="button"
                  disabled
                  aria-label="Multiplayer — Coming soon"
                  className="flex h-full min-h-0 cursor-not-allowed flex-col justify-between rounded-2xl bg-[#d3d5da] p-5 text-left text-ink/80 sm:rounded-3xl short:p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center rounded-full bg-ink/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-ink/65 short:text-[10px]">
                      Coming soon
                    </span>
                    <Users className="size-5 shrink-0 text-ink/35 short:size-4" strokeWidth={2} aria-hidden="true" />
                  </div>
                  <div>
                    <span className="wide block text-xl font-extrabold leading-tight tracking-tight text-ink/75 sm:text-2xl short:text-base">
                      Multiplayer
                    </span>
                    <span className="mt-1 block text-xs font-medium text-ink/55 sm:text-sm short:hidden">
                      Tantang pemain lain secara online.
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  data-screen="settings"
                  onClick={() => open("settings")}
                  className="group flex h-full min-h-0 flex-col justify-between rounded-2xl bg-paper p-5 text-left text-ink outline-none transition hover:bg-white active:scale-[0.995] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper sm:rounded-3xl short:p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center rounded-full bg-ink/8 px-2.5 py-0.5 text-[11px] font-bold text-ink/70 short:text-[10px]">
                      {auto ? "Otomatis" : "Manual"} · {muted ? "Suara Mati" : "Suara Nyala"}
                    </span>
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink/8 text-ink transition-colors group-hover:bg-ink group-hover:text-paper short:size-6">
                      <SlidersHorizontal className="size-4 short:size-3.5" strokeWidth={2.2} aria-hidden="true" />
                    </span>
                  </div>
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <span className="wide block text-xl font-extrabold leading-tight tracking-tight sm:text-2xl short:text-base">
                        Settings
                      </span>
                      <span className="mt-1 block text-xs font-medium text-ink/65 sm:text-sm short:hidden">
                        Transmisi, suara, layar penuh &amp; kontrol.
                      </span>
                    </div>
                    <ArrowRight
                      className="size-5 shrink-0 text-ink/70 transition-transform group-hover:translate-x-0.5 short:size-4"
                      strokeWidth={2.25}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              </div>
            </div>
          </nav>

          {/* Bar bawah: 2 pill kecil di kiri sesuai tata letak */}
          <footer className="flex shrink-0 items-center justify-between gap-4">
            <div className="flex items-center gap-2 [@media(pointer:coarse)]:hidden">
              <StatusPill dotClass="bg-lime" label="← → Navigasi" />
              <StatusPill dotClass="bg-paper/70" label="Enter Buka" />
            </div>
            <div className="hidden items-center gap-2 [@media(pointer:coarse)]:flex">
              <StatusPill dotClass="bg-lime" label={solo ? "Moto3 · 1 Rider" : "MotoGP · 6 Rider"} />
              <StatusPill dotClass="bg-paper/70" label="3 Sirkuit" />
            </div>
            {record !== null && (
              <p className="tnum text-xs font-semibold text-mute">
                Rekor {classLabel(setup.classId)} · {track.name}: <span className="text-paper">{formatTime(record)}</span>
              </p>
            )}
          </footer>
        </section>
      </>
    );
  }

  return (
    <>
      <div aria-hidden="true" className="menu-scrim pointer-events-none absolute inset-0" />
      <section
        ref={panel}
        key={screen}
        tabIndex={-1}
        className="menu-panel absolute inset-y-0 left-0 flex w-full max-w-[34rem] flex-col outline-none"
      >
        {screen === "timeattack" && (
          <>
            <ScreenHeader title="Time Attack" onBack={() => open("home")} />
            <TimeAttackSetup {...setup} />
          </>
        )}

        {screen === "quickrace" && (
          <>
            <ScreenHeader title="Quick Race" onBack={() => open("home")} />
            <TimeAttackSetup
              {...setup}
              onStart={onStartRace}
              startLabel="Ke grid start"
              extra={<RaceOptionsForm value={race} onChange={onRaceOptions} classId={setup.classId} />}
            />
          </>
        )}

        {screen === "settings" && (
          <>
            <ScreenHeader title="Settings" onBack={() => open("home")} />
            <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-4">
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
