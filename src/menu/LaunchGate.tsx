import { BrandWordmark } from "./ui";

const STEPS = ["Menyiapkan sesi", "Memasang rider", "Membuka lintasan", "Menuju grid"];

export function LaunchGate({
  mode,
  rider,
  track,
  progress,
  closing,
}: {
  mode: string;
  rider: string;
  track: string;
  progress: number;
  closing: boolean;
}) {
  const step = STEPS[Math.min(STEPS.length - 1, Math.floor(progress * STEPS.length))];
  const percent = Math.round(progress * 100);
  return (
    <section className={`gp-launch ${closing ? "is-closing" : ""}`} role="dialog" aria-modal="true" aria-labelledby="launch-title" aria-busy="true">
      <div className="gp-launch-card">
        <BrandWordmark compact />
        <p className="gp-launch-kicker">MASUK GAMEPLAY</p>
        <h2 id="launch-title" className="wide gp-launch-title">{mode}</h2>
        <p className="gp-launch-meta">{rider} · {track}</p>
        <div className="gp-launch-track" aria-hidden="true">
          <span style={{ transform: `scaleX(${Math.max(0.04, progress)})` }} />
        </div>
        <div className="gp-launch-status">
          <span>{step}</span>
          <b className="tnum">{percent}%</b>
        </div>
      </div>
    </section>
  );
}
