import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Minimize2, RotateCw, Smartphone } from "lucide-react";
import { Game, type LapEvent, type Phase } from "./game/game.js";
import { formatTime } from "./game/lapTimer.js";
import { Hud, type HudHandle } from "./Hud";
import { ReplayOverlay, type ReplayOverlayHandle } from "./ReplayOverlay";
import { PhotoOverlay } from "./PhotoOverlay";
import { TouchControls } from "./TouchControls";
import "./replay.css";

const CONTROLS: [string[], string][] = [
  [["W", "↑"], "Gas"],
  [["S", "↓"], "Rem"],
  [["A", "←"], "Belok kiri"],
  [["D", "→"], "Belok kanan"],
  [["Spasi"], "Rem belakang"],
  [["Shift", "E"], "Naik gigi"],
  [["Ctrl", "Q"], "Turun gigi"],
  [["C"], "Ganti kamera"],
  [["J"], "Putar ke kiri"],
  [["K"], "Lihat belakang"],
  [["L"], "Putar ke kanan"],
  [["V"], "Replay TV"],
  [["R"], "Reset posisi"],
  [["M"], "Suara"],
  [["Esc"], "Jeda"],
];

const TRACKS: [string, string][] = [
  ["Tanjung Angin", "tanjung"],
  ["Samudra Raya", "samudra"],
  ["Sentul", "sentul"],
];

type Toast = { id: number; title: string; time?: string; tone: "hot" | "plain" };

function isMobileDevice() {
  if (typeof window === "undefined") return false;
  const touch = navigator.maxTouchPoints > 0 || "ontouchstart" in window;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  // Perangkat touch kecil tetap dikenali jika browser melaporkan pointer: fine.
  const phoneSize = Math.min(window.innerWidth, window.innerHeight) < 600;
  return coarse || (touch && phoneSize);
}

function isMobilePortrait() {
  return isMobileDevice() && window.innerHeight >= window.innerWidth;
}

/** Fullscreen tidak selalu diizinkan tanpa ketukan pengguna; kegagalan bukan error game. */
function requestGameFullscreen(): Promise<boolean> {
  if (document.fullscreenElement) return Promise.resolve(true);
  if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) return Promise.resolve(false);
  try {
    return document.documentElement.requestFullscreen().then(() => Boolean(document.fullscreenElement), () => false);
  } catch {
    return Promise.resolve(false);
  }
}

function LandscapeGate() {
  const gate = useRef<HTMLElement>(null);
  useEffect(() => gate.current?.focus(), []);
  return (
    <section
      ref={gate}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rotate-title"
      aria-describedby="rotate-description"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink px-[max(1.5rem,env(safe-area-inset-left))] py-[max(2rem,env(safe-area-inset-top))] text-center outline-none"
    >
      <div className="mx-auto max-w-sm">
        <div className="relative mx-auto mb-8 grid size-24 place-items-center rounded-3xl border border-paper/20 bg-paper/5 text-hot">
          <Smartphone className="size-12 rotate-90" strokeWidth={1.8} aria-hidden="true" />
          <RotateCw className="absolute -bottom-2 -right-2 size-8 rounded-full bg-hot p-1.5 text-ink" strokeWidth={2.5} aria-hidden="true" />
        </div>
        <p className="wide mb-3 text-xs font-extrabold uppercase tracking-[0.24em] text-hot">Time Attack · Mobile</p>
        <h1 id="rotate-title" className="wide text-[clamp(1.8rem,8vw,2.8rem)] font-extrabold leading-tight">
          Putar ke landscape
        </h1>
        <p id="rotate-description" className="mt-4 text-sm leading-relaxed text-mute">
          Game hanya bisa dibuka saat layar mendatar. Putar perangkat Anda; permainan akan terbuka otomatis.
        </p>
      </div>
    </section>
  );
}

function Button({
  children,
  onClick,
  primary,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        // lepas fokus supaya Spasi (rem belakang) tidak menekan tombol ini lagi
        e.currentTarget.blur();
        if (!disabled) onClick();
      }}
      className={
        "w-full px-5 py-3 text-left text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper " +
        (disabled
          ? "cursor-not-allowed bg-paper/5 text-mute/55"
          : primary
            ? "wide bg-hot text-ink hover:bg-paper"
            : "bg-paper/10 text-paper hover:bg-paper/20")
      }
    >
      {children}
    </button>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="game-panel absolute inset-y-0 left-0 flex w-full max-w-[29rem] flex-col overflow-y-auto bg-ink/92 px-6 py-8 sm:px-10">
      <div className="panel-content my-auto shrink-0">{children}</div>
    </div>
  );
}

function Controls() {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px]">
      {CONTROLS.map(([keys, label]) => (
        <div key={label} className="flex items-center justify-between gap-2">
          <dt className="text-mute">{label}</dt>
          <dd className="flex gap-1">
            {keys.map((k) => (
              <kbd key={k} className="key font-sans text-[12px]">
                {k}
              </kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Segmented<T extends string | boolean>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: [string, T][];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
      <legend className="float-left font-semibold">{label}</legend>
      <div className="flex flex-wrap justify-end">
        {options.map(([text, v]) => (
          <button
            key={text}
            type="button"
            aria-pressed={v === value}
            onClick={(e) => {
              e.currentTarget.blur();
              onChange(v);
            }}
            className={
              "px-4 py-2 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-paper " +
              (v === value ? "bg-paper text-ink" : "bg-paper/10 text-paper hover:bg-paper/20")
            }
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function FullscreenButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  const Icon = active ? Minimize2 : Maximize2;
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-11 w-full max-w-[15rem] items-center gap-2 border border-hot bg-hot/15 px-3 py-1.5 text-left text-paper shadow-[0_0_16px_rgb(255_61_20_/_0.18)] transition-colors hover:bg-hot hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
    >
      <Icon className="size-4 shrink-0 text-hot group-hover:text-ink" strokeWidth={2.5} aria-hidden="true" />
      <span className="flex flex-col">
        <span className="wide text-xs font-extrabold uppercase tracking-wide">{active ? "Keluar layar penuh" : "Layar penuh"}</span>
        <span className="text-[10px] font-medium leading-tight text-paper/75 group-hover:text-ink">{active ? "Kembali ke tampilan browser" : "Ketuk jika belum otomatis"}</span>
      </span>
    </button>
  );
}

function RacingGame({ blocked, onFullscreenGesture }: { blocked: boolean; onFullscreenGesture: (force?: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hud = useRef<HudHandle>(null);
  const replayOverlay = useRef<ReplayOverlayHandle>(null);
  const gameInstance = useRef<Game | null>(null);
  const toastTimer = useRef(0);
  const [game, setGame] = useState<Game | null>(null);
  const [phase, setPhase] = useState<Phase>("menu");
  const [auto, setAuto] = useState(true);
  const [muted, setMuted] = useState(false);
  const [trackId, setTrackId] = useState("tanjung");
  const [, setReplayRev] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [error, setError] = useState(false);
  const [fullscreenActive, setFullscreenActive] = useState(() => Boolean(document.fullscreenElement));

  useEffect(() => {
    const syncFullscreen = () => setFullscreenActive(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  // Game tetap hidup setelah pertama kali terbuka, termasuk bila perangkat
  // kembali portrait. Dispose hanya saat halaman benar-benar ditutup.
  useEffect(() => () => {
    window.clearTimeout(toastTimer.current);
    gameInstance.current?.dispose();
    gameInstance.current = null;
  }, []);

  useEffect(() => {
    if (blocked || gameInstance.current) return;
    let cancelled = false;
    let g: Game | null = null;
    const showToast = (title: string, time: string | undefined, tone: "hot" | "plain", ms: number) => {
      setToast({ id: performance.now(), title, time, tone });
      window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => setToast(null), ms);
    };
    const boot = async () => {
      // Tulisan di papan sponsor & livery digambar ke canvas, jadi font harus siap dulu.
      await document.fonts.load('900 expanded 40px "Archivo Variable"').catch(() => {});
      await new Promise((r) => setTimeout(r, 30));
      if (cancelled || isMobilePortrait() || !canvas.current) return;
      try {
        g = new Game(canvas.current, {
          onPhase: setPhase,
          onMute: setMuted,
          onReplayChange: () => setReplayRev((n) => n + 1),
          onReplayLocked: () => showToast("Selesaikan minimal 1 lap untuk membuka Replay TV", undefined, "plain", 2400),
          onHud: (x) => {
            hud.current?.update(x);
            replayOverlay.current?.update(x);
          },
          onLap: (e: LapEvent) => {
            const time = e.time === undefined ? undefined : formatTime(e.time);
            const title =
              e.type === "start" ? "Waktu berjalan" : e.record ? "Rekor baru" : e.best ? "Best lap" : `Lap ${(g?.timer.lap ?? 2) - 1} selesai`;
            showToast(title, time, e.best ? "hot" : "plain", e.type === "start" ? 1600 : 4200);
          },
        });
        gameInstance.current = g;
        if (location.hash === "#debug") (window as unknown as { game: Game }).game = g;
        setGame(g);
      } catch (err) {
        console.error(err);
        setError(true);
      }
    };
    void boot();
    return () => { cancelled = true; };
  }, [blocked]);

  useEffect(() => {
    if (!blocked || !game) return;
    game.input.clear();
    if (game.phase === "running") game.pause();
    else if (game.phase === "replay") game.setReplayPlaying(false);
  }, [blocked, game]);

  useEffect(() => game?.setAuto(auto), [game, auto]);

  const chooseTrack = (id: string) => {
    if (!game || id === game.trackId) return;
    game.setTrack(id);
    setTrackId(id);
    setReplayRev((n) => n + 1);
  };
  const begin = () => {
    // Klik mulai memberi user activation bila browser menolak fullscreen saat rotasi.
    onFullscreenGesture();
    setToast(null);
    game?.start();
  };
  const reset = () => {
    setToast(null);
    game?.restart();
  };

  // Enter = mulai / lanjutkan saat di menu atau jeda, kecuali fokus sedang di tombol lain.
  useEffect(() => {
    if (!game || blocked || (phase !== "menu" && phase !== "paused")) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Enter" || e.repeat || document.activeElement instanceof HTMLButtonElement) return;
      onFullscreenGesture();
      if (phase === "menu") game.start();
      else game.resume();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [game, phase, blocked, onFullscreenGesture]);

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else onFullscreenGesture(true);
  };

  const settings = (
    <div className="space-y-3">
      <Segmented label="Transmisi" options={[["Otomatis", true], ["Manual", false]]} value={auto} onChange={setAuto} />
      <Segmented label="Suara" options={[["Nyala", false], ["Mati", true]]} value={muted} onChange={(m) => game?.setMuted(m)} />
    </div>
  );
  const help = (
    <div className="panel-help mt-7 border-t border-paper/15 pt-5">
      <Controls />
      <p className="mt-4 text-[13px] leading-relaxed text-mute">
        Ctrl + W menutup tab di sebagian besar browser. Untuk turun gigi sambil gas, pakai Q.
      </p>
    </div>
  );
  const fullscreenButton = document.fullscreenEnabled && (
    <FullscreenButton active={fullscreenActive} onClick={fullscreen} />
  );

  const hasReplay = game?.hasReplay ?? false;

  return (
    <main className="fixed inset-0" inert={blocked} aria-hidden={blocked}>
      <canvas ref={canvas} className="block h-full w-full touch-none" aria-label="Game balap motor Time Attack" />

      {!game && !error && <div className="absolute inset-0 grid place-items-center bg-ink text-sm text-mute">Menyiapkan sirkuit…</div>}
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-ink p-8 text-center">
          <p className="max-w-sm leading-relaxed">
            Game tidak bisa dimulai karena WebGL 2 tidak aktif. Nyalakan akselerasi hardware di browser, lalu muat ulang halaman.
          </p>
        </div>
      )}

      {game && phase !== "menu" && !game.photo && (
        <Hud
          game={game}
          ref={hud}
          paused={phase === "paused"}
          replaying={phase === "replay"}
          hideReplayHud={game.replay.hideHud}
          hasReplay={hasReplay}
          onReset={() => {
            (document.activeElement as HTMLElement | null)?.blur();
            reset();
          }}
          onPause={() => {
            (document.activeElement as HTMLElement | null)?.blur();
            game.pause();
          }}
          onReplay={() => {
            (document.activeElement as HTMLElement | null)?.blur();
            setToast(null);
            game.enterReplay();
          }}
        />
      )}

      {game && phase === "replay" && (
        game.photo ? <PhotoOverlay game={game} photo={game.photo} ref={replayOverlay} /> :
          <ReplayOverlay game={game} ref={replayOverlay} />
      )}

      {game && <TouchControls game={game} active={phase === "running" && !blocked} />}

      {game && phase === "running" && !fullscreenActive && document.fullscreenEnabled && !toast && (
        <button
          type="button"
          onClick={fullscreen}
          className="pointer-events-auto absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-20 hidden -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-paper/60 bg-hot px-3 py-2 text-[11px] font-extrabold uppercase tracking-wide text-ink shadow-[0_4px_18px_rgb(0_0_0_/_0.5)] transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper [@media(pointer:coarse)]:flex"
          aria-label="Aktifkan layar penuh"
        >
          <Maximize2 className="size-4" strokeWidth={2.5} aria-hidden="true" />
          Layar penuh
        </button>
      )}

      {toast && phase === "running" && (
        <div className="hud pointer-events-none absolute inset-x-0 top-[12%] flex justify-center">
          <div
            key={toast.id}
            role="status"
            className={`toast flex items-baseline gap-[0.8em] px-[1.2em] py-[0.5em] ${toast.tone === "hot" ? "bg-hot text-ink" : "bg-ink/88 text-paper"}`}
          >
            <span className="text-[1.1em] font-bold">{toast.title}</span>
            {toast.time && <span className="wide tnum text-[1.6em] font-extrabold">{toast.time}</span>}
          </div>
        </div>
      )}

      {game && phase === "menu" && (
        <Panel>
          <h1 className="wide whitespace-nowrap text-[clamp(2.1rem,9vw,2.9rem)] font-extrabold leading-none tracking-tight">Time Attack</h1>
          <p className="mt-4 leading-relaxed text-paper/85">
            {game.track.name}, {(game.track.length / 1000).toFixed(2).replace(".", ",")} km dengan {game.track.corners.length} tikungan.{" "}
            <span className="whitespace-nowrap">Replay TV</span> dan Mode Foto terbuka setelah 1 lap.
          </p>
          {trackId === "sentul" && (
            <p className="mt-2 text-[11px] text-mute">
              Layout referensi:{" "}
              <a
                href="https://commons.wikimedia.org/wiki/File:Sental_International_Circuit.svg"
                target="_blank"
                rel="noreferrer"
                className="underline decoration-paper/30 underline-offset-2 hover:decoration-paper"
              >
                Will Pittenger
              </a>{" "}
              · CC BY-SA 3.0
            </p>
          )}
          {game.timer.record !== null && (
            <p className="mt-4 flex items-baseline gap-3">
              <span className="text-sm text-mute">Rekormu</span>
              <span className="wide tnum text-xl font-extrabold text-[#ff6a48]">{formatTime(game.timer.record)}</span>
            </p>
          )}
          <div className="mt-7">
            <Segmented label="Sirkuit" options={TRACKS} value={trackId} onChange={chooseTrack} />
          </div>
          <div className="mt-6 space-y-2">
            <Button primary onClick={begin}>
              Mulai balapan
            </Button>
            {fullscreenButton}
          </div>
          <div className="mt-7">{settings}</div>
          {help}
        </Panel>
      )}

      {game && phase === "paused" && (
        <Panel>
          <h2 className="wide text-4xl font-extrabold tracking-tight">Jeda</h2>
          <div className="mt-6 space-y-2">
            <Button primary onClick={() => {
              onFullscreenGesture();
              game.resume();
            }}>
              Lanjutkan
            </Button>
            {fullscreenButton}
            <Button
              disabled={!hasReplay}
              onClick={() => {
                setToast(null);
                game.enterReplay();
              }}
            >
              {hasReplay ? `Replay TV (${game.replay.laps.length} lap)` : "Replay TV (selesaikan minimal 1 lap)"}
            </Button>
            <Button onClick={reset}>Reset sesi</Button>
            <Button onClick={() => game.toMenu()}>Kembali ke menu</Button>
          </div>
          <div className="mt-7">{settings}</div>
          {help}
        </Panel>
      )}
    </main>
  );
}

export default function App() {
  const [blocked, setBlocked] = useState(isMobilePortrait);
  // Jangan buat WebGL sebelum landscape pertama kali; setelah itu game tetap
  // terpasang agar sesi tidak ter-reset ketika pengguna memutar layar kembali.
  const [hasLandscape, setHasLandscape] = useState(() => !isMobilePortrait());
  const wasPortrait = useRef(isMobilePortrait());
  const attemptedOnOpen = useRef(false);
  const fullscreenRetry = useRef(false);

  // Jika rotasi tidak memiliki user activation (umum di browser mobile), satu
  // ketukan pada Mulai/Lanjutkan atau tombol Layar penuh akan mencoba lagi.
  const onFullscreenGesture = useCallback((force = false) => {
    if (isMobilePortrait() || (!force && !fullscreenRetry.current)) return;
    fullscreenRetry.current = false;
    void requestGameFullscreen();
  }, []);

  useEffect(() => {
    let requesting = false;
    const tryAutoFullscreen = () => {
      if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen || document.fullscreenElement) return;
      fullscreenRetry.current = true;
      if (requesting) return;
      requesting = true;
      // Panggil langsung dari event orientasi/resize, bukan menunggu render React.
      void requestGameFullscreen().then((entered) => {
        requesting = false;
        if (entered) fullscreenRetry.current = false;
      });
    };
    const check = () => {
      const portrait = isMobilePortrait();
      setBlocked(portrait);
      if (!portrait) setHasLandscape(true);
      if (!portrait && isMobileDevice() && (wasPortrait.current || !attemptedOnOpen.current)) {
        attemptedOnOpen.current = true;
        tryAutoFullscreen();
      }
      wasPortrait.current = portrait;
    };
    check();
    window.addEventListener("resize", check);
    window.addEventListener("orientationchange", check);
    return () => {
      window.removeEventListener("resize", check);
      window.removeEventListener("orientationchange", check);
    };
  }, []);

  return (
    <>
      {hasLandscape && <RacingGame blocked={blocked} onFullscreenGesture={onFullscreenGesture} />}
      {blocked && <LandscapeGate />}
    </>
  );
}
