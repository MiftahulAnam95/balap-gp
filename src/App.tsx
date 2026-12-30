import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, RotateCw, Smartphone } from "lucide-react";
import { Game, type GameMode, type LapEvent, type Phase, type RaceEvent } from "./game/game.js";
import { createPhotoFullscreenRecovery } from "./photoFullscreenRecovery.js";
import { formatTime } from "./game/lapTimer.js";
import type { RacingClass } from "./game/classes.js";
import { Hud, type HudHandle } from "./Hud";
import { RaceResults } from "./RaceResults";
import { RaceReplayOverlay } from "./RaceReplayOverlay";
import { ReplayOverlay, type ReplayOverlayHandle } from "./ReplayOverlay";
import { PhotoOverlay } from "./PhotoOverlay";
import { TouchControls } from "./TouchControls";
import { MainMenu } from "./menu/MainMenu";
import { loadPrefs, savePrefs } from "./prefs";
import { Button, Controls, Panel, Segmented } from "./ui";
import "./replay.css";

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
          <RotateCw className="absolute -bottom-2 -right-2 size-8 rounded-full bg-hot p-1.5 text-paper" strokeWidth={2.5} aria-hidden="true" />
        </div>
        <p className="wide mb-3 text-xs font-extrabold uppercase tracking-[0.24em] text-hot">Balap GP</p>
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

function RacingGame({ blocked, onFullscreenGesture }: { blocked: boolean; onFullscreenGesture: (force?: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hud = useRef<HudHandle>(null);
  const replayOverlay = useRef<ReplayOverlayHandle>(null);
  const gameInstance = useRef<Game | null>(null);
  const toastTimer = useRef(0);
  const [game, setGame] = useState<Game | null>(null);
  const [phase, setPhase] = useState<Phase>("menu");
  const [prefs] = useState(loadPrefs);
  const [auto, setAuto] = useState(prefs.auto);
  const [muted, setMuted] = useState(prefs.muted);
  const [trackId, setTrackId] = useState(prefs.trackId);
  const [classId, setClassId] = useState<RacingClass>(prefs.classId);
  const [riderIds, setRiderIds] = useState(prefs.riderIds);
  const riderId = riderIds[classId];
  const [race, setRace] = useState(prefs.race);
  // Posisi finish pemain di Quick Race; selama terisi, panel hasil ditampilkan.
  const [finish, setFinish] = useState<number | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [, setReplayRev] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [error, setError] = useState(false);
  const [fullscreenActive, setFullscreenActive] = useState(() => Boolean(document.fullscreenElement));
  const photoFullscreenRecovery = useRef<ReturnType<typeof createPhotoFullscreenRecovery> | null>(null);
  if (!photoFullscreenRecovery.current) {
    photoFullscreenRecovery.current = createPhotoFullscreenRecovery({
      doc: document,
      requestFullscreen: requestGameFullscreen,
      isLandscape: () => !isMobilePortrait(),
    });
  }

  useEffect(() => {
    const syncFullscreen = () => {
      setFullscreenActive(Boolean(document.fullscreenElement));
      photoFullscreenRecovery.current?.onChange();
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    // Some Android download sheets hide the tab until the user dismisses them.
    document.addEventListener("visibilitychange", syncFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
      document.removeEventListener("visibilitychange", syncFullscreen);
      photoFullscreenRecovery.current?.cancel();
    };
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
          onReplayLocked: (mode: GameMode) =>
            showToast(
              mode === "race"
                ? game?.race?.player.finished
                  ? "Replay balapan sedang disiapkan…"
                  : "Selesaikan balapan untuk membuka Replay TV"
                : "Selesaikan minimal 1 lap untuk membuka Replay TV",
              undefined,
              "plain",
              2400,
            ),
          onRace: (e: RaceEvent) => {
            if (e.type === "finish") setFinish(e.position);
          },
          onHud: (x) => {
            hud.current?.update(x);
            replayOverlay.current?.update(x);
          },
          onLap: (e: LapEvent) => {
            const run = g?.race;
            if (run) {
              // Lap balapan dicatat Race (lap 1 sejak lampu padam); finish diumumkan panel hasil.
              if (e.type === "start" || run.player.finished) return;
              const lap = run.lapOf(run.player);
              showToast(lap === run.laps ? "Lap terakhir" : `Lap ${lap}/${run.laps}`, formatTime(run.player.lastLap), e.best ? "hot" : "plain", 3200);
              return;
            }
            const time = e.time === undefined ? undefined : formatTime(e.time);
            const title =
              e.type === "start" ? "Waktu berjalan" : e.record ? "Rekor baru" : e.best ? "Best lap" : `Lap ${(g?.timer.lap ?? 2) - 1} selesai`;
            showToast(title, time, e.best ? "hot" : "plain", e.type === "start" ? 1600 : 4200);
          },
        }, { trackId: prefs.trackId, classId: prefs.classId, riderId: prefs.riderIds[prefs.classId] });
        g.setMuted(prefs.muted);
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
  }, [blocked, prefs]);

  useEffect(() => {
    if (!blocked || !game) return;
    game.input.clear();
    if (game.phase === "running") game.pause();
    else if (game.phase === "replay") game.setReplayPlaying(false);
  }, [blocked, game]);

  useEffect(() => game?.setAuto(auto), [game, auto]);

  useEffect(() => savePrefs({ classId, riderIds, trackId, auto, muted, race }), [classId, riderIds, trackId, auto, muted, race]);

  // Membangun dunia 3D menahan main thread. Pilihan ditampilkan dulu, baru sirkuit dibangun.
  useEffect(() => {
    if (!game || game.trackId === trackId) return;
    setTrackLoading(true);
    const timer = window.setTimeout(() => {
      game.setTrack(trackId);
      setTrackLoading(false);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [game, trackId]);

  const chooseClass = (next: RacingClass) => {
    if (next === classId) return;
    setClassId(next);
    game?.setClass(next, riderIds[next]);
  };
  const chooseRider = (id: string) => {
    setRiderIds((current) => ({ ...current, [classId]: id }));
    game?.setRider(id);
  };
  const begin = () => {
    // Klik mulai memberi user activation bila browser menolak fullscreen saat rotasi.
    if (!game || game.trackId !== trackId) return;
    onFullscreenGesture();
    setToast(null);
    setFinish(null);
    game.start();
  };
  const beginRace = () => {
    if (!game || game.trackId !== trackId) return;
    onFullscreenGesture();
    setToast(null);
    setFinish(null);
    game.startRace(race);
  };
  const reset = () => {
    setToast(null);
    setFinish(null);
    game?.restart();
  };
  const toMenu = () => {
    setFinish(null);
    game?.toMenu();
  };

  // Enter = lanjutkan saat jeda, kecuali fokus sedang di tombol lain.
  useEffect(() => {
    if (!game || blocked || phase !== "paused") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Enter" || e.repeat || document.activeElement instanceof HTMLButtonElement) return;
      onFullscreenGesture();
      game.resume();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [game, phase, blocked, onFullscreenGesture]);

  const fullscreen = () => {
    // Tombol keluar adalah pilihan pemain: jangan otomatis masuk lagi setelahnya.
    photoFullscreenRecovery.current?.cancel();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else onFullscreenGesture(true);
  };

  const settings = (
    <div className="space-y-3">
      <Segmented label="Transmisi" options={[["Otomatis", true], ["Manual", false]]} value={auto} onChange={setAuto} />
      <Segmented label="Suara" options={[["Nyala", false], ["Mati", true]]} value={muted} onChange={(m) => game?.setMuted(m)} />
      {document.fullscreenEnabled && (
        <Segmented label="Layar penuh" options={[["Nyala", true], ["Mati", false]]} value={fullscreenActive} onChange={(on) => on !== fullscreenActive && fullscreen()} />
      )}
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
  const hasReplay = game?.hasReplay ?? false;

  return (
    <main className="fixed inset-0" inert={blocked} aria-hidden={blocked}>
      <canvas ref={canvas} className="block h-full w-full touch-none" aria-label="Game balap motor" />

      {!game && !error && <div className="absolute inset-0 grid place-items-center bg-ink text-sm text-mute">Menyiapkan game…</div>}
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-ink p-8 text-center">
          <p className="max-w-sm leading-relaxed">
            Game tidak bisa dimulai karena WebGL 2 tidak aktif. Nyalakan akselerasi hardware di browser, lalu muat ulang halaman.
          </p>
        </div>
      )}

      {/* Layar hasil menutupi seluruh layar, jadi HUD balapan disembunyikan selama tampil. */}
      {game && phase !== "menu" && !game.photo && !(phase === "running" && finish !== null) && (
        <Hud
          game={game}
          ref={hud}
          mode={game.mode}
          paused={phase === "paused" || finish !== null}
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
        game.photo ? <PhotoOverlay
          game={game}
          photo={game.photo}
          ref={replayOverlay}
          fullscreenAvailable={document.fullscreenEnabled}
          fullscreenActive={fullscreenActive}
          onToggleFullscreen={fullscreen}
          onPhotoDownload={() => photoFullscreenRecovery.current?.markDownload()}
        /> :
          game.replay.isRaceReplay ? <RaceReplayOverlay game={game} ref={replayOverlay} /> :
            <ReplayOverlay game={game} ref={replayOverlay} />
      )}

      {game && <TouchControls game={game} active={phase === "running" && !blocked && finish === null} />}

      {game && phase === "running" && !fullscreenActive && document.fullscreenEnabled && !toast && finish === null && (
        <button
          type="button"
          onClick={fullscreen}
          className="pointer-events-auto absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-20 hidden -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-paper/20 bg-hot px-3 py-2 text-[11px] font-extrabold uppercase tracking-wide text-paper shadow-[0_4px_18px_rgb(0_0_0_/_0.5)] transition-colors hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper [@media(pointer:coarse)]:flex"
          aria-label="Aktifkan layar penuh"
        >
          <Maximize2 className="size-4" strokeWidth={2.5} aria-hidden="true" />
          Layar penuh
        </button>
      )}

      {toast && phase === "running" && finish === null && (
        <div className="hud pointer-events-none absolute inset-x-0 top-[12%] flex justify-center">
          <div
            key={toast.id}
            role="status"
            className={`toast flex items-baseline gap-[0.8em] px-[1.2em] py-[0.5em] ${toast.tone === "hot" ? "bg-hot text-paper" : "bg-ink/88 text-paper"}`}
          >
            <span className="text-[1.1em] font-bold">{toast.title}</span>
            {toast.time && <span className="wide tnum text-[1.6em] font-extrabold">{toast.time}</span>}
          </div>
        </div>
      )}

      {game && phase === "running" && finish !== null && game.race && (
        <RaceResults game={game} onRestart={reset} onMenu={toMenu} />
      )}

      {game && phase === "menu" && (
        <MainMenu
          classId={classId}
          onClass={chooseClass}
          riderId={riderId}
          onRider={chooseRider}
          trackId={trackId}
          onTrack={setTrackId}
          trackLoading={trackLoading}
          onStart={begin}
          race={race}
          onRaceOptions={setRace}
          onStartRace={beginRace}
          active={!blocked}
          muted={muted}
          onToggleMute={() => game.setMuted(!muted)}
          fullscreenAvailable={document.fullscreenEnabled}
          fullscreenActive={fullscreenActive}
          onToggleFullscreen={fullscreen}
          settings={settings}
        />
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
            {game.race ? (
              <Button
                disabled={!hasReplay}
                onClick={() => {
                  setToast(null);
                  game.enterReplay();
                }}
              >
                {hasReplay ? "Replay balapan" : "Replay tersedia setelah finish"}
              </Button>
            ) : (
              <Button
                disabled={!hasReplay}
                onClick={() => {
                  setToast(null);
                  game.enterReplay();
                }}
              >
                {hasReplay ? `Replay TV (${game.replay.laps.length} lap)` : "Replay TV (selesaikan minimal 1 lap)"}
              </Button>
            )}
            <Button onClick={reset}>{game.race ? "Ulangi balapan" : "Reset sesi"}</Button>
            <Button onClick={toMenu}>Kembali ke menu</Button>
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
