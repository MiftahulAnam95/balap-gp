import { BrandWordmark } from "./ui";

const STEPS = ["Menyiapkan sesi", "Memasang rider", "Membuka lintasan", "Menuju grid"];

export function LaunchGate({
  mode,
  rider,
  track,
  progress,
  loaded,
  total,
  closing,
  error,
  onRetry,
  onCancel,
}: {
  mode: string;
  rider: string;
  track: string;
  progress: number;
  loaded: number;
  total: number;
  closing: boolean;
  error: string | null;
  onRetry: () => void;
  onCancel?: () => void;
}) {
  const step = error ? "Aset belum lengkap" : total > 0 && loaded < total
    ? `Memuat model 3D asli · ${loaded}/${total}`
    : STEPS[Math.min(STEPS.length - 1, Math.floor(progress * STEPS.length))];
  const percent = Math.round(progress * 100);
  return (
    <section className={`gp-launch ${closing ? "is-closing" : ""}`} role={closing ? undefined : "dialog"}
      aria-modal={closing ? undefined : true} aria-hidden={closing} aria-labelledby={closing ? undefined : "launch-title"} aria-busy={!error && !closing}>
      <div className="gp-launch-card">
        <BrandWordmark compact />
        <p className="gp-launch-kicker">MASUK GAMEPLAY</p>
        <h2 id="launch-title" className="wide gp-launch-title">{mode}</h2>
        <p className="gp-launch-meta">{rider} · {track}</p>
        <div className="gp-launch-track" aria-hidden="true">
          <span style={{ transform: `scaleX(${Math.max(0.04, progress)})` }} />
        </div>
        <div className="gp-launch-status" role="status">
          <span>{step}</span>
          <b className="tnum">{percent}%</b>
        </div>
        {error && <p className="mt-3 text-xs leading-relaxed text-paper/80" role="alert">{error}</p>}
        {!closing && <div className="mt-4 flex items-center justify-end gap-4 text-xs font-bold">
          {error && <button type="button" onClick={onRetry} className="rounded-lg bg-hot px-4 py-2 text-paper focus-visible:outline-2 focus-visible:outline-paper">Coba lagi</button>}
          {onCancel && <button type="button" onClick={onCancel} className="rounded-lg border border-paper/30 px-4 py-2 text-paper/80 focus-visible:outline-2 focus-visible:outline-paper">Kembali ke menu</button>}
        </div>}
      </div>
    </section>
  );
}
