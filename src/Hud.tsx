import { useMemo, useRef, useImperativeHandle, type Ref } from "react";
import { Camera } from "lucide-react";
import type { Game } from "./game/game.js";
import { formatTime } from "./game/lapTimer.js";
import { TapButton, useTouchDevice } from "./TouchControls";

export type HudHandle = { update: (g: Game) => void };

const RPM_MAX = 18000;
const R = 88;
const CIRC = 2 * Math.PI * R;
const SWEEP = 0.75; // busur 270 derajat

function polar(frac: number, r: number) {
  const a = ((135 + frac * 270) * Math.PI) / 180;
  return [100 + Math.cos(a) * r, 100 + Math.sin(a) * r];
}

function Minimap({ track, dot }: { track: Game["track"]; dot: Ref<SVGGElement> }) {
  const map = useMemo(() => {
    let d = "";
    let pitD = "";
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < track.N; i += 6) {
      const x = track.px[i];
      const z = track.pz[i];
      d += `${d ? "L" : "M"}${x.toFixed(0)} ${z.toFixed(0)}`;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    if (track.pit) {
      const p = track.pit;
      const ds = track.length / track.N;
      for (let s = p.sEntry0; s <= p.sExit1; s += 6) {
        const sw = ((s % track.length) + track.length) % track.length;
        const i = Math.floor(sw / ds) % track.N;
        if (!p.active[i]) continue;
        const mid = (p.in[i] + p.out[i]) * 0.5;
        const x = track.px[i] - track.tz[i] * mid;
        const z = track.pz[i] + track.tx[i] * mid;
        pitD += `${pitD ? "L" : "M"}${x.toFixed(0)} ${z.toFixed(0)}`;
      }
    }
    const pad = 45;
    return { d: d + "Z", pitD, box: `${x0 - pad} ${z0 - pad} ${x1 - x0 + pad * 2} ${z1 - z0 + pad * 2}` };
  }, [track]);
  return (
    <svg viewBox={map.box} className="w-[14em]" aria-hidden="true">
      {map.pitD && <path d={map.pitD} fill="none" stroke="#0c0e13" strokeOpacity={0.7} strokeWidth={24} strokeLinejoin="round" strokeLinecap="round" />}
      <path d={map.d} fill="none" stroke="#0c0e13" strokeOpacity={0.8} strokeWidth={42} strokeLinejoin="round" />
      {map.pitD && <path d={map.pitD} fill="none" stroke="#a9adb6" strokeWidth={10} strokeLinejoin="round" strokeLinecap="round" />}
      <path d={map.d} fill="none" stroke="#f4f2ec" strokeWidth={17} strokeLinejoin="round" />
      <path d={`M${track.px[0]} ${track.pz[0] - 34}v68`} stroke="#ff3d14" strokeWidth={14} />
      <g ref={dot}>
        <circle r={27} fill="#ff3d14" stroke="#0c0e13" strokeWidth={9} />
      </g>
    </svg>
  );
}

function Row({ label, valueRef, tone = "" }: { label: string; valueRef: Ref<HTMLSpanElement>; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-[1.4em]">
      <span className="text-[0.72em] font-semibold text-mute">{label}</span>
      <span ref={valueRef} className={`tnum text-[1.12em] font-bold ${tone}`}>
        --:--.---
      </span>
    </div>
  );
}

export function Hud({
  game,
  ref,
  paused,
  replaying,
  hideReplayHud,
  hasReplay,
  onReset,
  onPause,
  onReplay,
}: {
  game: Game;
  ref: Ref<HudHandle>;
  paused: boolean;
  replaying: boolean;
  hideReplayHud: boolean;
  hasReplay: boolean;
  onReset: () => void;
  onPause: () => void;
  onReplay: () => void;
}) {
  const lap = useRef<HTMLSpanElement>(null);
  const time = useRef<HTMLDivElement>(null);
  const delta = useRef<HTMLDivElement>(null);
  const best = useRef<HTMLSpanElement>(null);
  const last = useRef<HTMLSpanElement>(null);
  const total = useRef<HTMLSpanElement>(null);
  const topSpeed = useRef<HTMLSpanElement>(null);
  const topSpeedVal = useRef(0);
  const speed = useRef<HTMLSpanElement>(null);
  const speedBar = useRef<HTMLDivElement>(null);
  const gear = useRef<SVGTextElement>(null);
  const rpm = useRef<SVGTextElement>(null);
  const arc = useRef<SVGCircleElement>(null);
  const gas = useRef<HTMLDivElement>(null);
  const brk = useRef<HTMLDivElement>(null);
  const dot = useRef<SVGGElement>(null);
  const wrong = useRef<HTMLDivElement>(null);
  const cache = useRef(new Map<Element, string>());
  const isTouch = useTouchDevice();

  // Ditulis langsung ke DOM tiap frame; React tidak me-render ulang saat balapan.
  useImperativeHandle(ref, () => ({
    update(g) {
      const text = (el: Element | null, v: string) => {
        if (el && cache.current.get(el) !== v) {
          cache.current.set(el, v);
          el.textContent = v;
        }
      };
      const isRep = g.phase === "replay";
      const { timer: t } = g;
      const p = isRep ? g.replay.sample : g.physics;
      const lapShown = isRep ? (g.replay.activeLap?.lapNumber ?? 1) : Math.max(1, t.lap);
      const curTime = isRep ? g.replay.time : t.lapTime;
      text(lap.current, String(lapShown));
      text(time.current, formatTime(curTime));
      text(best.current, formatTime(t.best));
      text(last.current, formatTime(t.last));
      text(total.current, formatTime(t.clock));
      // Top speed sesi: reset saat sesi baru dimulai (clock kembali ke 0).
      if (!isRep && t.clock < 0.05) topSpeedVal.current = 0;
      if (!isRep) topSpeedVal.current = Math.max(topSpeedVal.current, p.v * 3.6);
      text(topSpeed.current, `${Math.round(topSpeedVal.current)} km/h`);
      if (delta.current) {
        const show = !isRep && t.delta !== null;
        delta.current.style.visibility = show ? "visible" : "hidden";
        if (show) {
          const d = t.delta as number;
          text(delta.current, `${d < 0 ? "-" : "+"}${Math.abs(d).toFixed(3)}`);
          delta.current.style.backgroundColor = d <= 0 ? "#1b8a4c" : "#b3260d";
        }
      }
      const kmh = p.v * 3.6;
      text(speed.current, String(Math.round(kmh)));
      if (speedBar.current) speedBar.current.style.transform = `scaleX(${Math.min(1, kmh / 350).toFixed(3)})`;
      text(gear.current, String(p.gear));
      text(rpm.current, (Math.round(p.rpm / 100) * 100).toLocaleString("id-ID"));
      if (arc.current) {
        const f = Math.min(1, p.rpm / RPM_MAX);
        arc.current.style.strokeDashoffset = String(CIRC * SWEEP * (1 - f));
        arc.current.style.stroke = p.rpm > 16600 ? "#ff3d14" : "#f4f2ec";
      }
      if (gas.current) gas.current.style.transform = `scaleY(${p.throttle.toFixed(2)})`;
      if (brk.current) brk.current.style.transform = `scaleY(${Math.max(p.brakeF, p.brakeR * 0.6).toFixed(2)})`;
      dot.current?.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.z.toFixed(1)})`);
      if (wrong.current) wrong.current.style.display = !isRep && t.wrongWay ? "block" : "none";
    },
  }));

  const ticks = Array.from({ length: 10 }, (_, i) => i * 2);
  return (
    <div className={`hud pointer-events-none absolute inset-0 p-[1.6em] ${replaying ? "replay-hud" : ""} ${replaying && hideReplayHud ? "invisible" : ""}`}>
      {/* Kiri atas: lap */}
      <div className={`absolute left-[1.8em] top-[1.6em] ${paused || replaying ? "invisible" : ""}`}>
        <div className="slab w-[13em] px-[1.1em] pb-[0.9em] pt-[0.8em]">
          <div className="wide text-[1.05em] font-extrabold leading-tight">Time Attack</div>
          <div className="text-[0.76em] text-mute">{game.track.name.replace("Sirkuit ", "")}</div>
          <div className="mt-[0.6em] h-[2px] w-full bg-hot" />
          <div className="mt-[0.5em] flex items-end justify-between">
            <span className="pb-[0.35em] text-[0.72em] font-semibold text-mute">CURRENT LAP</span>
            <span ref={lap} className="wide tnum text-[2.9em] font-extrabold leading-[0.95]">1</span>
          </div>
        </div>
        <div className="pointer-events-auto mt-[0.5em] flex flex-wrap gap-[0.4em] text-[0.8em] font-semibold">
          <button type="button" onClick={onReset} className="bg-ink/85 px-[0.9em] py-[0.5em] transition-colors hover:bg-hot hover:text-paper">
            Reset sesi
          </button>
          <button type="button" onClick={onPause} className="bg-ink/85 px-[0.9em] py-[0.5em] transition-colors hover:bg-paper hover:text-ink">
            Jeda
          </button>
          {hasReplay && (
            <button
              type="button"
              onClick={onReplay}
              className="bg-hot px-[0.9em] py-[0.5em] font-extrabold text-paper transition-colors hover:bg-paper hover:text-ink [@media(pointer:coarse)]:min-h-9 [@media(pointer:coarse)]:text-xs"
            >
              Replay TV<span className="[@media(pointer:coarse)]:hidden"> [V]</span>
            </button>
          )}
        </div>
      </div>

      {/* Kanan atas: waktu */}
      <div className="hud-times absolute right-[1.8em] top-[1.4em] flex w-[13.5em] flex-col items-end">
        <div className="hud-shadow text-[0.72em] font-bold">LAP TIME</div>
        <div ref={time} className="wide tnum hud-shadow whitespace-nowrap text-[2.15em] font-extrabold leading-none">
          00:00.000
        </div>
        <div ref={delta} className="tnum mt-[0.4em] px-[0.8em] py-[0.15em] text-[1.05em] font-bold" style={{ visibility: "hidden" }}>
          +0.000
        </div>
        <div className="slab mt-[0.5em] w-full space-y-[0.25em] px-[1em] pb-[0.8em] pt-[0.7em]">
          <Row label="BEST LAP" valueRef={best} tone="text-hot" />
          <Row label="LAST LAP" valueRef={last} />
          <Row label="TOTAL TIME" valueRef={total} />
          <Row label="TOP SPEED" valueRef={topSpeed} />
        </div>
      </div>

      <div ref={wrong} className="wide absolute left-1/2 top-[30%] -translate-x-1/2 bg-hot px-[1em] py-[0.4em] text-[1.5em] font-extrabold text-paper" style={{ display: "none" }}>
        Salah arah
      </div>

      {/* Kiri bawah: kamera tepat di atas peta; keduanya naik di atas tombol belok di HP. */}
      <div className={`hud-map absolute bottom-[1.6em] left-[1.8em] ${paused ? "invisible" : ""}`}>
        {isTouch && !paused && !replaying && (
          <div className="pointer-events-auto mb-2">
            <TapButton
              game={game}
              tap="camera"
              label="KAMERA"
              Icon={Camera}
              className="h-12 w-12 rounded-xl [@media(pointer:coarse)]:h-[76px] [@media(pointer:coarse)]:w-[76px]"
            />
          </div>
        )}
        <Minimap key={game.trackId} track={game.track} dot={dot} />
      </div>

      {/* Kanan bawah: kecepatan, gigi, RPM — di HP digeser ke atas tombol gas/rem & diperkecil */}
      <div className="hud-instruments absolute bottom-[1.4em] right-[1.8em] flex items-end gap-[0.7em] [@media(pointer:coarse)]:bottom-[122px] [@media(pointer:coarse)]:right-[10px] [@media(pointer:coarse)]:origin-bottom-right [@media(pointer:coarse)]:scale-[0.58]">
        <div className="slab mb-[0.5em] w-[11.6em] px-[1em] pb-[0.9em] pt-[0.6em]">
          <div className="text-[0.72em] font-semibold text-mute">SPEED</div>
          <div className="flex items-baseline justify-end gap-[0.35em]">
            <span ref={speed} className="wide tnum text-[2.9em] font-extrabold leading-none">0</span>
            <span className="text-[0.8em] font-semibold text-mute">km/h</span>
          </div>
          <div className="mt-[0.55em] h-[0.3em] w-full bg-paper/20">
            <div ref={speedBar} className="h-full origin-left bg-paper" style={{ transform: "scaleX(0)" }} />
          </div>
        </div>
        <svg viewBox="0 0 200 200" className="size-[12.5em]" role="img" aria-label="Indikator RPM dan gigi">
          <circle cx={100} cy={100} r={98} fill="#0c0e13" fillOpacity={0.86} />
          <circle cx={100} cy={100} r={R} fill="none" stroke="#f4f2ec" strokeOpacity={0.17} strokeWidth={9} strokeDasharray={`${CIRC * SWEEP} ${CIRC}`} transform="rotate(135 100 100)" />
          <circle
            cx={100} cy={100} r={R} fill="none" stroke="#ff3d14" strokeOpacity={0.55} strokeWidth={9}
            strokeDasharray={`${CIRC * SWEEP * 0.08} ${CIRC}`} transform={`rotate(${135 + 270 * 0.92} 100 100)`}
          />
          <circle ref={arc} cx={100} cy={100} r={R} fill="none" stroke="#f4f2ec" strokeWidth={9} strokeDasharray={`${CIRC * SWEEP} ${CIRC}`} strokeDashoffset={CIRC * SWEEP} transform="rotate(135 100 100)" />
          {ticks.map((k) => {
            const [x, y] = polar(k / 18, 71);
            return (
              <text key={k} x={x} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill={k >= 16 ? "#ff3d14" : "#a9adb6"}>
                {k}
              </text>
            );
          })}
          <text x={100} y={67} textAnchor="middle" fontSize={11} fontWeight={600} fill="#a9adb6">GEAR</text>
          <text ref={gear} x={100} y={128} textAnchor="middle" fontSize={70} fontWeight={800} fill="#f4f2ec" className="wide">1</text>
          <text ref={rpm} x={100} y={166} textAnchor="middle" fontSize={19} fontWeight={700} fill="#f4f2ec" className="tnum">0</text>
          <text x={100} y={181} textAnchor="middle" fontSize={11} fontWeight={600} fill="#a9adb6">RPM</text>
        </svg>
        <div className="mb-[0.5em] flex h-[8em] gap-[0.3em]" aria-hidden="true">
          <div className="h-full w-[0.45em] bg-ink/75"><div ref={brk} className="h-full origin-bottom bg-hot" style={{ transform: "scaleY(0)" }} /></div>
          <div className="h-full w-[0.45em] bg-ink/75"><div ref={gas} className="h-full origin-bottom bg-[#35c776]" style={{ transform: "scaleY(0)" }} /></div>
        </div>
      </div>
    </div>
  );
}
