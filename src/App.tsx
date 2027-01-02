import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, RotateCw, Smartphone } from "lucide-react";
import { Game, type GameMode, type LapEvent, type Phase, type RaceEvent } from "./game/game.js";
import { createPhotoFullscreenRecovery } from "./photoFullscreenRecovery.js";
import { activeFullscreenElement, appProvidesFullscreen, canUseFullscreen, exitGameFullscreen, isIOSDevice, needsMobileFullscreen, requestGameFullscreen } from "./mobileFullscreen.js";
import { formatTime } from "./game/lapTimer.js";
import { classLabel, type RacingClass } from "./game/classes.js";
import { raceModeLabel, raceSessionLabel, type RaceCondition } from "./game/raceConditions.js";
import { Hud, type HudHandle } from "./Hud";
import { RaceResults } from "./RaceResults";
import { RaceReplayOverlay } from "./RaceReplayOverlay";
import { ReplayOverlay, type ReplayOverlayHandle } from "./ReplayOverlay";
import { PhotoOverlay } from "./PhotoOverlay";
import { FullscreenButton } from "./FullscreenButton";
import { FullscreenHelp } from "./FullscreenHelp";
import { TouchControls, useTouchDevice } from "./TouchControls";
import { MainMenu } from "./menu/MainMenu";
import { LaunchGate } from "./menu/LaunchGate";
import { BrandWordmark } from "./menu/ui";
import { findRider } from "./game/riders.js";
import { trackPreview } from "./game/trackPreview.js";
import { createMenuAssetGate, type MenuAssetStatus } from "./game/menuAssetGate.js";
import { loadPrefs, savePrefs, type GraphicsPreset, type ControlMode } from "./prefs";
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
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0c0f15] px-[max(1.5rem,env(safe-area-inset-left))] py-[max(2rem,env(safe-area-inset-top))] text-center outline-none"
      style={{ backgroundImage: "radial-gradient(65% 55% at 50% 0%, rgb(255 69 30 / 0.16), transparent 70%)" }}
    >
      <div className="mx-auto flex w-full max-w-sm flex-col items-center rounded-[22px] border border-paper/15 bg-[#141923]/90 p-7 shadow-2xl">
        <BrandWordmark compact />
        <div className="relative mt-7 mb-6 grid size-24 place-items-center rounded-[20px] border border-paper/20 bg-paper/5 text-hot">
          <Smartphone className="size-12 rotate-90" strokeWidth={1.8} aria-hidden="true" />
          <RotateCw className="absolute -bottom-2 -right-2 size-8 rounded-full bg-hot p-1.5 text-paper" strokeWidth={2.5} aria-hidden="true" />
        </div>
        <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.22em] text-hot">ORIENTASI PERANGKAT</p>
        <h1 id="rotate-title" className="wide text-[clamp(1.65rem,7vw,2.25rem)] font-extrabold leading-tight">
          Putar ke landscape
        </h1>
        <p id="rotate-description" className="mt-3 text-[13px] leading-relaxed text-mute">
          GPART Racing dimainkan dalam orientasi mendatar. Putar perangkat Anda untuk melanjutkan.
        </p>
      </div>
    </section>
  );
}

function FullscreenGate({ failed, onEnter, onContinue, onMenu }: {
  failed: boolean;
  onEnter: () => void;
  onContinue: () => void;
  onMenu: () => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  return (
    <section role="dialog" aria-modal="true" aria-labelledby="fullscreen-title" aria-describedby="fullscreen-description"
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-[#0c0f15]/95 px-[max(1rem,env(safe-area-inset-left))] py-[max(0.75rem,env(safe-area-inset-top))] text-center"
      style={{ backgroundImage: "radial-gradient(65% 85% at 50% 0%, rgb(255 69 30 / 0.17), transparent 75%)" }}>
      <div className="mx-auto my-auto flex w-full max-w-sm flex-col items-center rounded-2xl border border-paper/20 bg-[#141923]/95 px-5 py-4 shadow-2xl">
        <BrandWordmark compact />
        <div className="my-3 grid size-12 place-items-center rounded-xl border border-hot/50 bg-hot/15 text-hot">
          <Maximize2 size={25} strokeWidth={2} aria-hidden="true" />
        </div>
        <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-hot">MOBILE LANDSCAPE</p>
        <h1 id="fullscreen-title" className="wide mt-1 text-[clamp(1.2rem,4vh,1.8rem)] font-extrabold">Aktifkan layar penuh</h1>
        <p id="fullscreen-description" className="mt-1.5 text-xs leading-relaxed text-mute">
          Layar penuh diperlukan agar kontrol dan lintasan terlihat nyaman saat bermain.
        </p>
        {failed && <p role="alert" className="mt-2 text-xs text-paper/75">Browser menolak permintaan. Coba ketuk lagi atau lanjutkan bermain dalam tab biasa.</p>}
        <button ref={first} type="button" onClick={onEnter}
          className="mt-4 min-h-11 w-full rounded-xl bg-hot px-4 text-sm font-extrabold text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper">
          Masuk layar penuh
        </button>
        <button type="button" onClick={onContinue}
          className="mt-2 min-h-10 w-full rounded-xl border border-paper/20 px-4 text-xs font-bold text-paper/80 focus-visible:outline-2 focus-visible:outline-paper">
          Lanjutkan tanpa layar penuh
        </button>
        <button type="button" onClick={onMenu} className="mt-2 min-h-9 px-4 text-xs font-semibold text-mute underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-paper">
          Kembali ke menu
        </button>
      </div>
    </section>
  );
}

function RacingGame({ blocked, onFullscreenGesture, onFullscreenExit }: {
  blocked: boolean;
  onFullscreenGesture: (force?: boolean) => Promise<boolean>;
  onFullscreenExit: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const isTouch = useTouchDevice();
  const hud = useRef<HudHandle>(null);
  const replayOverlay = useRef<ReplayOverlayHandle>(null);
  const gameInstance = useRef<Game | null>(null);
  const toastTimer = useRef(0);
  const [game, setGame] = useState<Game | null>(null);
  const [phase, setPhase] = useState<Phase>("menu");
  const [prefs] = useState(() => loadPrefs(isMobileDevice()));
  const [auto, setAuto] = useState(prefs.auto);
  const [muted, setMuted] = useState(prefs.muted);
  const [trajectoryAssist, setTrajectoryAssist] = useState(prefs.trajectoryAssist);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsPreset>(prefs.graphicsQuality);
  const [controlMode, setControlMode] = useState<ControlMode>(prefs.controlMode);
  const [trackId, setTrackId] = useState(prefs.trackId);
  const [classId, setClassId] = useState<RacingClass>(prefs.classId);
  const [riderIds, setRiderIds] = useState(prefs.riderIds);
  const riderId = riderIds[classId];
  const [race, setRace] = useState(prefs.race);
  // Kondisi dipilih di bagian sirkuit masing-masing mode, bukan kartu di menu utama.
  const [condition, setCondition] = useState<RaceCondition>("day");
  const [timeCondition, setTimeCondition] = useState<RaceCondition>("day");
  // Posisi finish pemain di Quick Race; selama terisi, panel hasil ditampilkan.
  const [finish, setFinish] = useState<number | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [assetStatus, setAssetStatus] = useState<MenuAssetStatus>({ key: null, state: "loading", error: null });
  const [assetGate] = useState(() => createMenuAssetGate(setAssetStatus));
  const assetKey = `${classId}:${riderId}`;
  // Jangan pernah menampilkan status siap dari pilihan lama selama React sedang
  // menggambar pilihan baru; guard mulai di bawah juga memakai key yang sama.
  const selectedAssets: MenuAssetStatus = assetStatus.key === assetKey
    ? assetStatus : { key: assetKey, state: "loading", error: null };
  const watchAssets = useCallback((selectedGame: Game, selectedClass: RacingClass, selectedRider: string) => {
    void assetGate.watch(selectedGame.bike, `${selectedClass}:${selectedRider}`, findRider(selectedRider, selectedClass).name);
  }, [assetGate]);
  const [, setReplayRev] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [error, setError] = useState(false);
  const [launch, setLaunch] = useState<{
    kind: "time" | "race"; condition: RaceCondition; progress: number;
    loaded: number; total: number; closing: boolean; error: string | null;
  } | null>(null);
  const launchToken = useRef(0);
  const raceRef = useRef(race);
  raceRef.current = race;
  const [fullscreenActive, setFullscreenActive] = useState(() => Boolean(activeFullscreenElement(document)));
  const [fullscreenError, setFullscreenError] = useState(false);
  const [fullscreenHelp, setFullscreenHelp] = useState<"unsupported" | "installed" | "rejected" | null>(null);
  // Pemain dapat memilih lanjut tanpa layar penuh, termasuk setelah keluar manual.
  const [allowWindowed, setAllowWindowed] = useState(false);
  const interrupted = useRef<"running" | "replay" | null>(null);
  const helpRestore = useRef<"running" | "replay" | null>(null);
  const wasApiFullscreen = useRef(Boolean(activeFullscreenElement(document)));
  // Android standalone bukan fullscreen: bilah status/navigasi masih terlihat.
  // Hanya mode aplikasi yang benar-benar fullscreen (atau fallback iOS) boleh
  // melewati permintaan Fullscreen API. Prioritaskan elemen API saat keduanya aktif.
  const installed = !fullscreenActive && appProvidesFullscreen(window);
  const immersive = fullscreenActive || installed;
  const fullscreenAvailable = canUseFullscreen(document) && !installed;
  const fullscreenGateVisible = Boolean(game) && !blocked && needsMobileFullscreen({
    mobile: isMobileDevice(), landscape: window.innerWidth > window.innerHeight,
    immersive, available: fullscreenAvailable, phase, photo: Boolean(game?.photo), results: finish !== null, bypass: allowWindowed,
  });
  const photoFullscreenRecovery = useRef<ReturnType<typeof createPhotoFullscreenRecovery> | null>(null);
  if (!photoFullscreenRecovery.current) {
    photoFullscreenRecovery.current = createPhotoFullscreenRecovery({
      doc: document,
      requestFullscreen: () => requestGameFullscreen(document),
      isLandscape: () => !isMobilePortrait(),
    });
  }

  useEffect(() => {
    const syncFullscreen = () => {
      const active = Boolean(activeFullscreenElement(document));
      // Android/Chrome bisa meninggalkan fullscreen lewat navigasi sistem;
      // Game.onFs lalu menjeda balapan. Ingat bahwa pemain sedang berkendara
      // agar tombol di gate melanjutkannya setelah fullscreen berhasil masuk.
      if (wasApiFullscreen.current && !active && !document.hidden && isMobileDevice() && !isMobilePortrait()) {
        const current = gameInstance.current;
        if (current?.phase === "running") interrupted.current = "running";
        else if (current?.phase === "replay" && current.replay.playing && !current.photo) interrupted.current = "replay";
      }
      wasApiFullscreen.current = active;
      setFullscreenActive(active);
      photoFullscreenRecovery.current?.onChange();
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    document.addEventListener("webkitfullscreenchange", syncFullscreen);
    // Some Android download sheets hide the tab until the user dismisses them.
    document.addEventListener("visibilitychange", syncFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
      document.removeEventListener("webkitfullscreenchange", syncFullscreen);
      document.removeEventListener("visibilitychange", syncFullscreen);
      photoFullscreenRecovery.current?.cancel();
    };
  }, []);

  // Game tetap hidup setelah pertama kali terbuka, termasuk bila perangkat
  // kembali portrait. Dispose hanya saat halaman benar-benar ditutup.
  useEffect(() => () => {
    ++launchToken.current;
    assetGate.invalidate();
    window.clearTimeout(toastTimer.current);
    gameInstance.current?.dispose();
    gameInstance.current = null;
  }, [assetGate]);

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
      await document.fonts.load('800 40px "Plus Jakarta Sans Variable"').catch(() => {});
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
        }, { trackId: prefs.trackId, classId: prefs.classId, riderId: prefs.riderIds[prefs.classId],
          graphicsQuality: prefs.graphicsQuality, trajectoryAssist: prefs.trajectoryAssist });
        g.setMuted(prefs.muted);
        gameInstance.current = g;
        if (location.hash === "#debug") (window as unknown as { game: Game }).game = g;
        watchAssets(g, prefs.classId, prefs.riderIds[prefs.classId]);
        setGame(g);
      } catch (err) {
        console.error(err);
        setError(true);
      }
    };
    void boot();
    return () => { cancelled = true; };
  }, [blocked, prefs, watchAssets]);

  useEffect(() => {
    if (!blocked || !game) return;
    game.input.clear();
    if (game.phase === "running") game.pause();
    else if (game.phase === "replay") game.setReplayPlaying(false);
  }, [blocked, game]);

  // Selama gate terbuka fisika/replay tidak boleh berjalan di belakang dialog.
  // Masuk fullscreen dari tombol gate nanti memulihkan hanya sesi yang tadi aktif,
  // bukan sesi yang memang dijeda manual oleh pemain.
  useEffect(() => {
    if (!game || !fullscreenGateVisible) return;
    game.input.clear();
    if (phase === "running") {
      interrupted.current = "running";
      game.pause();
    } else if (phase === "replay" && game.replay.playing) {
      interrupted.current = "replay";
      game.setReplayPlaying(false);
    }
  }, [game, fullscreenGateVisible, phase]);

  useEffect(() => {
    if (!game) return;
    if (phase === "menu" || (phase === "running" && finish !== null)) {
      interrupted.current = null;
      if (phase === "menu") {
        // Pilihan "tanpa layar penuh" berlaku lintas sesi hingga tombol diminta
        // lagi; jangan mengaktifkan gate diam-diam saat kembali ke menu.
        setFullscreenError(false);
      }
      return;
    }
    if (blocked || !immersive || !interrupted.current) return;
    const restore = interrupted.current;
    interrupted.current = null;
    if (restore === "running" && phase === "paused") game.resume();
    else if (restore === "replay" && phase === "replay") game.setReplayPlaying(true);
  }, [game, phase, blocked, immersive, finish]);

  useEffect(() => game?.setAuto(auto), [game, auto]);
  useEffect(() => game?.setTrajectoryAssist(trajectoryAssist), [game, trajectoryAssist]);
  useEffect(() => game?.setGraphicsQuality(graphicsQuality), [game, graphicsQuality]);

  useEffect(() => savePrefs({ classId, riderIds, trackId, auto, muted, race,
    trajectoryAssist, graphicsQuality, controlMode }),
  [classId, riderIds, trackId, auto, muted, race, trajectoryAssist, graphicsQuality, controlMode]);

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
    if (game) {
      game.setClass(next, riderIds[next]);
      watchAssets(game, next, riderIds[next]);
    }
  };
  const chooseRider = (id: string) => {
    setRiderIds((current) => ({ ...current, [classId]: id }));
    if (game) {
      game.setRider(id);
      watchAssets(game, classId, id);
    }
  };
  const retryAssets = () => {
    if (!game || game.phase !== "menu") return;
    game.setRider(riderId); // BikeModel memulai ulang permintaan yang gagal.
    watchAssets(game, classId, riderId);
  };
  const startLaunch = (kind: "time" | "race", selected: RaceCondition) => {
    if (!game) return;
    // AudioContext perlu user activation dari ketukan Mulai/Coba lagi.
    game.primeAudio();
    onFullscreenGesture();
    setToast(null);
    setFinish(null);
    const token = ++launchToken.current;
    setLaunch({ kind, condition: selected, progress: 0, loaded: 0, total: 0, closing: false, error: null });
    const started = performance.now();
    const duration = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 700 : 1680;
    let loaded = 0;
    let total = 0;
    let entered = false;
    let failed = false;
    let lastProgress = -1;
    const tick = (now: number) => {
      if (launchToken.current !== token || failed) return;
      const visual = Math.min(1, (now - started) / duration);
      // Kedua mode menahan progres sampai model motor/rider benar-benar siap.
      const progress = Math.min(visual, entered ? 1 : 0.08 + 0.88 * (total ? loaded / total : 0));
      if (Math.abs(progress - lastProgress) >= 0.01) {
        lastProgress = progress;
        setLaunch((current) => current && !current.closing ? { ...current, progress } : current);
      }
      if (entered && visual >= 1) {
        setLaunch((current) => current ? { ...current, progress: 1, closing: true } : current);
        window.setTimeout(() => {
          if (launchToken.current === token) setLaunch(null);
        }, 460);
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // Beri React satu frame untuk menggambar gate sebelum konstruksi empat motor.
    window.setTimeout(() => {
      void (async () => {
        try {
          await (kind === "race" ? game.prepareRace.bind(game) : game.prepareTimeAttack.bind(game))((count, size) => {
            if (launchToken.current !== token) return;
            loaded = count;
            total = size;
            setLaunch((current) => current ? { ...current, loaded: count, total: size } : current);
          });
          const remaining = duration * 0.64 - (performance.now() - started);
          if (remaining > 0) await new Promise((resolve) => window.setTimeout(resolve, remaining));
          if (launchToken.current !== token) return;
          const startedSession = kind === "race"
            ? await game.startRace(raceRef.current, selected)
            : await game.startTimeAttack(selected);
          if (!startedSession) throw new Error('Persiapan balapan dibatalkan. Coba lagi.');
          entered = true;
        } catch (reason) {
          if (launchToken.current !== token) return;
          console.error('Gagal memulai sesi dengan model 3D yang lengkap.', reason);
          failed = true;
          setLaunch((current) => current ? {
            ...current, error: reason instanceof Error ? reason.message : 'Model 3D gagal dimuat. Coba lagi.',
          } : current);
        }
      })();
    }, 50);
  };
  const requestLaunch = (kind: "time" | "race", selected: RaceCondition = "day") => {
    // Guard ini berlaku juga untuk Enter/handler lama sebelum tombol sempat
    // re-render: jangan buka LaunchGate selama pilihan motor/rider belum siap.
    if (!game || game.trackId !== trackId || trackLoading || launch ||
        game.classId !== classId || game.riderId !== riderId || !assetGate.readyFor(assetKey)) return;
    startLaunch(kind, selected);
  };
  const cancelLaunch = () => {
    ++launchToken.current;
    game?.cancelRacePreparation();
    setLaunch(null);
  };
  const begin = () => requestLaunch("time", timeCondition);
  const beginRace = (selected: RaceCondition) => requestLaunch("race", selected);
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

  const showFullscreenHelp = (reason: "unsupported" | "installed" | "rejected") => {
    // Instruksi boleh dibaca tanpa motor melaju atau replay berjalan di belakang dialog.
    helpRestore.current = null;
    game?.input.clear();
    if (game?.phase === "running") { helpRestore.current = "running"; game.pause(); }
    else if (game?.phase === "replay" && game.replay.playing) {
      helpRestore.current = "replay";
      game.setReplayPlaying(false);
    }
    setFullscreenHelp(reason);
  };
  const closeFullscreenHelp = () => {
    setFullscreenHelp(null);
    const restore = helpRestore.current;
    helpRestore.current = null;
    if (restore === "running" && game?.phase === "paused") game.resume();
    else if (restore === "replay" && game?.phase === "replay") game.setReplayPlaying(true);
  };
  const fullscreen = () => {
    photoFullscreenRecovery.current?.cancel();
    if (activeFullscreenElement(document)) {
      // Keluar manual tidak boleh memicu gate atau auto-reentry saat rotasi/ketukan berikutnya.
      onFullscreenExit();
      setAllowWindowed(true);
      void exitGameFullscreen(document);
    } else if (installed) showFullscreenHelp("installed");
    else if (!canUseFullscreen(document)) showFullscreenHelp("unsupported");
    else {
      setFullscreenError(false);
      // Pemanggilan API terjadi sinkron di handler tombol, bukan dalam Promise callback.
      void onFullscreenGesture(true).then((entered) => {
        if (entered) setAllowWindowed(false);
        else if (!activeFullscreenElement(document) && !appProvidesFullscreen(window)) {
          onFullscreenExit(); // kegagalan manual jangan memicu retry otomatis tiap ketukan game
          showFullscreenHelp("rejected");
        }
      });
    }
  };
  const enterFullscreenForPlay = () => {
    setFullscreenError(false);
    void onFullscreenGesture(true).then((entered) => {
      if (!entered && !activeFullscreenElement(document) && !appProvidesFullscreen(window)) setFullscreenError(true);
    });
  };
  const continueWindowed = () => {
    onFullscreenExit();
    setAllowWindowed(true);
    setFullscreenError(false);
    const restore = interrupted.current;
    interrupted.current = null;
    if (restore === "running" && game?.phase === "paused") game.resume();
    else if (restore === "replay" && game?.phase === "replay") game.setReplayPlaying(true);
  };
  const leaveFullscreenGate = () => {
    interrupted.current = null;
    setFullscreenError(false);
    toMenu();
  };

  const settings = (
    <div className="gp-settings-controls">
      <div className="gp-settings-control-group">
        <span className="gp-settings-group-label">GAMEPLAY</span>
        <Segmented label="Transmisi" options={[["Otomatis", true], ["Manual", false]]} value={auto} onChange={setAuto} />
        <Segmented label="Trajectory Assist" options={[["Mati", false], ["Nyala", true]]} value={trajectoryAssist} onChange={setTrajectoryAssist} />
        <Segmented label="Kontrol mobile" options={[["Current Controls", "current"], ["Slider Controls", "slider"], ["Analog PS", "analog"]]}
          value={controlMode} onChange={setControlMode} />
        <p>Slider Controls: geser slider mendatar untuk belok kiri/kanan; satu slider tegak ke atas untuk gas, ke bawah untuk rem. WHEELIE tetap tombol terpisah. Analog PS: geser stik kiri/kanan untuk belok, tarik ke bawah sambil gas untuk wheelie; GAS dan REM tetap tombol. Keyboard S (depan) dan Spasi (belakang) tetap terpisah.</p>
      </div>
      <div className="gp-settings-control-group">
        <span className="gp-settings-group-label">GRAPHICS</span>
        <Segmented label="Kualitas grafis" options={[["Low", "low"], ["Medium", "medium"], ["High", "high"]]}
          value={graphicsQuality} onChange={setGraphicsQuality} />
        {fullscreenAvailable && (
          <Segmented label="Layar penuh" options={[["Nyala", true], ["Mati", false]]} value={fullscreenActive} onChange={(on) => on !== fullscreenActive && fullscreen()} />
        )}
      </div>
      <div className="gp-settings-control-group">
        <span className="gp-settings-group-label">AUDIO</span>
        <Segmented label="Suara" options={[["Nyala", false], ["Mati", true]]} value={muted} onChange={(m) => game?.setMuted(m)} />
      </div>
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
    <>
    <main className={`fixed inset-0 ${isTouch ? "touch-device" : ""}`} inert={blocked || fullscreenGateVisible || Boolean(fullscreenHelp)} aria-hidden={blocked || fullscreenGateVisible || Boolean(fullscreenHelp)}>
      <canvas ref={canvas} className="block h-full w-full touch-none" aria-label="Game balap motor" />

      {!game && !error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-[#0c0f15] text-sm text-mute">
          <BrandWordmark />
          <div className="h-1 w-44 overflow-hidden rounded-full bg-paper/10">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-hot" />
          </div>
          <span className="text-xs font-semibold tracking-wide">Menyiapkan sirkuit dan motor…</span>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-[#0c0f15] p-8 text-center">
          <BrandWordmark />
          <div className="max-w-sm rounded-2xl border border-paper/15 bg-paper/5 p-6">
            <h2 className="wide mb-2 text-lg font-extrabold">WebGL 2 tidak tersedia</h2>
            <p className="text-sm leading-relaxed text-mute">
              Game tidak bisa dimulai karena WebGL 2 tidak aktif. Nyalakan akselerasi hardware di browser, lalu muat ulang halaman.
            </p>
          </div>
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
          touchActive={isTouch && phase === "running" && !blocked && finish === null}
          controlMode={controlMode}
          fullscreenControl={phase === "replay" && !game.replay.hideHud && (
            <FullscreenButton
              available={fullscreenAvailable}
              active={fullscreenActive}
              installed={installed}
              onToggle={fullscreen}
              iconSize={19}
              className="replay-fullscreen pointer-events-auto relative z-40 flex size-11 items-center justify-center rounded-xl border border-paper/25 bg-ink/80 text-paper shadow-[0_8px_24px_rgb(0_0_0/0.35)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
            />
          )}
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

      {game && (phase === "replay" || game.photo) && (
        game.photo ? <PhotoOverlay
          game={game}
          photo={game.photo}
          ref={replayOverlay}
          fullscreenAvailable={fullscreenAvailable}
          fullscreenActive={fullscreenActive}
          fullscreenInstalled={installed}
          onToggleFullscreen={fullscreen}
          onPhotoDownload={() => photoFullscreenRecovery.current?.markDownload()}
        /> :
          game.replay.isRaceReplay ? <RaceReplayOverlay game={game} ref={replayOverlay} /> :
            <ReplayOverlay game={game} ref={replayOverlay} />
      )}

      {game && <TouchControls game={game} active={phase === "running" && !blocked && finish === null}
        isTouch={isTouch} mode={controlMode} />}

      {/* Saat balapan tombol dekat kamera; replay memakai tombol di kanan lap time dalam HUD. */}
      {game && !fullscreenGateVisible && phase === "running" && finish === null && (
        <FullscreenButton
          available={fullscreenAvailable}
          active={fullscreenActive}
          installed={installed}
          onToggle={fullscreen}
          iconSize={20}
          className="fullscreen-retry pointer-events-auto absolute z-40 flex size-11 items-center justify-center rounded-xl border border-paper/25 bg-ink/70 text-paper/80 shadow-[0_8px_24px_rgb(0_0_0/0.35)] backdrop-blur-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
        />
      )}

      {toast && phase === "running" && finish === null && (
        <div className="race-toast hud pointer-events-none absolute inset-x-0 top-[12%] flex justify-center">
          <div
            key={toast.id}
            role="status"
            className={`toast flex items-baseline gap-[0.8em] px-[1.2em] py-[0.6em] ${toast.tone === "hot" ? "bg-hot text-paper" : "bg-ink/90 text-paper"}`}
          >
            <span className="text-[1.05em] font-bold">{toast.title}</span>
            {toast.time && <span className="wide tnum text-[1.5em] font-extrabold">{toast.time}</span>}
          </div>
        </div>
      )}

      {game && phase === "running" && finish !== null && game.race && (
        <RaceResults game={game} onRestart={reset} onMenu={toMenu} />
      )}

      {launch && (
        <LaunchGate
          mode={launch.kind === "time" ? `Time Attack${launch.condition === "day" ? "" : ` · ${raceModeLabel(launch.condition)}`}` : raceSessionLabel(launch.condition)}
          rider={findRider(riderId, classId).name}
          track={trackPreview(trackId).name}
          progress={launch.progress}
          loaded={launch.loaded}
          total={launch.total}
          closing={launch.closing}
          error={launch.error}
          onRetry={() => startLaunch(launch.kind, launch.condition)}
          onCancel={phase === "menu" ? cancelLaunch : undefined}
        />
      )}

      {game && phase === "menu" && !launch && (
        <MainMenu
          classId={classId}
          onClass={chooseClass}
          riderId={riderId}
          onRider={chooseRider}
          trackId={trackId}
          onTrack={setTrackId}
          trackLoading={trackLoading}
          assetStatus={selectedAssets}
          onRetryAssets={retryAssets}
          onStart={begin}
          race={race}
          onRaceOptions={setRace}
          condition={condition}
          onCondition={setCondition}
          timeCondition={timeCondition}
          onTimeCondition={setTimeCondition}
          onStartRace={beginRace}
          active={!blocked}
          muted={muted}
          onToggleMute={() => game.setMuted(!muted)}
          fullscreenAvailable={fullscreenAvailable}
          fullscreenActive={fullscreenActive}
          fullscreenInstalled={installed}
          onToggleFullscreen={fullscreen}
          settings={settings}
        />
      )}

      {game && phase === "paused" && !game.photo && (
        <Panel>
          <div>
            <p className="gp-ui-panel-eyebrow">{game.race ? `${raceSessionLabel(game.condition).toUpperCase()} · RACE CONTROL` : "TIME ATTACK · SESSION CONTROL"}</p>
            <h2 className="gp-ui-panel-title">Jeda balapan</h2>
            <p className="gp-ui-panel-lead">{game.track.name} · {classLabel(game.classId)}{game.race ? "" : ` · ${raceModeLabel(game.condition)}`}. Istirahat sejenak sebelum kembali ke lintasan.</p>
          </div>
          <div className="gp-ui-panel-actions">
            <Button primary onClick={() => {
              onFullscreenGesture();
              game.resume();
            }}>
              Lanjutkan balapan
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
            <Button onClick={() => game.enterPhotoMode()}>Mode Foto (P)</Button>
            <Button onClick={reset}>{game.race ? "Ulangi balapan" : "Reset sesi"}</Button>
            <Button onClick={toMenu}>Kembali ke menu</Button>
          </div>
          <div className="gp-ui-settings">{settings}</div>
          <div className="gp-ui-help">
            <h3>Pintasan cepat</h3>
            {help}
          </div>
        </Panel>
      )}
    </main>
    {fullscreenGateVisible && <FullscreenGate
      failed={fullscreenError}
      onEnter={enterFullscreenForPlay}
      onContinue={continueWindowed}
      onMenu={leaveFullscreenGate}
    />}
    {fullscreenHelp && <FullscreenHelp
      reason={fullscreenHelp}
      ios={isIOSDevice(window)}
      onClose={closeFullscreenHelp}
      onRetry={() => {
        void onFullscreenGesture(true).then((entered) => {
          if (entered) { setAllowWindowed(false); closeFullscreenHelp(); }
          else onFullscreenExit();
        });
      }}
    />}
    </>
  );
}

export default function App() {
  useEffect(() => {
    // CSS menutup callout seleksi di ponsel; event ini juga menutup klik kanan
    // serta pintasan salin di desktop tanpa memblokir klik, sentuhan, atau scroll.
    const prevent = (event: Event) => event.preventDefault();
    const events = ["contextmenu", "selectstart", "copy", "cut"];
    for (const type of events) document.addEventListener(type, prevent);
    return () => { for (const type of events) document.removeEventListener(type, prevent); };
  }, []);

  const [blocked, setBlocked] = useState(isMobilePortrait);
  // Jangan buat WebGL sebelum landscape pertama kali; setelah itu game tetap
  // terpasang agar sesi tidak ter-reset ketika pengguna memutar layar kembali.
  const [hasLandscape, setHasLandscape] = useState(() => !isMobilePortrait());
  const wasPortrait = useRef(isMobilePortrait());
  const attemptedOnOpen = useRef(false);
  const manualFullscreenOff = useRef(false);
  // Ref bertahan melewati remount effect StrictMode: rotasi tidak menyalip
  // permintaan pembukaan yang belum selesai, lalu dapat dicoba setelah ditolak.
  const fullscreenRequesting = useRef(false);
  const fullscreenPendingLandscape = useRef(false);
  const gestureRequest = useRef<Promise<boolean> | null>(null);

  // Setiap ketukan Mulai/Lanjutkan pada HP boleh meminta ulang setelah browser
  // keluar fullscreen sendiri; jangan hanya retry jika upaya otomatis gagal.
  // Keluar lewat tombol tetap pilihan pemain sampai ia meminta masuk lagi.
  const onFullscreenGesture = useCallback((force = false): Promise<boolean> => {
    if (force) manualFullscreenOff.current = false;
    if (manualFullscreenOff.current || (!force && (!isMobileDevice() || isMobilePortrait()))) return Promise.resolve(false);
    if (appProvidesFullscreen(window) && !activeFullscreenElement(document)) return Promise.resolve(true);
    // Capture + handler Mulai/Lanjutkan bisa berada dalam klik yang sama.
    // Bagikan satu request pada task itu saja; klik berikutnya tetap boleh retry
    // walau permintaan sebelumnya belum selesai.
    if (gestureRequest.current) return gestureRequest.current;
    const pending = requestGameFullscreen(document);
    gestureRequest.current = pending;
    queueMicrotask(() => { if (gestureRequest.current === pending) gestureRequest.current = null; });
    return pending;
  }, []);
  const onFullscreenExit = useCallback(() => {
    manualFullscreenOff.current = true;
  }, []);

  useEffect(() => {
    // Browser mobile umumnya menolak request dari load/rotasi tanpa aktivasi.
    // Ulangi pada ketukan pertama (capture, sebelum handler React mengubah menu).
    // Jangan mengambil aktivasi tombol fullscreen/gate: keduanya punya aksi sendiri.
    const onFirstGesture = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && (event.repeat || event.ctrlKey || event.metaKey
        || ["Tab", "Escape", "Shift", "Alt", "Meta", "Control"].includes(event.key))) return;
      if (event.target instanceof Element && event.target.closest(
        '[data-fullscreen-toggle], [aria-labelledby="fullscreen-title"], [aria-labelledby="fullscreen-help-title"]')) return;
      if (!isMobileDevice() || isMobilePortrait() || manualFullscreenOff.current
        || !canUseFullscreen(document) || activeFullscreenElement(document) || appProvidesFullscreen(window)) return;
      void onFullscreenGesture(); // requestFullscreen dipanggil sebelum gesture selesai
    };
    const tryAutoFullscreen = () => {
      if (manualFullscreenOff.current || !canUseFullscreen(document)
        || activeFullscreenElement(document) || appProvidesFullscreen(window)) return;
      if (fullscreenRequesting.current) {
        // Rotasi bisa terjadi saat permintaan dari pembukaan halaman masih pending.
        // Jika ditolak, jangan sampai percobaan pada landscape ikut terlewat.
        if (!isMobilePortrait()) fullscreenPendingLandscape.current = true;
        return;
      }
      fullscreenRequesting.current = true;
      // Panggil langsung dari pembukaan/event orientasi, bukan menunggu render React.
      void requestGameFullscreen(document).then((entered) => {
        fullscreenRequesting.current = false;
        if (fullscreenPendingLandscape.current && !entered && !isMobilePortrait()) {
          fullscreenPendingLandscape.current = false;
          tryAutoFullscreen();
        } else fullscreenPendingLandscape.current = false;
      });
    };
    const check = () => {
      const portrait = isMobilePortrait();
      setBlocked(portrait);
      if (!portrait) setHasLandscape(true);
      if (isMobileDevice() && (!attemptedOnOpen.current || (wasPortrait.current && !portrait))) {
        attemptedOnOpen.current = true;
        tryAutoFullscreen();
      }
      wasPortrait.current = portrait;
    };
    check();
    window.addEventListener("resize", check);
    window.addEventListener("orientationchange", check);
    document.addEventListener("click", onFirstGesture, true);
    document.addEventListener("keydown", onFirstGesture, true);
    return () => {
      window.removeEventListener("resize", check);
      window.removeEventListener("orientationchange", check);
      document.removeEventListener("click", onFirstGesture, true);
      document.removeEventListener("keydown", onFirstGesture, true);
    };
  }, [onFullscreenGesture]);

  return (
    <>
      {hasLandscape && <RacingGame blocked={blocked} onFullscreenGesture={onFullscreenGesture} onFullscreenExit={onFullscreenExit} />}
      {blocked && <LandscapeGate />}
    </>
  );
}
