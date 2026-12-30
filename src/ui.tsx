import type { ReactNode } from "react";

const CONTROLS: [string[], string][] = [
  [["W", "↑"], "Gas"],
  [["S", "↓"], "Rem"],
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
      className={
        "w-full px-5 py-3 text-left text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper " +
        (disabled
          ? "cursor-not-allowed bg-paper/5 text-mute/55"
          : primary
            ? "wide bg-hot text-paper hover:bg-paper hover:text-ink"
            : "bg-paper/10 text-paper hover:bg-paper/20")
      }
    >
      {children}
    </button>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="game-panel absolute inset-y-0 left-0 flex w-full max-w-[29rem] flex-col overflow-y-auto bg-ink/92 px-6 py-8 sm:px-10">
      <div className="panel-content my-auto shrink-0">{children}</div>
    </div>
  );
}

export function Controls() {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px]">
      {CONTROLS.map(([keys, label]) => (
        <div key={label} className="flex items-center justify-between gap-2">
          <dt className="text-mute">{label}</dt>
          <dd className="flex gap-1">
            {keys.map((k) => (
              <kbd key={k} className="key font-sans text-[12px]">
                {k}
              </kbd>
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
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
      <legend className="float-left font-semibold">{label}</legend>
      <div className="flex flex-wrap justify-end gap-1 rounded-xl bg-paper/10 p-1">
        {options.map(([text, v]) => (
          <button
            key={text}
            type="button"
            aria-pressed={v === value}
            onClick={(e) => {
              e.currentTarget.blur();
              onChange(v);
            }}
            className={
              "rounded-lg px-4 py-1.5 font-semibold outline-none transition-colors focus-visible:outline-2 focus-visible:outline-paper " +
              (v === value ? "bg-paper text-ink" : "text-paper/80 hover:bg-paper/10 hover:text-paper")
            }
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
