import { useImperativeHandle, useRef, type Ref } from "react";
import type { Game } from "./game/game.js";
import type { RaceRider } from "./game/race.js";

export type RaceHudHandle = { update: (g: Game) => void };

const LIGHTS = [0, 1, 2, 3, 4];

/** Kode tiga huruf ala papan waktu: "Marc Márquez" -> "MÁR". */
const code = (name: string) => (name.split(" ").pop() ?? name).slice(0, 3).toUpperCase();

function gapText(r: RaceRider, leader: RaceRider) {
  if (r === leader) return r.finished ? "FINISH" : "LEADER";
  if (Number.isNaN(r.gap)) return "+1 LAP";
  return `+${r.gap.toFixed(r.gap < 10 ? 3 : 1)}`;
}

/** Klasemen langsung (menggantikan kotak statistik lap di kanan atas saat Quick Race). */
export function RaceTower({ ref, count }: { ref: Ref<RaceHudHandle>; count: number }) {
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const names = useRef<(HTMLSpanElement | null)[]>([]);
  const gaps = useRef<(HTMLSpanElement | null)[]>([]);
  const cache = useRef<string[]>([]);

  useImperativeHandle(ref, () => ({
    update(g) {
      const race = g.race;
      if (!race) return;
      const leader = race.order[0];
      race.order.forEach((r, i) => {
        const gap = race.racing ? gapText(r, leader) : "";
        // Satu kunci per baris: DOM hanya disentuh saat isi baris benar-benar berubah.
        const key = `${r.info.id}|${gap}`;
        if (cache.current[i] === key) return;
        cache.current[i] = key;
        const row = rows.current[i];
        if (row) row.dataset.player = String(r.isPlayer);
        const bar = bars.current[i];
        if (bar) bar.style.backgroundColor = r.info.main;
        const name = names.current[i];
        if (name) name.textContent = `${code(r.info.name)} ${r.info.number}`;
        const cell = gaps.current[i];
        if (cell) cell.textContent = gap;
      });
    },
  }));

  return (
    <ol className="slab mt-[0.5em] w-full space-y-[0.12em] px-[0.6em] pb-[0.8em] pt-[0.55em] short:space-y-0 short:pb-[0.7em] short:pt-[0.35em]" aria-label="Klasemen balapan">
      {Array.from({ length: count }, (_, i) => (
        <li key={i}>
          <div
            ref={(el) => { rows.current[i] = el; }}
            className="flex items-center gap-[0.5em] rounded-[0.28em] px-[0.4em] py-[0.12em] data-[player=true]:bg-hot data-[player=true]:text-paper short:py-0"
          >
            <span className="tnum w-[1em] text-[0.82em] font-bold text-paper/70">{i + 1}</span>
            <span ref={(el) => { bars.current[i] = el; }} className="h-[1.05em] w-[0.32em] shrink-0 ring-1 ring-paper/40" />
            <span ref={(el) => { names.current[i] = el; }} className="wide flex-1 whitespace-nowrap text-[0.86em] font-extrabold" />
            <span ref={(el) => { gaps.current[i] = el; }} className="tnum text-[0.8em] font-semibold text-paper/85" />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Lampu start lima merah, tulisan GO, dan indikator slipstream di tengah atas layar. */
export function RaceSignals({ ref }: { ref: Ref<RaceHudHandle> }) {
  const box = useRef<HTMLDivElement>(null);
  const lamps = useRef<(HTMLSpanElement | null)[]>([]);
  const go = useRef<HTMLDivElement>(null);
  const draft = useRef<HTMLDivElement>(null);
  const state = useRef({ lights: -1, countdown: false, goUntil: 0, draft: false });

  useImperativeHandle(ref, () => ({
    update(g) {
      const race = g.race;
      if (!race) return;
      const s = state.current;
      const countdown = race.state === "countdown";
      if (s.countdown && !countdown) s.goUntil = performance.now() + 1300; // lampu padam
      if (countdown !== s.countdown || race.lights !== s.lights) {
        s.countdown = countdown;
        s.lights = race.lights;
        if (box.current) box.current.style.display = countdown ? "flex" : "none";
        lamps.current.forEach((lamp, i) => {
          if (lamp) lamp.dataset.on = String(i < race.lights);
        });
      }
      if (go.current) go.current.style.display = !countdown && performance.now() < s.goUntil ? "block" : "none";
      const drafting = race.racing && !race.player.finished && g.physics.draft > 0.3;
      if (drafting !== s.draft) {
        s.draft = drafting;
        if (draft.current) draft.current.style.display = drafting ? "block" : "none";
      }
    },
  }));

  return (
    <div className="race-signals absolute inset-x-0 top-[14%] flex flex-col items-center gap-[0.8em]">
      <div ref={box} role="img" aria-label="Lampu start" className="slab gap-[0.7em] px-[1.3em] pb-[1.2em] pt-[0.9em]" style={{ display: "none" }}>
        {LIGHTS.map((i) => (
          <span
            key={i}
            ref={(el) => { lamps.current[i] = el; }}
            className="size-[2.3em] rounded-full bg-paper/12 ring-2 ring-paper/20 data-[on=true]:bg-[#ff1a0a] data-[on=true]:shadow-[0_0_1.4em_#ff1a0a] data-[on=true]:ring-[#ff7a66]"
          />
        ))}
      </div>
      <div ref={go} className="wide rounded-xl bg-gain px-[0.9em] py-[0.1em] text-[3em] font-extrabold text-paper shadow-lg" style={{ display: "none" }}>
        GO!
      </div>
      <div ref={draft} className="wide rounded-lg border border-paper/20 bg-ink/85 px-[0.9em] py-[0.3em] text-[0.85em] font-extrabold tracking-[0.18em] text-paper backdrop-blur-md" style={{ display: "none" }}>
        SLIPSTREAM
      </div>
    </div>
  );
}
