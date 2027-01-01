import { Maximize2, Minimize2 } from "lucide-react";

/** Saat dirender, ikon tetap terlihat; hanya aksinya yang nonaktif bila API tak tersedia. */
export function FullscreenButton({ available, active, installed, onToggle, className, iconSize = 17 }: {
  available: boolean;
  active: boolean;
  installed: boolean;
  onToggle: () => void;
  className?: string;
  iconSize?: number;
}) {
  const on = active || installed;
  const label = installed ? "Aplikasi sudah layar penuh"
    : !available ? "Layar penuh tidak tersedia di tampilan ini"
      : active ? "Keluar layar penuh" : "Aktifkan layar penuh";
  return (
    <button
      type="button"
      className={className}
      onClick={onToggle}
      disabled={!available}
      aria-label={label}
      aria-pressed={on}
      title={label}
    >
      {on ? <Minimize2 size={iconSize} strokeWidth={2.2} aria-hidden="true" /> : <Maximize2 size={iconSize} strokeWidth={2.2} aria-hidden="true" />}
    </button>
  );
}
