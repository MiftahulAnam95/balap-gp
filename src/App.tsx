import { useEffect, useRef, useState, type ReactNode } from "react";
import { RotateCw, X } from "lucide-react";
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
];

type Toast = { id: number; title: string; time?: string; tone: "hot" | "plain" };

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
    <fieldset className="flex items-center justify-between gap-4 text-sm">
      <legend className="float-left font-semibold">{label}</legend>
      <div className="flex">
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

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hud = useRef<HudHandle>(null);
  const replayOverlay = useRef<ReplayOverlayHandle>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [phase, setPhase] = useState<Phase>("menu");
  const [auto, setAuto] = useState(true);
  const [muted, setMuted] = useState(false);
  const [trackId, setTrackId] = useState("tanjung");
  const [, setReplayRev] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [error, setError] = useState(false);
  const [portraitWarn, setPortraitWarn] = useState(false);
  const [portraitDismissed, setPortraitDismissed] = useState(false);

  // Tips opsional: landscape lebih nyaman, tetapi vertikal tetap bisa dimainkan.
  useEffect(() => {
    const check = () => {
      const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
      const touch = navigator.maxTouchPoints > 0 || "ontouchstart" in window;
      setPortraitWarn(coarse && touch && window.innerHeight > window.innerWidth);
    };
    check();
    window.addEventListener("resize", check);
    window.addEventListener("orientationchange", check);
    return () => {
      window.removeEventListener("resize", check);
      window.removeEventListener("orientationchange", check);
    };
  }, []);

  useEffect(() => {
    let g: Game | null = null;
    let cancelled = false;
    let timer = 0;
    const showToast = (title: string, time: string | undefined, tone: "hot" | "plain", ms: number) => {
      setToast({ id: performance.now(), title, time, tone });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setToast(null), ms);
    };
    const boot = async () => {
      // tulisan di papan sponsor & livery digambar ke canvas, jadi font harus siap dulu
      await document.fonts.load('900 expanded 40px "Archivo Variable"').catch(() => {});
      await new Promise((r) => setTimeout(r, 30));
      if (cancelled || !canvas.current) return;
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
        if (location.hash === "#debug") (window as unknown as { game: Game }).game = g;
        setGame(g);
      } catch (err) {
        console.error(err);
        setError(true);
      }
    };
    boot();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      g?.dispose();
    };
  }, []);

  useEffect(() => game?.setAuto(auto), [game, auto]);

  const chooseTrack = (id: string) => {
    if (!game || id === game.trackId) return;
    game.setTrack(id);
    setTrackId(id);
    setReplayRev((n) => n + 1);
  };
  const begin = () => {
    setToast(null);
    game?.start();
  };
  const reset = () => {
    setToast(null);
    game?.restart();
  };

  // Enter = mulai / lanjutkan saat di menu atau jeda, kecuali fokus sedang di tombol lain.
  useEffect(() => {
    if (!game || (phase !== "menu" && phase !== "paused")) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Enter" || e.repeat || document.activeElement instanceof HTMLButtonElement) return;
      if (phase === "menu") game.start();
      else game.resume();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [game, phase]);

  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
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
        <span>Ctrl + W menutup tab di sebagian besar browser. Untuk turun gigi sambil gas, pakai Q</span>
        {document.fullscreenEnabled && (
          <>
            <span> atau main di </span>
            <button type="button" onClick={fullscreen} className="font-semibold text-paper underline underline-offset-4 hover:text-hot">
              layar penuh
            </button>
          </>
        )}
        <span>.</span>
      </p>
    </div>
  );

  const hasReplay = game?.hasReplay ?? false;

  return (
    <main className="fixed inset-0">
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

      {game && <TouchControls game={game} active={phase === "running"} />}

      {portraitWarn && !portraitDismissed && phase === "running" && (
        <div className="pointer-events-none absolute inset-x-0 top-[7.5rem] z-40 flex justify-center p-2">
          <div className="pointer-events-auto flex items-center gap-2 bg-ink/85 py-2 pl-4 pr-2 text-[13px] font-bold text-paper">
            <RotateCw className="size-4 shrink-0" />
            <span>Landscape lebih nyaman — vertikal tetap bisa dimainkan</span>
            <button
              type="button"
              aria-label="Tutup tips"
              onClick={(e) => {
                e.currentTarget.blur();
                setPortraitDismissed(true);
              }}
              className="ml-1 flex size-6 shrink-0 items-center justify-center text-mute transition-colors hover:text-paper"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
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
          {game.timer.record !== null && (
            <p className="mt-4 flex items-baseline gap-3">
              <span className="text-sm text-mute">Rekormu</span>
              <span className="wide tnum text-xl font-extrabold text-[#ff6a48]">{formatTime(game.timer.record)}</span>
            </p>
          )}
          <div className="mt-7">
            <Segmented label="Sirkuit" options={TRACKS} value={trackId} onChange={chooseTrack} />
          </div>
          <div className="mt-6">
            <Button primary onClick={begin}>
              Mulai balapan
            </Button>
          </div>
          <p className="mt-3 hidden text-sm text-[#ff6a48] portrait:[@media(pointer:coarse)]:block">
            Tips: putar ke landscape untuk tampilan lebih lebar — vertikal tetap bisa dimainkan.
          </p>
          <div className="mt-7">{settings}</div>
          {help}
        </Panel>
      )}

      {game && phase === "paused" && (
        <Panel>
          <h2 className="wide text-4xl font-extrabold tracking-tight">Jeda</h2>
          <div className="mt-6 space-y-2">
            <Button primary onClick={() => game.resume()}>
              Lanjutkan
            </Button>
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
