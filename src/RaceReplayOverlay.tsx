import { useImperativeHandle, useRef, type Ref } from "react";
import { Camera, ChevronDown, Eye, EyeOff, Flag, Pause, Play, Repeat } from "lucide-react";
import type { Game } from "./game/game.js";
import { REPLAY_MODES, type ReplayModeId } from "./game/replay.js";
import { formatTime } from "./game/lapTimer.js";
import { classLabel } from "./game/classes.js";
import { syncRange, type ReplayOverlayHandle } from "./ReplayOverlay";
import { ReplayBrand } from "./ReplayBrand";

const SHORT_NAMES: Record<ReplayModeId, string> = {
  tv: "TV", heli: "Heli", gyro: "Gyro", chase: "Chase", first: "Helm", dolly: "Dolly",
};
const SPEEDS = [0.5, 1, 2];
const code = (name: string) => (name.split(" ").pop() ?? name).slice(0, 3).toUpperCase();
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Replay Quick Race: seluruh peserta direkam; pemilih rider mengubah kamera yang mengikuti. */
export function RaceReplayOverlay({ game, ref }: { game: Game; ref: Ref<ReplayOverlayHandle> }) {
  const time = useRef<HTMLSpanElement>(null);
  const badge = useRef<HTMLSpanElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const focusLine = useRef<HTMLDivElement>(null);
  const resumeAfterDrag = useRef(false);
  const rp = game.replay;
  const clip = rp.raceClip;

  useImperativeHandle(ref, () => ({
    update(g) {
      const r = g.replay;
      if (time.current) time.current.textContent = formatTime(r.time);
      const label = r.activeModeLabel.toUpperCase();
      if (badge.current && badge.current.textContent !== label) badge.current.textContent = label;
      syncRange(slider.current, r.time);
      const row = r.raceOrder.find((x) => x.index === r.focusIndex);
      if (row && focusLine.current) {
        const text = `P${row.position} · ${row.finished ? "Finish" : `Lap ${row.lap}/${r.raceClip?.laps ?? 0}`} · #${row.info.number} ${row.info.name}`;
        if (focusLine.current.textContent !== text) focusLine.current.textContent = text;
      }
    },
  }));

  if (!clip) return null;
  const solo = clip.riders.length === 1;
  const playerFinish = clip.riders[0]?.finishTime ?? clip.duration;
  const winnerFinish = Math.min(...clip.riders.map((r) => r.finishTime ?? clip.duration));

  const endSeek = () => {
    if (resumeAfterDrag.current) game.setReplayPlaying(true);
    resumeAfterDrag.current = false;
  };
  const jump = (t: number, focus?: number) => {
    game.seekReplay(clamp(t, 0, clip.duration));
    if (focus !== undefined) game.setReplayFocus(focus);
  };
  const focusPasses = clip.events.filter((e) => e.type === "pass" && (e.by === rp.focusIndex || e.on === rp.focusIndex));
  const nextPass = () => {
    const passes = focusPasses;
    if (!passes.length) return;
    const next = passes.find((e) => e.t > rp.time + 0.4) ?? passes[0];
    jump(Math.max(0, next.t - 1.4), next.by);
  };

  // Penanda di garis waktu: finish semua rider + salipan yang melibatkan pemain.
  const markers = clip.events
    .filter((e) => e.type === "finish" || (e.type === "pass" && (e.by === 0 || e.on === 0)))
    .slice(-36);

  return (
    <div className="hud replay-overlay race-replay pointer-events-none absolute inset-0">
      {rp.hideHud && <ReplayBrand />}
      <div className="replay-header absolute">
        {!rp.hideHud && (
          <div className="slab px-[1em] py-[0.7em]">
            <div className="flex items-center justify-between gap-[0.8em]">
              <div className="wide flex items-center gap-[0.45em] font-extrabold">
                <span className="rec-dot size-[0.58em] rounded-full bg-hot" /> REPLAY QUICK RACE
              </div>
              <span ref={badge} className="bg-paper/12 px-[0.55em] py-[0.18em] text-[0.72em] font-bold tracking-wide">
                {rp.activeModeLabel.toUpperCase()}
              </span>
            </div>
            <div className="replay-track mt-[0.2em] text-[0.8em] text-mute">
              {classLabel(game.classId)} · {game.track.name.replace("Sirkuit ", "").replace(" International Circuit", "")} · {solo ? "Solo" : `AI ${clip.difficulty}%`} · {clip.laps} lap
            </div>
            <div ref={focusLine} className="replay-focus mt-[0.45em] border-t-2 border-hot pt-[0.45em] text-[0.82em] font-bold" />
            {!solo && <div className="replay-riders mt-[0.55em] flex flex-wrap gap-1" role="group" aria-label="Pilih rider yang diikuti">
              {clip.riders.map((r, i) => (
                <button
                  key={r.info.id}
                  type="button"
                  aria-pressed={rp.focusIndex === i}
                  title={`Ikuti #${r.info.number} ${r.info.name}`}
                  aria-label={`Ikuti #${r.info.number} ${r.info.name}`}
                  onClick={() => game.setReplayFocus(i)}
                  className="replay-rider pointer-events-auto"
                  style={{ ["--rider" as string]: r.info.main }}
                >
                  <span className="tnum font-extrabold">{r.info.number}</span>
                  <span className="replay-rider-code">{code(r.info.name)}</span>
                </button>
              ))}
            </div>}
          </div>
        )}
        <div className="replay-actions pointer-events-auto flex items-center gap-1">
          {rp.hideHud ? (
            <button type="button" aria-label="Tampilkan kontrol" title="Tampilkan kontrol (H)" onClick={() => game.toggleReplayHud()}>
              <Eye size={17} />
            </button>
          ) : (
            <button type="button" className="photo-entry" aria-label="Mode Foto" title="Mode Foto (P)" onClick={() => game.enterPhotoMode()}>
              <Camera size={16} strokeWidth={2.4} /> Mode Foto <kbd>P</kbd>
            </button>
          )}
        </div>
      </div>

      {!rp.hideHud && (
        <div className="replay-strip pointer-events-auto absolute bg-ink/90">
          <div className="replay-highlights flex items-center gap-1 text-[0.78em] font-bold">
            <button type="button" onClick={() => jump(0, 0)}>Start</button>
            {!solo && <button type="button" onClick={nextPass} disabled={!focusPasses.length} title={focusPasses.length ? "Lompat ke salipan berikutnya" : "Tidak ada salipan untuk rider ini"}><Repeat size={13} /> Salipan</button>}
            <button type="button" onClick={() => jump(Math.max(0, winnerFinish - 1.5), clip.riders.findIndex((r) => r.finishTime === winnerFinish))}>
              <Flag size={13} /> {solo ? "Finish" : "Menang"}
            </button>
            {!solo && <button type="button" onClick={() => jump(Math.max(0, playerFinish - 1.5), 0)}>Finish saya</button>}
          </div>
          <div className="replay-timeline tnum relative flex items-center gap-3 font-bold">
            <span ref={time}>{formatTime(rp.time)}</span>
            <div className="relative min-w-0 flex-1">
              <input
                ref={slider}
                type="range"
                min={0}
                max={clip.duration}
                step="any"
                defaultValue={rp.time}
                aria-label="Garis waktu replay balapan"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  resumeAfterDrag.current = rp.playing;
                  if (rp.playing) game.setReplayPlaying(false);
                }}
                onPointerUp={endSeek}
                onPointerCancel={endSeek}
                onLostPointerCapture={endSeek}
                onChange={(e) => game.seekReplay(e.currentTarget.valueAsNumber)}
                className="replay-range w-full"
              />
              <div className="replay-markers pointer-events-none absolute inset-x-0 top-1/2 h-0" aria-hidden="true">
                {markers.map((e, i) => (
                  <button
                    key={`${e.type}-${e.t}-${i}`}
                    type="button"
                    tabIndex={-1}
                    className={`replay-marker pointer-events-auto ${e.type === "finish" ? "finish" : ""}`}
                    style={{ left: `${(e.t / clip.duration) * 100}%` }}
                    title={e.type === "finish" ? `Finish P${e.position}` : "Salipan"}
                    onClick={() => jump(Math.max(0, e.t - 1), e.type === "pass" ? e.by : e.rider)}
                  />
                ))}
              </div>
            </div>
            <span className="text-mute">{formatTime(clip.duration)}</span>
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
              <button type="button" className="resume" title="Kembali ke hasil (V)" onClick={() => game.exitReplay(true)}>
                Hasil <kbd>V</kbd>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
