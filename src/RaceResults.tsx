import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowUp, ArrowDown, Flag, Gauge, Minus, Play, RotateCcw, Swords, Timer, Trophy } from "lucide-react";
import type { Game } from "./game/game.js";
import { formatTime } from "./game/lapTimer.js";
import { classLabel, machineLabel } from "./game/classes.js";
import { raceSessionLabel } from "./game/raceConditions.js";
import type { RaceRider } from "./game/race.js";
import "./results.css";

const MEDALS = ["gold", "silver", "bronze"];
const CONFETTI_COLORS = ["#ff451e", "#f5c542", "#f4f2ec", "#2f7bff", "#35c776"];

/** Waktu pemenang, selisih terhadapnya, atau status rider yang belum melintas garis. */
function resultText(r: RaceRider, winner: RaceRider, done: boolean) {
  if (!r.finished) return done ? `+${Math.max(1, winner.lapsDone - r.lapsDone)} lap` : "Masih balapan";
  if (r === winner) return formatTime(r.finishTime);
  if (r.lapsDone < winner.lapsDone) return `+${winner.lapsDone - r.lapsDone} lap`;
  return `+${((r.finishTime ?? 0) - (winner.finishTime ?? 0)).toFixed(3)}`;
}

/** Jumlah posisi yang direbut (+) atau hilang (−) dibanding posisi start. */
function Gain({ value }: { value: number }) {
  const Icon = value > 0 ? ArrowUp : value < 0 ? ArrowDown : Minus;
  return (
    <span className={`results-gain ${value > 0 ? "up" : value < 0 ? "down" : ""}`}>
      <Icon size="0.9em" strokeWidth={3} aria-hidden="true" />
      {value !== 0 && Math.abs(value)}
      <span className="sr-only">{value > 0 ? "posisi naik" : value < 0 ? "posisi turun" : "posisi tetap"}</span>
    </span>
  );
}

function Stat({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: ReactNode; note?: ReactNode; tone?: string }) {
  return (
    <div className={`results-stat ${tone ?? ""}`}>
      <div className="results-stat-label">
        {icon}
        {label}
      </div>
      <div className="results-stat-value wide tnum">{value}</div>
      {note && <div className="results-stat-note">{note}</div>}
    </div>
  );
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: `${(i * 37.7) % 100}%`,
        background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        animationDelay: `${((i * 0.137) % 2.4).toFixed(2)}s`,
        animationDuration: `${(3.2 + ((i * 0.61) % 2.6)).toFixed(2)}s`,
      })),
    [],
  );
  return (
    <div className="results-confetti" aria-hidden="true">
      {pieces.map((style, i) => (
        <span key={i} style={style} />
      ))}
    </div>
  );
}

/** Hasil akhir layar penuh. Balapan tetap berjalan di belakang sampai semua rider melintas garis. */
export function RaceResults({ game, onRestart, onMenu }: { game: Game; onRestart: () => void; onMenu: () => void }) {
  const [, tick] = useState(0);
  const root = useRef<HTMLElement>(null);
  const race = game.race;
  const done = race?.done ?? true;

  useEffect(() => {
    if (done) return;
    const id = window.setInterval(() => tick((n) => n + 1), 400);
    return () => window.clearInterval(id);
  }, [done]);
  // Fokus ke panel, bukan tombol: Spasi yang masih ditahan saat finish tidak boleh menekan apa pun.
  useEffect(() => root.current?.focus({ preventScroll: true }), []);

  if (!race) return null;
  const me = race.player;
  const order = race.order;
  const winner = order[0];
  const solo = order.length === 1;
  const headline = solo ? "Finis!" : me.position === 1 ? "Menang!" : me.position <= 3 ? "Podium!" : "Finis";
  const gained = me.grid - me.position;
  const fastest = Math.min(...order.map((r) => r.bestLap ?? Infinity));
  const fastestRider = order.find((r) => r.bestLap === fastest);
  // Grafik lap: batang terpanjang = lap terlambat, lap terbaik 38% lebih pendek.
  const slowestLap = Math.max(...me.lapTimes, 0);
  const bestOwn = me.bestLap ?? 0;
  const spread = Math.max(0.001, slowestLap - bestOwn);
  const replayReady = game.hasReplay;
  const press = (action: () => void) => (e: { currentTarget: HTMLButtonElement }) => {
    e.currentTarget.blur();
    action();
  };
  // Susunan podium seperti aslinya: P2 di kiri, P1 di tengah, P3 di kanan.
  const podium = [1, 0, 2].map((i) => ({ place: i + 1, rider: order[i] })).filter((p) => p.rider);

  return (
    <section ref={root} tabIndex={-1} className="results" role="dialog" aria-modal="true" aria-labelledby="results-title">
      {!solo && me.position <= 3 && <Confetti />}
      <div className="results-frame">
        <header className="results-header">
          <div>
            <p className="results-kicker wide">
              <Flag size="1.1em" strokeWidth={2.6} aria-hidden="true" />
              {raceSessionLabel(game.condition)} · {classLabel(game.classId)} · {game.track.name.replace("Sirkuit ", "")} · {race.laps} lap · {solo ? "Solo" : `AI ${race.difficulty}%`}
            </p>
            <h2 id="results-title" className="results-title wide">
              {headline}
            </h2>
            <p className="results-subtitle">
              {solo ? `${me.info.name} menyelesaikan ${race.laps} lap tanpa lawan AI.` : (
                <>Start P{me.grid}, finis P{me.position}{gained > 0 ? ` · merebut ${gained} posisi` : gained < 0 ? ` · kehilangan ${-gained} posisi` : " · posisi bertahan"}</>
              )}
            </p>
          </div>
          {!solo && (
            <div className={`results-place wide tnum ${MEDALS[me.position - 1] ?? ""}`} aria-label={`Posisi ${me.position} dari ${order.length}`}>
              P{me.position}
              <small>/{order.length}</small>
            </div>
          )}
        </header>

        <div className={`results-main ${solo ? "solo" : ""}`}>
          <div className="results-left">
            {solo ? (
              <div className="results-solo-rider" style={{ "--livery": me.info.main } as CSSProperties}>
                <span className="results-solo-number wide tnum">#{me.info.number}</span>
                <div>
                  <strong className="wide">{me.info.name}</strong>
                  <p>{machineLabel(game.classId)} · Balapan solo selesai</p>
                </div>
              </div>
            ) : (
              <ol className="results-podium" aria-label="Podium">
                {podium.map(({ place, rider }) => (
                  <li
                    key={place}
                    className={`results-step p${place} ${MEDALS[place - 1]} ${rider.isPlayer ? "me" : ""}`}
                    style={{ "--livery": rider.info.main } as CSSProperties}
                  >
                    {place === 1 && <Trophy className="results-trophy" strokeWidth={2.2} aria-hidden="true" />}
                    <div className="results-badge wide tnum">{rider.info.number}</div>
                    <div className="results-name">{rider.info.name}</div>
                    <div className="results-time tnum">{rider.finished ? resultText(rider, winner, done) : "…"}</div>
                    <div className="results-block wide">
                      <span>{place}</span>
                      {rider.isPlayer && <em>Kamu</em>}
                    </div>
                  </li>
                ))}
              </ol>
            )}

            <div className="results-stats">
              <Stat
                icon={<Timer size="1.1em" aria-hidden="true" />}
                label="Lap terbaikmu"
                value={formatTime(me.bestLap)}
                tone={me.bestLap !== null && me.bestLap === fastest ? "fastest" : ""}
                note={me.bestLap !== null && me.bestLap === fastest ? "Lap tercepat balapan" : undefined}
              />
              <Stat icon={<Gauge size="1.1em" aria-hidden="true" />} label="Top speed" value={`${Math.round(me.topSpeed * 3.6)}`} note="km/h" />
              {!solo && <Stat icon={<Swords size="1.1em" aria-hidden="true" />} label="Salipan" value={me.passes} note={`disalip ${me.passed}×`} />}
              <Stat icon={<Flag size="1.1em" aria-hidden="true" />} label="Total waktu" value={formatTime(me.finishTime)} />
            </div>

            {me.lapTimes.length > 1 && (
              <div className="results-laps" aria-label="Waktu tiap lap">
                {me.lapTimes.map((time, i) => (
                  <div key={i} className={`results-lap ${time === bestOwn ? "best" : ""}`}>
                    <span>Lap {i + 1}</span>
                    <i style={{ width: `${100 - ((slowestLap - time) / spread) * 38}%` }} />
                    <b className="tnum">{formatTime(time)}</b>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="results-board">
            <table className="tnum">
              <caption className="sr-only">{solo ? "Hasil balapan solo" : "Klasemen balapan"}</caption>
              <thead>
                <tr>
                  {!solo && <th scope="col">Pos</th>}
                  <th scope="col">Rider</th>
                  <th scope="col" className="num">Waktu</th>
                  <th scope="col" className="num">Best lap</th>
                  <th scope="col" className="num results-wide-only">Top</th>
                  {!solo && <th scope="col" className="num">+/−</th>}
                </tr>
              </thead>
              <tbody>
                {order.map((r, i) => (
                  <tr
                    key={r.info.id}
                    className={r.isPlayer ? "me" : ""}
                    style={{ "--livery": r.info.main, animationDelay: `${0.25 + i * 0.07}s` } as CSSProperties}
                  >
                    {!solo && <td>
                      <span className={`results-pos ${MEDALS[i] ?? ""}`}>{i + 1}</span>
                    </td>}
                    <th scope="row">
                      <span className="results-number wide">{r.info.number}</span>
                      <span className="results-rider">{r.info.name}</span>
                    </th>
                    <td className="num">{resultText(r, winner, done)}</td>
                    <td className={`num ${r.bestLap !== null && r.bestLap === fastest ? "fastest" : ""}`}>{formatTime(r.bestLap)}</td>
                    <td className="num results-wide-only">{Math.round(r.topSpeed * 3.6)}</td>
                    {!solo && <td className="num">{r.finished || done ? <Gain value={r.grid - (i + 1)} /> : "–"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {!solo && fastestRider && (
              <p className="results-fastest">
                <Timer size="1.15em" aria-hidden="true" />
                <span>Lap tercepat</span>
                <strong>
                  #{fastestRider.info.number} {fastestRider.info.name}
                </strong>
                <b className="tnum">{formatTime(fastest)}</b>
              </p>
            )}
          </div>
        </div>

        <footer className="results-actions">
          <button type="button" className="primary wide" disabled={!replayReady} onClick={press(() => game.enterReplay())}>
            <Play size="1.1em" fill="currentColor" aria-hidden="true" />
            {!done ? "Menunggu rider lain…" : replayReady ? "Replay balapan" : "Menyiapkan replay…"}
          </button>
          <button type="button" onClick={press(onRestart)}>
            <RotateCcw size="1.1em" aria-hidden="true" />
            Balapan ulang
          </button>
          <button type="button" onClick={press(onMenu)}>
            Kembali ke menu
          </button>
        </footer>
      </div>
    </section>
  );
}
