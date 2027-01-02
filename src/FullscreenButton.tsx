import { Maximize2, Minimize2 } from "lucide-react";

/** Ikon selalu dapat diketuk: jika API tidak ada, tampilkan petunjuk alih-alih tombol mati. */
export function FullscreenButton({ available, active, installed, onToggle, className, iconSize = 17 }: {
  available: boolean;
  active: boolean;
  installed: boolean;
  onToggle: () => void;
  className?: string;
  iconSize?: number;
}) {
  const on = active || installed;
  const label = installed ? "Info tampilan aplikasi"
    : !available ? "Opsi layar penuh"
      : active ? "Keluar layar penuh" : "Aktifkan layar penuh";
  return (
    <button
      type="button"
      data-fullscreen-toggle
      className={className}
      onClick={onToggle}
      aria-label={label}
      aria-pressed={available ? active : undefined}
      title={label}
    >
      {on ? <Minimize2 size={iconSize} strokeWidth={2.2} aria-hidden="true" /> : <Maximize2 size={iconSize} strokeWidth={2.2} aria-hidden="true" />}
    </button>
  );
}
