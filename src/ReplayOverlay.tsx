import { useImperativeHandle, useRef, type Ref } from "react";
import { Camera, ChevronDown, Eye, EyeOff, Pause, Play } from "lucide-react";
import type { Game } from "./game/game.js";
import { REPLAY_MODES, type ReplayModeId } from "./game/replay.js";
import { formatTime } from "./game/lapTimer.js";
import { ReplayBrand } from "./ReplayBrand";

export type ReplayOverlayHandle = { update: (g: Game) => void };

const SHORT_NAMES: Record<ReplayModeId, string> = {
  tv: "TV", heli: "Heli", gyro: "Gyro", chase: "Chase", first: "Helm", dolly: "Dolly Zoom",
};
const SPEEDS = [0.5, 1, 2];

export function syncRange(input: HTMLInputElement | null, value: number) {
  if (!input) return;
  const fraction = (value - Number(input.min)) / (Number(input.max) - Number(input.min));
  input.valueAsNumber = value;
  input.style.setProperty("--played", `${fraction * 100}%`);
}

export function ReplayOverlay({ game, ref }: { game: Game; ref: Ref<ReplayOverlayHandle> }) {
  const time = useRef<HTMLSpanElement>(null);
  const badge = useRef<HTMLSpanElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const resumeAfterDrag = useRef(false);
  const rp = game.replay;
  const lap = rp.activeLap;

  useImperativeHandle(ref, () => ({
    update({ replay }) {
      if (time.current) time.current.textContent = formatTime(replay.time);
      const label = replay.activeModeLabel.toUpperCase();
      if (badge.current && badge.current.textContent !== label) badge.current.textContent = label;
      syncRange(slider.current, replay.time);
    },
  }));

  const endSeek = () => {
    if (resumeAfterDrag.current) game.setReplayPlaying(true);
    resumeAfterDrag.current = false;
  };

  if (!lap) return null;
  return (
    <div className="hud replay-overlay pointer-events-none absolute inset-0">
      {rp.hideHud && <ReplayBrand />}
      <div className="replay-header absolute">
        {!rp.hideHud && (
          <div className="slab px-[1em] py-[0.7em]">
            <div className="flex items-center justify-between gap-[0.8em]">
              <div className="wide flex items-center gap-[0.45em] font-extrabold">
                <span className="rec-dot size-[0.58em] rounded-full bg-hot" /> REPLAY TV
              </div>
              <span ref={badge} className="bg-paper/12 px-[0.55em] py-[0.18em] text-[0.72em] font-bold tracking-wide">
                {rp.activeModeLabel.toUpperCase()}
              </span>
            </div>
            <div className="replay-track mt-[0.2em] text-[0.8em] text-mute">{game.track.name.replace("Sirkuit ", "")}</div>
            <div className="replay-lap mt-[0.5em] flex items-center justify-between gap-[1.25em] border-t-2 border-hot pt-[0.5em]">
              <div className="flex items-center gap-[0.5em] text-[0.8em] font-bold">
                LAP {lap.lapNumber}
                {lap.isBest && <span className="bg-hot px-[0.4em] text-[0.85em] font-extrabold text-paper">BEST</span>}
              </div>
              <span className="wide tnum text-[1.28em] font-extrabold leading-none">{formatTime(lap.duration)}</span>
            </div>
          </div>
        )}
        <div className="replay-actions pointer-events-auto flex items-center gap-1">
          {rp.hideHud ? (
            <button type="button" aria-label="Tampilkan kontrol" title="Tampilkan kontrol (H)" onClick={() => game.toggleReplayHud()}>
              <Eye size={17} />
            </button>
          ) : (
            <>
              <button type="button" className="photo-entry" aria-label="Mode Foto" title="Mode Foto (P)" onClick={() => game.enterPhotoMode()}>
                <Camera size={16} strokeWidth={2.4} /> Mode Foto <kbd>P</kbd>
              </button>
              {rp.laps.length > 1 && (
                <label className="replay-select">
                  <select aria-label="Pilih lap replay" value={lap.id} onChange={(e) => game.selectReplayLap(e.currentTarget.value)}>
                    {rp.laps.map((l) => <option key={l.id} value={l.id}>Lap {l.lapNumber}{l.isBest ? " (Best)" : ""}</option>)}
                  </select>
                  <ChevronDown size={14} />
                </label>
              )}
            </>
          )}
        </div>
      </div>

      {!rp.hideHud && (
        <div className="replay-strip pointer-events-auto absolute bg-ink/90">
          <div className="replay-timeline tnum flex items-center gap-3 font-bold">
            <span ref={time}>{formatTime(rp.time)}</span>
            <input
              ref={slider}
              type="range"
              min={0}
              max={lap.duration}
              step="any"
              defaultValue={rp.time}
              aria-label="Garis waktu replay"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                resumeAfterDrag.current = rp.playing;
                if (rp.playing) game.setReplayPlaying(false);
              }}
              onPointerUp={endSeek}
              onPointerCancel={endSeek}
              onLostPointerCapture={endSeek}
              onChange={(e) => game.seekReplay(e.currentTarget.valueAsNumber)}
              className="replay-range flex-1"
            />
            <span className="text-mute">{formatTime(lap.duration)}</span>
          </div>

          <div className="replay-toolbar flex items-center justify-between gap-1 whitespace-nowrap font-bold">
            <div className="replay-buttons">
              <button type="button" title="Mundur 3 detik" onClick={() => game.seekReplay(rp.time - 3)}>-3s</button>
              <button type="button" aria-label={rp.playing ? "Jeda" : "Putar"} title="Putar / Jeda (Spasi)"
                className="play" onClick={() => game.setReplayPlaying(!rp.playing)}>
                {rp.playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
              </button>
              <button type="button" title="Maju 3 detik" onClick={() => game.seekReplay(rp.time + 3)}>+3s</button>
            </div>

            <div className="replay-buttons replay-speeds">
              {SPEEDS.map((speed) => (
                <button type="button" key={speed} aria-pressed={rp.speed === speed} onClick={() => game.setReplaySpeed(speed)}>
                  {speed}x
                </button>
              ))}
            </div>
            <label className="replay-select speed-select">
              <select aria-label="Kecepatan replay" value={rp.speed} onChange={(e) => game.setReplaySpeed(Number(e.currentTarget.value))}>
                {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}x</option>)}
              </select>
              <ChevronDown size={14} />
            </label>

            <div className="replay-buttons replay-cameras">
              {REPLAY_MODES.map(({ id, label }) => (
                <button type="button" key={id} title={`${label} (C)`} aria-pressed={rp.mode === id} onClick={() => game.setReplayCamera(id)}>
                  {SHORT_NAMES[id]}
                </button>
              ))}
            </div>
            <label className="replay-select camera-select">
              <select aria-label="Kamera replay" value={rp.mode} onChange={(e) => game.setReplayCamera(e.currentTarget.value as ReplayModeId)}>
                {REPLAY_MODES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
              <ChevronDown size={14} />
            </label>

            <div className="replay-buttons">
              <button type="button" title="Sembunyikan HUD (H)" aria-label="Sembunyikan HUD" onClick={() => game.toggleReplayHud()}>
                <EyeOff size={16} />
              </button>
              <button type="button" className="resume" title="Lanjut balap (V)" onClick={() => game.exitReplay(true)}>
                Lanjut <kbd>V</kbd>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}