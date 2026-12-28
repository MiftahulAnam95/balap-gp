import { useEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";
import { Game, type LapEvent, type Phase } from "./game/game.js";
import { formatTime } from "./game/lapTimer.js";
import { Hud, type HudHandle } from "./Hud";

const CONTROLS: [string[], string][] = [
  [["W"], "Gas"],
  [["S"], "Rem"],
  [["↑"], "Lean depan / stoppie"],
  [["↓"], "Lean belakang / wheelie"],
  [["A", "←"], "Belok kiri"],
  [["D", "→"], "Belok kanan"],
  [["Spasi"], "Rem belakang"],
  [["Shift", "E"], "Naik gigi"],
  [["Ctrl", "Q"], "Turun gigi"],
  [["C"], "Ganti kamera"],
  [["K"], "Putar ke belakang"],
  [["J"], "Putar ke kiri"],
  [["L"], "Putar ke kanan"],
  [["R"], "Reset posisi"],
  [["M"], "Suara"],
  [["Esc"], "Jeda"],
];

type Toast = { id: number; title: string; time?: string; tone: "hot" | "plain" };

function Button({ children, onClick, primary, disabled = false }: { children: ReactNode; onClick: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        // lepas fokus supaya Spasi (rem belakang) tidak menekan tombol ini lagi
        e.currentTarget.blur();
        onClick();
      }}
      className={
        "w-full px-5 py-3 text-left text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper " +
        (primary ? "wide bg-hot text-ink hover:bg-paper" : "bg-paper/10 text-paper hover:bg-paper/20") +
        (disabled ? " cursor-not-allowed opacity-40" : "")
      }
    >
      {children}
    </button>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-y-0 left-0 flex w-full max-w-[29rem] flex-col justify-start overflow-y-auto bg-ink/92 px-6 py-8 sm:px-10">
      <div className="my-auto">{children}</div>
    </div>
  );
}

function ReplayPanel({ game, onExit, onHideHud }: { game: Game; onExit: () => void; onHideHud: () => void }) {
  const [time, setTime] = useState(game.replayPlayer.time);
  const [playing, setPlaying] = useState(game.replayPlayer.playing);
  const [camera, setCamera] = useState(game.tvCameraLabel);
  const duration = game.replayPlayer.duration;

  useEffect(() => {
    const update = () => {
      setTime(game.replayPlayer.time);
      setPlaying(game.replayPlayer.playing);
      setCamera(game.tvCameraLabel);
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [game]);

  return (
    <Panel>
      <h2 className="wide text-4xl font-extrabold tracking-tight">TV Replay</h2>
      <p className="mt-3 text-sm leading-relaxed text-paper/80">
        Siaran lap terakhir yang sah dari kamera di sisi lintasan. Physics dan waktu sesi balapan tetap dijeda.
      </p>
      <div className="mt-4 flex items-center gap-2 text-[11px] font-bold tracking-[0.18em] text-[#ff6a48]">
        <span className="rounded bg-hot px-2 py-1 text-ink">TV</span>
        <span>{camera}</span>
        <span className="text-mute">· MULTI-CAM</span>
      </div>
      <div className="wide tnum mt-6 flex items-baseline gap-2 text-2xl font-extrabold">
        <span>{formatTime(time)}</span>
        <span className="text-sm text-mute">/ {formatTime(duration)}</span>
      </div>
      <input
        aria-label="Posisi replay"
        type="range"
        min="0"
        max={Math.max(duration, 0.01)}
        step="0.01"
        value={Math.min(time, duration)}
        onChange={(e) => {
          const next = Number(e.target.value);
          game.seekReplay(next);
          setTime(next);
          setPlaying(false);
        }}
        className="photo-range mt-4 w-full accent-[#ff3d14]"
      />
      <div className="mt-6 space-y-2">
        <Button primary onClick={() => {
          game.toggleReplay();
          setPlaying(game.replayPlayer.playing);
        }}>
          {playing ? "Jeda replay" : "Lanjutkan replay"}
        </Button>
        <Button onClick={() => {
          game.restartReplay();
          setTime(0);
          setPlaying(true);
        }}>Ulangi replay</Button>
        <Button onClick={onHideHud}>Hide HUD</Button>
        <Button onClick={onExit}>Kembali ke jeda</Button>
      </div>
      <p className="mt-4 text-[13px] text-mute">Tekan Esc untuk kembali ke jeda.</p>
    </Panel>
  );
}

function PhotoButton({ children, onClick, primary = false, label }: { children: ReactNode; onClick: () => void; primary?: boolean; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(e) => {
        e.currentTarget.blur();
        onClick();
      }}
      className={`min-h-11 rounded border px-3 py-2 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper ${primary ? "border-hot bg-hot text-ink hover:bg-paper" : "border-paper/30 bg-paper/10 text-paper hover:bg-paper/20"}`}
    >
      {children}
    </button>
  );
}

function PhotoPanel({ game }: { game: Game }) {
  const [notice, setNotice] = useState("");
  const save = () => setNotice(game.downloadPhoto() ? "PNG siap diunduh." : "Foto tidak dapat disimpan.");
  return (
    <div className="photo-ui pointer-events-none absolute inset-0">
      <div className="absolute left-4 top-4 max-w-[24rem] rounded bg-ink/85 px-4 py-3 text-paper shadow-lg">
        <h2 className="wide text-2xl font-extrabold">Mode foto</h2>
        <p className="mt-1 text-xs leading-relaxed text-paper/80">Seret layar untuk orbit, gulir atau gunakan tombol zoom. Race HUD disembunyikan.</p>
      </div>
      <div className="photo-toolbar pointer-events-auto absolute inset-x-3 bottom-3 mx-auto max-w-3xl overflow-y-auto rounded border border-paper/20 bg-ink/92 p-3 text-paper shadow-xl sm:inset-x-6 sm:bottom-5">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <PhotoButton label="Orbit kiri" onClick={() => game.orbitPhoto(-45, 0)}>↶ Orbit</PhotoButton>
          <PhotoButton label="Orbit kanan" onClick={() => game.orbitPhoto(45, 0)}>Orbit ↷</PhotoButton>
          <PhotoButton label="Naikkan kamera" onClick={() => game.orbitPhoto(0, -35)}>Naik</PhotoButton>
          <PhotoButton label="Turunkan kamera" onClick={() => game.orbitPhoto(0, 35)}>Turun</PhotoButton>
          <PhotoButton label="Perdekat zoom" onClick={() => game.zoomPhoto(-180)}>Zoom +</PhotoButton>
          <PhotoButton label="Perjauh zoom" onClick={() => game.zoomPhoto(180)}>Zoom −</PhotoButton>
          <PhotoButton label="Reset kamera foto" onClick={() => game.resetPhotoCamera()}>Reset kamera</PhotoButton>
        </div>
        <div className="mt-2 flex flex-wrap justify-center gap-2 border-t border-paper/15 pt-2">
          <PhotoButton primary label="Unduh foto PNG" onClick={save}>Unduh PNG</PhotoButton>
          <PhotoButton label="Keluar mode foto" onClick={() => game.stopPhotoMode()}>Keluar mode foto</PhotoButton>
        </div>
        {notice && <p role="status" className="mt-2 text-center text-xs text-mute">{notice}</p>}
      </div>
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
              <kbd key={k} className="key font-sans text-[12px]">{k}</kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

type TouchControl = "throttle" | "brake" | "left" | "right";

function ThrottleIcon() {
  return (
    <svg
      className="touch-control-icon size-5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="m12 15 4-5" />
      <circle cx="12" cy="15" r="1.5" fill="currentColor" stroke="none" />
      <path d="M5 20h14" />
    </svg>
  );
}

function BrakeIcon() {
  return (
    <svg
      className="touch-control-icon size-5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="10" cy="12" r="6" />
      <circle cx="10" cy="12" r="2" />
      <path d="M10 6v2M10 16v2M4 12h2M14 12h2" />
      <path d="M15 5h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3" />
    </svg>
  );
}

function TouchButton({ children, label, onHold, wide = false }: { children: ReactNode; label: string; onHold: (active: boolean) => void; wide?: boolean }) {
  const [pressed, setPressed] = useState(false);
  const press = () => {
    setPressed(true);
    onHold(true);
  };
  const release = () => {
    setPressed(false);
    onHold(false);
  };
  const releasePointer = (e: ReactPointerEvent<HTMLButtonElement>) => {
    release();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        press();
      }}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      onLostPointerCapture={release}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
          e.preventDefault();
          e.stopPropagation();
          press();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          release();
        }
      }}
      onBlur={release}
      onContextMenu={(e) => e.preventDefault()}
      className={`touch-button flex touch-none select-none items-center justify-center rounded-full border border-paper/40 bg-ink/80 font-bold shadow-lg transition-colors focus-visible:outline-2 focus-visible:outline-paper ${wide ? "touch-button-wide h-11 min-w-14 px-3 text-[11px]" : "size-11 text-lg"} ${pressed ? "bg-hot text-ink" : "text-paper"}`}
    >
      {children}
    </button>
  );
}

function MobileControls({ game }: { game: Game }) {
  const hold = (control: TouchControl, active: boolean) => game.setTouchControl(control, active);
  return (
    <div className="mobile-controls pointer-events-none absolute inset-x-0 z-20 items-end justify-between px-4" aria-label="Kontrol mobile">
      <div role="group" aria-label="Belok" className="pointer-events-auto flex flex-col items-center gap-1">
        <span className="text-[10px] font-bold text-paper/80">Belok</span>
        <div className="flex gap-1">
          <TouchButton label="Belok kiri" onHold={(active) => hold("left", active)}>◀</TouchButton>
          <TouchButton label="Belok kanan" onHold={(active) => hold("right", active)}>▶</TouchButton>
        </div>
      </div>
      <div role="group" aria-label="Gas dan rem" className="touch-pedals pointer-events-auto flex gap-2">
        <TouchButton wide label="Gas" onHold={(active) => hold("throttle", active)}>
          <ThrottleIcon />
          <span className="touch-control-label">Gas</span>
        </TouchButton>
        <TouchButton wide label="Rem" onHold={(active) => hold("brake", active)}>
          <BrakeIcon />
          <span className="touch-control-label">Rem</span>
        </TouchButton>
      </div>
    </div>
  );
}

function Segmented({ label, options, value, onChange }: { label: string; options: [string, boolean][]; value: boolean; onChange: (v: boolean) => void }) {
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
  const swipe = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const photoDrag = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [phase, setPhase] = useState<Phase>("menu");
  const [replayAvailable, setReplayAvailable] = useState(false);
  const [replayHudHidden, setReplayHudHidden] = useState(false);
  const [auto, setAuto] = useState(true);
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [error, setError] = useState(false);
  const [fullscreenActive, setFullscreenActive] = useState(false);

  useEffect(() => {
    const onFullscreenChange = () => setFullscreenActive(Boolean(document.fullscreenElement));
    onFullscreenChange();
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  // Mode bersih hanya berlaku selama replay; keluar replay selalu mengembalikan panel.
  useEffect(() => setReplayHudHidden(false), [phase]);

  const isMobileTouch = () =>
    window.matchMedia("(pointer: coarse) and (hover: none)").matches ||
    window.matchMedia("(max-width: 767px) and (orientation: portrait)").matches;
  const finishSwipe = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!swipe.current || swipe.current.pointerId !== e.pointerId) return;
    swipe.current = null;
    game?.setCameraSwipe(0);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const finishPhoto = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!photoDrag.current || photoDrag.current.pointerId !== e.pointerId) return;
    photoDrag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const finishPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    finishSwipe(e);
    finishPhoto(e);
  };

  useEffect(() => {
    let g: Game | null = null;
    let cancelled = false;
    let timer = 0;
    const boot = async () => {
      // tulisan di papan sponsor & livery digambar ke canvas, jadi font harus siap dulu
      await document.fonts.load('900 expanded 40px "Archivo Variable"').catch(() => {});
      await new Promise((r) => setTimeout(r, 30));
      if (cancelled || !canvas.current) return;
      try {
        g = new Game(canvas.current, {
          onPhase: setPhase,
          onMute: setMuted,
          onHud: (x) => hud.current?.update(x),
          onReplayAvailability: setReplayAvailable,
          onLap: (e: LapEvent) => {
            setReplayAvailable(Boolean(g?.replay.canReplay));
            const time = e.time === undefined ? undefined : formatTime(e.time);
            const title = e.type === "start" ? "Waktu berjalan" : e.record ? "Rekor baru" : e.best ? "Best lap" : `Lap ${(g?.timer.lap ?? 2) - 1} selesai`;
            setToast({ id: performance.now(), title, time, tone: e.best ? "hot" : "plain" });
            window.clearTimeout(timer);
            timer = window.setTimeout(() => setToast(null), e.type === "start" ? 1600 : 4200);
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

  useEffect(() => {
    if (phase === "running") return;
    swipe.current = null;
    photoDrag.current = null;
    game?.setCameraSwipe(0);
    (["throttle", "brake", "left", "right"] as const).forEach((control) => game?.setTouchControl(control, false));
  }, [game, phase]);

  const begin = () => {
    setToast(null);
    setReplayAvailable(false);
    game?.start();
  };
  const reset = () => {
    setToast(null);
    setReplayAvailable(false);
    game?.restart();
  };
  // Enter = mulai / lanjutkan, kecuali fokus sedang di tombol lain.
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

  // Shortcut foto opsional; pointer/touch tetap menjadi cara utama.
  useEffect(() => {
    if (!game || phase !== "photo") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") return; // Input menangani keluar ke jeda.
      let handled = true;
      if (e.code === "ArrowLeft") game.orbitPhoto(-35, 0);
      else if (e.code === "ArrowRight") game.orbitPhoto(35, 0);
      else if (e.code === "ArrowUp") game.orbitPhoto(0, -25);
      else if (e.code === "ArrowDown") game.orbitPhoto(0, 25);
      else if (e.code === "Equal" || e.code === "NumpadAdd") game.zoomPhoto(-120);
      else if (e.code === "Minus" || e.code === "NumpadSubtract") game.zoomPhoto(120);
      else if (e.code === "KeyR") game.resetPhotoCamera();
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [game, phase]);

  const fullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };
  const fullscreenSupported = document.fullscreenEnabled && Boolean(document.documentElement.requestFullscreen);

  const settings = (
    <div className="space-y-3">
      <Segmented label="Transmisi" options={[["Otomatis", true], ["Manual", false]]} value={auto} onChange={setAuto} />
      <Segmented label="Suara" options={[["Nyala", false], ["Mati", true]]} value={muted} onChange={(m) => game?.setMuted(m)} />
    </div>
  );
  const note = (
    <p className="mt-4 text-[13px] leading-relaxed text-mute">
      Ctrl + W menutup tab di sebagian besar browser. Untuk turun gigi sambil gas, pakai Q
      {document.fullscreenEnabled ? (
        <>
          {" "}atau main di{" "}
          <button type="button" onClick={fullscreen} className="font-semibold text-paper underline underline-offset-4 hover:text-hot">
            layar penuh
          </button>
        </>
      ) : null}
      .
    </p>
  );

  return (
    <main className="fixed inset-0">
      <canvas
        ref={canvas}
        className="block h-full w-full touch-none"
        aria-label="Game balap motor Time Attack"
        onPointerDown={(e) => {
          if (phase === "photo") {
            e.preventDefault();
            photoDrag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
          if (phase !== "running" || e.pointerType === "mouse" || !isMobileTouch()) return;
          e.preventDefault();
          swipe.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (phase === "photo") {
            const current = photoDrag.current;
            if (!current || current.pointerId !== e.pointerId) return;
            const dx = e.clientX - current.x;
            const dy = e.clientY - current.y;
            photoDrag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
            game?.orbitPhoto(dx, dy);
            return;
          }
          const current = swipe.current;
          if (!current || current.pointerId !== e.pointerId) return;
          const dx = e.clientX - current.x;
          const dy = e.clientY - current.y;
          if ((Math.abs(dx) < 8 && Math.abs(dy) < 8) || Math.abs(dy) > Math.abs(dx)) return;
          const angle = Math.max(-Math.PI, Math.min(Math.PI, (-dx / 120) * (Math.PI / 2)));
          game?.setCameraSwipe(angle);
        }}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onLostPointerCapture={finishPointer}
      />

      {!game && !error && <div className="absolute inset-0 grid place-items-center bg-ink text-sm text-mute">Menyiapkan sirkuit…</div>}
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-ink p-8 text-center">
          <p className="max-w-sm leading-relaxed">Game tidak bisa dimulai karena WebGL 2 tidak aktif. Nyalakan akselerasi hardware di browser, lalu muat ulang halaman.</p>
        </div>
      )}

      {game && (phase === "running" || phase === "paused") && (
        <div className="game-ui">
          <Hud
            game={game}
            ref={hud}
            paused={phase === "paused"}
            onReset={() => {
              (document.activeElement as HTMLElement | null)?.blur();
              reset();
            }}
            onPause={() => {
              (document.activeElement as HTMLElement | null)?.blur();
              game.pause();
            }}
          />
          {phase === "running" && <MobileControls game={game} />}
        </div>
      )}

      {game && fullscreenSupported && !(phase === "replay" && replayHudHidden) && (
        <button
          type="button"
          className="mobile-fullscreen pointer-events-auto absolute left-1/2 top-4 z-30 -translate-x-1/2 items-center gap-2 rounded-full border border-paper/40 bg-ink/85 px-3 py-2 text-xs font-bold text-paper shadow-lg transition-colors hover:bg-hot hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
          aria-label={fullscreenActive ? "Keluar layar penuh" : "Masuk layar penuh"}
          aria-pressed={fullscreenActive}
          onClick={fullscreen}
        >
          <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {fullscreenActive ? (
              <path d="M8 3v5H3M16 3v5h5M8 21v-5H3M16 21v-5h5" />
            ) : (
              <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />
            )}
          </svg>
          <span>{fullscreenActive ? "Keluar layar penuh" : "Layar penuh"}</span>
        </button>
      )}

      {toast && phase === "running" && (
        <div className="hud pointer-events-none absolute inset-x-0 top-[12%] flex justify-center">
          <div key={toast.id} role="status" className={`toast flex items-baseline gap-[0.8em] px-[1.2em] py-[0.5em] ${toast.tone === "hot" ? "bg-hot text-ink" : "bg-ink/88 text-paper"}`}>
            <span className="text-[1.1em] font-bold">{toast.title}</span>
            {toast.time && <span className="wide tnum text-[1.6em] font-extrabold">{toast.time}</span>}
          </div>
        </div>
      )}

      {game && phase === "menu" && (
        <Panel>
          <h1 className="wide whitespace-nowrap text-[clamp(2.1rem,9vw,2.9rem)] font-extrabold leading-none tracking-tight">Time Attack</h1>
          <p className="mt-4 max-w-[36ch] leading-relaxed text-paper/85">
            Sirkuit Tanjung Angin, {(game.track.length / 1000).toFixed(2).replace(".", ",")} km dengan {game.track.corners.length} tikungan. Lap tanpa batas, lawanmu hanya waktumu sendiri.
          </p>
          {game.timer.record !== null && (
            <p className="mt-4 flex items-baseline gap-3">
              <span className="text-sm text-mute">Rekormu</span>
              <span className="wide tnum text-xl font-extrabold text-[#ff6a48]">{formatTime(game.timer.record)}</span>
            </p>
          )}
          <div className="mt-7">
            <Button primary onClick={begin}>Mulai balapan</Button>
          </div>
          <p className="mt-3 hidden text-sm text-[#ff6a48] [@media(hover:none)]:block">Di mobile, geser layar untuk kamera dan gunakan tombol gas, rem, serta belok.</p>
          <div className="mt-7">{settings}</div>
          <div className="mt-7 border-t border-paper/15 pt-5">
            <Controls />
            {note}
          </div>
        </Panel>
      )}

      {game && phase === "paused" && (
        <Panel>
          <h2 className="wide text-4xl font-extrabold tracking-tight">Jeda</h2>
          <div className="mt-6 space-y-2">
            <Button primary onClick={() => game.resume()}>Lanjutkan</Button>
            <Button onClick={() => game.startReplay()} disabled={!replayAvailable}>Replay lap terakhir (TV cam)</Button>
            {!replayAvailable && <p className="text-[13px] leading-relaxed text-mute">Selesaikan minimal 1 lap sah untuk membuka replay.</p>}
            <Button onClick={() => game.startPhotoMode()}>Mode foto</Button>
            <Button onClick={reset}>Reset sesi</Button>
            <Button onClick={() => game.toMenu()}>Kembali ke menu</Button>
          </div>
          <div className="mt-7">{settings}</div>
          <div className="mt-7 border-t border-paper/15 pt-5">
            <Controls />
            {note}
          </div>
        </Panel>
      )}

      {game && phase === "replay" && !replayHudHidden && (
        <ReplayPanel game={game} onExit={() => game.stopReplay()} onHideHud={() => setReplayHudHidden(true)} />
      )}
      {game && phase === "replay" && replayHudHidden && (
        <button
          type="button"
          className="absolute right-4 top-4 z-30 rounded border border-paper/30 bg-ink/85 px-3 py-2 text-sm font-bold text-paper shadow-lg transition-colors hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
          onClick={() => setReplayHudHidden(false)}
        >
          Show HUD
        </button>
      )}
      {game && phase === "photo" && <PhotoPanel game={game} />}
    </main>
  );
}
