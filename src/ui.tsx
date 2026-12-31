import { useId, type ReactNode } from "react";
import "./ui.css";

const CONTROLS: [string[], string][] = [
  [["W", "↑"], "Gas"],
  [["S"], "Rem depan"],
  [["↓"], "Wheelie berdiri (tahan bersama gas)"],
  [["A", "←"], "Belok kiri"],
  [["D", "→"], "Belok kanan"],
  [["Spasi"], "Rem belakang"],
  [["Shift", "E"], "Naik gigi"],
  [["Ctrl", "Q"], "Turun gigi"],
  [["C"], "Ganti kamera"],
  [["J"], "Putar ke kiri"],
  [["K"], "Lihat belakang"],
  [["L"], "Putar ke kanan"],
  [["V"], "Replay TV"],
  [["P"], "Mode Foto saat jeda / replay"],
  [["R"], "Reset posisi"],
  [["M"], "Suara"],
  [["Esc"], "Jeda"],
];

export function Button({
  children,
  onClick,
  primary,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        // lepas fokus supaya Spasi (rem belakang) tidak menekan tombol ini lagi
        e.currentTarget.blur();
        if (!disabled) onClick();
      }}
      className={`gp-ui-btn ${primary ? "is-primary" : ""}`}
    >
      <span>{children}</span>
      {!disabled && <span className="gp-ui-btn-icon" aria-hidden="true">↗</span>}
    </button>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="game-panel gp-ui-panel absolute inset-y-0 left-0 flex w-full max-w-[29rem] flex-col overflow-y-auto px-6 py-8 sm:px-9">
      <div className="gp-ui-panel-inner">{children}</div>
    </div>
  );
}

export function Controls() {
  return (
    <dl className="gp-ui-controls">
      {CONTROLS.map(([keys, label]) => (
        <div key={label} className="gp-ui-control-row">
          <dt>{label}</dt>
          <dd>
            {keys.map((k) => (
              <kbd key={k} className="gp-ui-keycap font-sans">{k}</kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Segmented<T extends string | boolean | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: [string, T][];
  value: T;
  onChange: (v: T) => void;
}) {
  const dense = options.length >= 5;
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className={`gp-segmented ${dense ? "is-dense" : ""}`}>
      <span id={labelId} className="gp-segmented-legend">{label}</span>
      <div className={`gp-segmented-track ${dense ? "is-dense" : ""}`}>
        {options.map(([text, v]) => (
          <button
            key={text}
            type="button"
            aria-pressed={v === value}
            onClick={(e) => {
              e.currentTarget.blur();
              onChange(v);
            }}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
