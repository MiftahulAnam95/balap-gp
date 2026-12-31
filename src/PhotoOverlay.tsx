import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type Ref } from "react";
import { ArrowLeft, Check, Download, Grid3x3, Maximize2, Minimize2, MoveHorizontal, Pause, Play, RotateCcw, X } from "lucide-react";
import type { Game } from "./game/game.js";
import { DOLLY_FAR, DOLLY_NEAR, MAX_ZOOM, MIN_ZOOM, type PhotoMode } from "./game/photoMode.js";
import { syncRange, type ReplayOverlayHandle } from "./ReplayOverlay";

type PhotoProps = {
  game: Game;
  photo: PhotoMode;
  ref: Ref<ReplayOverlayHandle>;
  fullscreenAvailable: boolean;
  fullscreenActive: boolean;
  onToggleFullscreen: () => void;
  onPhotoDownload: () => void;
};

export function PhotoOverlay({ game, photo, ref, fullscreenAvailable, fullscreenActive, onToggleFullscreen, onPhotoDownload }: PhotoProps) {
  const stage = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const readout = useRef<HTMLOutputElement>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const [grid, setGrid] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const previewClose = useRef<HTMLButtonElement>(null);
  const previewTrigger = useRef<HTMLButtonElement>(null);
  const [failed, setFailed] = useState(false);
  const { dolly, auto } = photo;

  const sync = () => {
    const value = dolly ? photo.distance : photo.zoom;
    syncRange(slider.current, value);
    if (readout.current) readout.current.value = value.toFixed(dolly ? 1 : 2).replace(".", ",") + (dolly ? " m" : "x");
  };
  useImperativeHandle(ref, () => ({ update: sync }));
  useLayoutEffect(sync);

  useEffect(() => {
    const view = stage.current!;
    const scroll = (e: WheelEvent) => {
      e.preventDefault();
      photo.setZoom(photo.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.04 : 0.0016)));
    };
    const keys = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.target instanceof HTMLInputElement) return;
      switch (e.code) {
        case "ArrowLeft": photo.orbit(-0.075, 0); break;
        case "ArrowRight": photo.orbit(0.075, 0); break;
        case "ArrowUp": photo.orbit(0, 0.045); break;
        case "ArrowDown": photo.orbit(0, -0.045); break;
        case "Equal": photo.setZoom(photo.zoom + 0.05); break;
        case "Minus": photo.setZoom(photo.zoom - 0.05); break;
        default: return;
      }
      e.preventDefault();
    };
    view.addEventListener("wheel", scroll, { passive: false });
    window.addEventListener("keydown", keys);
    return () => {
      view.removeEventListener("wheel", scroll);
      window.removeEventListener("keydown", keys);
    };
  }, [photo]);

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const points = touches.current;
    const prev = points.get(e.pointerId);
    if (!prev) return;
    const { clientX: x, clientY: y } = e;
    if (points.size === 1) {
      const height = e.currentTarget.clientHeight;
      photo.orbit((x - prev.x) * Math.PI / height, (y - prev.y) * 2 / height);
    } else {
      const other = [...points.values()].find((p) => p !== prev)!;
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(x - other.x, y - other.y);
      if (Math.min(before, after) > 10) photo.setZoom(photo.zoom * after / before);
    }
    prev.x = x;
    prev.y = y;
  };
  const release = (e: PointerEvent<HTMLDivElement>) => touches.current.delete(e.pointerId);

  useEffect(() => () => { if (saved) URL.revokeObjectURL(saved); }, [saved]);
  useEffect(() => {
    if (!saved || preview) return;
    const timeout = window.setTimeout(() => setSaved(null), 6500);
    return () => clearTimeout(timeout);
  }, [saved, preview]);
  const closePreview = () => {
    setPreview(false);
    requestAnimationFrame(() => previewTrigger.current?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (!preview) return;
    previewClose.current?.focus();
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); closePreview(); }
      if (e.key === "Tab") { e.preventDefault(); previewClose.current?.focus(); }
      // Cegah shortcut game (Esc/Panah) aktif di belakang pratinjau.
      e.stopPropagation();
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [preview]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    setPreview(false);
    setSaved(null);
    try {
      const blob = await game.capturePhoto();
      if (game.photo !== photo) return;
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = game.phase === "paused"
          ? `photo-${game.trackId}-${Date.now()}.png`
          : game.replay.isRaceReplay
            ? `quick-race-${game.trackId}-${game.replay.raceClip?.riders[game.replay.focusIndex]?.info.number ?? 0}-${Math.round(game.replay.time * 1000)}.png`
            : `time-attack-${game.trackId}-lap-${game.replay.activeLap?.lapNumber}-${Math.round(game.replay.time * 1000)}.png`;
        // Unduh di tab game. Browser Android masih bisa keluar dari Fullscreen API
        // ketika UI unduhannya muncul; App akan mencoba masuk kembali sekali.
        document.body.appendChild(link);
        try {
          onPhotoDownload();
          link.click();
        } finally {
          link.remove();
        }
        setSaved(url);
      } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
      }
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="photo-mode absolute inset-0 select-none">
      <div
        ref={stage}
        className="photo-stage absolute inset-0 cursor-grab touch-none active:cursor-grabbing"
        role="group"
        aria-label="Sudut kamera foto"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0 || touches.current.size >= 2) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      />
      {grid && <div className="photo-grid pointer-events-none absolute inset-0" aria-hidden="true" />}

      <div className="photo-header pointer-events-none absolute flex items-start justify-between">
        <div className="photo-title slab pointer-events-auto flex items-center">
          <button type="button" title={`Kembali ke ${game.phase === "paused" ? "jeda" : "replay"} (Esc)`} onClick={() => game.exitPhotoMode()}>
            <ArrowLeft size={17} /> {game.phase === "paused" ? "Jeda" : "Replay"}
          </button>
          <div className="photo-label">
            <h2 className="wide font-extrabold uppercase">Mode Foto</h2>
            <p className="text-mute [@media(pointer:coarse)]:hidden">Seret untuk memutar, gulir untuk zoom</p>
            <p className="hidden text-mute [@media(pointer:coarse)]:block">Geser untuk memutar, cubit untuk zoom</p>
          </div>
        </div>

        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="photo-actions flex gap-1">
            <button type="button" aria-label="Kisi komposisi" title="Kisi komposisi" aria-pressed={grid} onClick={() => setGrid(!grid)}>
              <Grid3x3 size={18} />
            </button>
            <button type="button" aria-label="Reset kamera" title="Reset kamera" onClick={() => {
              photo.reset();
              game.setPhotoDolly(false);
            }}>
              <RotateCcw size={17} />
            </button>
            {fullscreenAvailable && (
              <button
                type="button"
                aria-label={fullscreenActive ? "Keluar layar penuh" : "Kembali ke layar penuh"}
                title={fullscreenActive ? "Keluar layar penuh" : "Kembali ke layar penuh"}
                aria-pressed={fullscreenActive}
                onClick={onToggleFullscreen}
              >
                {fullscreenActive ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
              </button>
            )}
            <button type="button" disabled={saving} className="save" onClick={save}>
              <Download size={17} /> {saving ? "Menyimpan..." : "Simpan foto"}
            </button>
          </div>
          {saved && (
            <button ref={previewTrigger} type="button" onClick={() => setPreview(true)} className="photo-toast toast flex items-center gap-2 p-1 pr-3 text-xs font-semibold" title="Lihat foto di dalam game">
              <img src={saved} alt="" className="h-8 w-14 object-cover" /> <Check size={14} /> Lihat foto
            </button>
          )}
          {saved && !fullscreenActive && fullscreenAvailable && (
            <button type="button" onClick={onToggleFullscreen} className="photo-restore bg-hot px-3 text-xs font-bold text-ink">
              <Maximize2 size={16} /> Kembali ke layar penuh
            </button>
          )}
          {failed && <div role="alert" className="bg-ink/90 p-2 text-xs">Foto gagal disimpan. Coba lagi.</div>}
        </div>
      </div>

      <div className="photo-tools slab absolute flex items-center">
        <div className="flex items-center gap-0.5">
          <button type="button" aria-pressed={!dolly} onClick={() => game.setPhotoDolly(false)}>Bebas</button>
          <button type="button" aria-pressed={dolly} onClick={() => {
            if (!dolly) game.setPhotoDolly(true, !matchMedia("(prefers-reduced-motion: reduce)").matches);
          }}>
            <MoveHorizontal size={16} /> Dolly Zoom
          </button>
        </div>
        <label className="photo-adjust flex min-w-0 flex-1 items-center gap-2">
          {dolly ? "Jarak" : "Zoom"}
          <input
            key={dolly ? "distance" : "zoom"}
            ref={slider}
            type="range"
            min={dolly ? DOLLY_NEAR : MIN_ZOOM}
            max={dolly ? DOLLY_FAR : MAX_ZOOM}
            step="0.01"
            aria-label={dolly ? "Jarak dolly zoom" : "Zoom foto"}
            defaultValue={dolly ? photo.distance : photo.zoom}
            onPointerDown={() => { if (auto) game.setPhotoDolly(true); }}
            onChange={(e) => {
              if (dolly) {
                if (auto) game.setPhotoDolly(true);
                photo.setDistance(e.currentTarget.valueAsNumber);
              } else photo.setZoom(e.currentTarget.valueAsNumber);
            }}
            className="replay-range min-w-0 flex-1"
          />
          <output ref={readout} className="tnum w-11 text-right" aria-live="off" />
        </label>
        {dolly && (
          <button type="button" aria-label={auto ? "Jeda dolly zoom" : "Putar dolly zoom"} onClick={() => game.setPhotoDolly(true, !auto)}>
            {auto ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          </button>
        )}
      </div>

      {saved && preview && (
        <div role="dialog" aria-modal="true" aria-label="Pratinjau foto" className="absolute inset-0 z-30 flex items-center justify-center bg-ink/95 p-5">
          <img src={saved} alt="Foto balapan yang baru diambil" className="max-h-[calc(100vh-5rem)] max-w-full object-contain" />
          <button ref={previewClose} type="button" onClick={closePreview} className="photo-preview-close absolute right-5 top-4 text-paper" aria-label="Tutup pratinjau foto">
            <X size={18} /> Tutup
          </button>
        </div>
      )}
    </div>
  );
}
