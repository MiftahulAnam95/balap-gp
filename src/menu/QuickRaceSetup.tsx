import { Info, SlidersHorizontal } from "lucide-react";
import { LAP_CHOICES, RIVAL_COUNT, type RaceOptions } from "../game/race.js";
import { classLabel, type RacingClass } from "../game/classes.js";
import { ridersForClass } from "../game/riders.js";
import { Segmented } from "../ui";
import { SectionHeading } from "./ui";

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
export function RaceOptionsForm({ value, onChange, classId, index = "04" }: { value: RaceOptions; onChange: (v: RaceOptions) => void; classId: RacingClass; index?: string }) {
  const level = difficultyLevel(value.difficulty);
  const riders = ridersForClass(classId);
  const solo = riders.length === 1;
  return (
    <section className="gp-setup-group gp-race-config" aria-label="Pengaturan balapan">
      <SectionHeading index={index} title="Pengaturan balapan" trailing={<span className="gp-setup-tag">{solo ? `${classLabel(classId).toUpperCase()} SOLO` : `${RIVAL_COUNT} LAWAN AI`}</span>} />
      {!solo && (
        <div className="gp-difficulty-card">
          <div className="gp-difficulty-top">
            <div>
              <small>KESULITAN LAWAN</small>
              <strong>{level.name}</strong>
            </div>
            <output htmlFor="race-difficulty" className="wide tnum">{value.difficulty}<span>%</span></output>
          </div>
          <input
            id="race-difficulty"
            type="range"
            min={0}
            max={100}
            step={5}
            value={value.difficulty}
            onChange={(e) => onChange({ ...value, difficulty: Number(e.target.value) })}
            aria-label="Kesulitan AI"
            aria-valuetext={`${value.difficulty} persen, ${level.name}`}
            style={{ ["--range-fill" as string]: `${value.difficulty}%` }}
            className="gp-difficulty-slider"
          />
          <div className="gp-difficulty-scale tnum" aria-hidden="true"><span>0% · Santai</span><span>100% · Legenda</span></div>
          <p className="gp-difficulty-hint">{level.hint}</p>
        </div>
      )}
      <div className="gp-race-option-stack">
        <div className="gp-race-option">
          <Segmented label="Jumlah lap" options={LAP_CHOICES.map((n): [string, number] => [String(n), n])} value={value.laps} onChange={(laps) => onChange({ ...value, laps })} />
        </div>
        {!solo && (
          <div className="gp-race-option">
            <Segmented label="Grid start" options={GRID.map((n): [string, number] => [`P${n}`, n])} value={value.gridPos} onChange={(gridPos) => onChange({ ...value, gridPos })} />
          </div>
        )}
      </div>
      {solo ? (
        <div className="gp-solo-note"><Info size={15} strokeWidth={2} aria-hidden="true" /><span>Balapan {classLabel(classId)} saat ini berjalan solo di posisi P1 bersama {riders[0].name}.</span></div>
      ) : (
        <div className="gp-solo-note is-subtle"><SlidersHorizontal size={14} strokeWidth={2} aria-hidden="true" /><span>Empat rider lain mengisi grid dengan motor dan livery pabrikan masing-masing.</span></div>
      )}
    </section>
  );
}
