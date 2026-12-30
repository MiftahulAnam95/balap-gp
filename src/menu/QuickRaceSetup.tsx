import { LAP_CHOICES, RIVAL_COUNT, type RaceOptions } from "../game/race.js";
import type { RacingClass } from "../game/classes.js";
import { Segmented } from "../ui";

/** Batas atas persen, nama tingkat, dan penjelasan singkat perilaku AI. */
const LEVELS: [number, string, string][] = [
  [20, "Santai", "AI mengerem jauh lebih awal, menikung pelan, dan tidak membuka gas penuh. Cocok untuk belajar sirkuit."],
  [45, "Mudah", "AI masih menyisakan banyak grip di tikungan dan jarang ngotot saat disalip."],
  [65, "Menengah", "Lawan seimbang untuk pembalap yang sudah hafal titik rem."],
  [85, "Sulit", "Titik rem dalam, kecepatan tikungan tinggi, dan lebih gigih membalas salipan."],
  [100, "Legenda", "AI memakai hampir seluruh kemampuan motor. Satu kesalahan cukup untuk kehilangan posisi."],
];

export function difficultyLevel(percent: number) {
  const [, name, hint] = LEVELS.find(([max]) => percent <= max) ?? LEVELS[LEVELS.length - 1];
  return { name, hint };
}

const GRID = Array.from({ length: RIVAL_COUNT + 1 }, (_, i) => i + 1);

/** Opsi Quick Race: kesulitan AI dalam persen, jumlah lap, dan posisi start. */
export function RaceOptionsForm({ value, onChange, classId }: { value: RaceOptions; onChange: (v: RaceOptions) => void; classId: RacingClass }) {
  const level = difficultyLevel(value.difficulty);
  const solo = classId === "moto3";
  return (
    <>
      {!solo && <section aria-labelledby="pick-level" className="mt-7 short:mt-3">
        <div className="flex items-end justify-between gap-3">
          <h3 id="pick-level" className="text-lg font-bold short:text-sm">
            Kesulitan AI
          </h3>
          <output htmlFor="race-difficulty" className="wide tnum text-3xl font-extrabold leading-none text-hot short:text-xl">
            {value.difficulty}%
          </output>
        </div>
        <input
          id="race-difficulty"
          type="range"
          min={0}
          max={100}
          step={5}
          value={value.difficulty}
          onChange={(e) => onChange({ ...value, difficulty: Number(e.target.value) })}
          aria-labelledby="pick-level"
          aria-valuetext={`${value.difficulty} persen, ${level.name}`}
          className="mt-3 h-8 w-full cursor-pointer accent-hot short:mt-1.5 short:h-6"
        />
        <div className="flex justify-between text-[11px] font-semibold text-mute" aria-hidden="true">
          <span>0% · paling mudah</span>
          <span>100% · paling sulit</span>
        </div>
        <p className="mt-2.5 text-[13px] leading-relaxed text-mute short:mt-1 short:text-xs">
          <strong className="font-bold text-paper">{level.name}.</strong> {level.hint}
        </p>
      </section>}

      <section aria-label="Format balapan" className="mt-6 space-y-3 short:mt-3 short:space-y-2">
        <Segmented
          label="Jumlah lap"
          options={LAP_CHOICES.map((n): [string, number] => [String(n), n])}
          value={value.laps}
          onChange={(laps) => onChange({ ...value, laps })}
        />
        {solo ? (
          <p className="rounded-xl border border-paper/20 bg-paper/10 p-3 text-[13px] leading-relaxed text-paper/85 short:p-2 short:text-xs">
            Moto3 saat ini balapan solo: hanya Veda di grid P1, tanpa lawan AI. Rider Moto3 lain akan ditambahkan saat asetnya tersedia.
          </p>
        ) : (
          <>
            <Segmented
              label="Posisi start"
              options={GRID.map((n): [string, number] => [`P${n}`, n])}
              value={value.gridPos}
              onChange={(gridPos) => onChange({ ...value, gridPos })}
            />
            <p className="text-[13px] leading-relaxed text-mute short:hidden">
              Lima rider lain mengisi grid sebagai lawan AI dengan motor dan fisika yang sama denganmu.
            </p>
          </>
        )}
      </section>
    </>
  );
}
