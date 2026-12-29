import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Camera, ChevronLeft, ChevronRight, Disc, Disc2, Minus, Plus, Zap, type LucideIcon } from "lucide-react";
import type { Game } from "./game/game.js";

type HoldAction = "left" | "right" | "throttle" | "brake" | "rearBrake";

/** Tampilkan tombol sentuh di perangkat layar sentuh (atau paksa via #touch untuk pengujian). */
function useTouchDevice() {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const check = () => {
      if (window.location.hash.includes("touch")) {
        setTouch(true);
        return;
      }
      const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
      const hasTouch = navigator.maxTouchPoints > 0 || "ontouchstart" in window;
      setTouch((coarse && hasTouch) || (hasTouch && Math.min(window.innerWidth, window.innerHeight) < 520));
    };
    check();
    window.addEventListener("resize", check);
    window.addEventListener("orientationchange", check);
    return () => {
      window.removeEventListener("resize", check);
      window.removeEventListener("orientationchange", check);
    };
  }, []);
  return touch;
}

const BTN =
  "flex flex-col items-center justify-center gap-0.5 rounded-2xl border font-sans backdrop-blur-sm transition-colors duration-75 select-none";

function HoldButton({
  game,
  action,
  label,
  Icon,
  className = "",
  activeClassName = "border-paper bg-paper text-ink",
}: {
  game: Game;
  action: HoldAction;
  label: string;
  Icon: LucideIcon;
  className?: string;
  activeClassName?: string;
}) {
  const [active, setActive] = useState(false);
  const pointers = useRef(new Set<number>());

  const set = (on: boolean) => {
    game.input.setTouch(action, on);
    setActive(on);
  };

  const down = (e: RPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* abaikan: fallback ke pointer leave/up biasa */
    }
    pointers.current.add(e.pointerId);
    if (navigator.vibrate) navigator.vibrate(8);
    if (!active) set(true);
  };
  const release = (e: RPointerEvent<HTMLButtonElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) set(false);
  };

  return (
    <button
      type="button"
      aria-label={label}
      className={`${BTN} ${className} ${active ? activeClassName : "border-white/25 bg-ink/65 text-paper"}`}
      style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
      onPointerDown={down}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <Icon className="size-8" strokeWidth={2.4} />
      <span className="text-[10px] font-extrabold tracking-wide">{label}</span>
    </button>
  );
}

function TapButton({
  game,
  tap,
  label,
  Icon,
  className = "",
}: {
  game: Game;
  tap: string;
  label: string;
  Icon: LucideIcon;
  className?: string;
}) {
  const [flash, setFlash] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      className={`${BTN} border-white/20 bg-ink/55 text-paper active:border-hot active:bg-hot active:text-ink ${flash ? "border-hot bg-hot/70 text-ink" : ""} ${className}`}
      style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
      onPointerDown={(e) => {
        e.preventDefault();
        game.input.tap(tap);
        setFlash(true);
        window.setTimeout(() => setFlash(false), 140);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Icon className="size-5" strokeWidth={2.4} />
      <span className="text-[9px] font-extrabold tracking-wide">{label}</span>
    </button>
  );
}

/**
 * Kontrol sentuh untuk mobile landscape.
 * Kiri: belok kiri/kanan. Kanan: rem belakang - rem depan - gas (dengan ikon).
 * Tengah: gigi -/+ (mode manual) dan ganti kamera.
 */
export function TouchControls({ game, active }: { game: Game; active: boolean }) {
  const isTouch = useTouchDevice();
  if (!isTouch || !active) return null;
  return (
    <div
      className="touch-controls pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between gap-2 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Kiri: belok kiri / kanan */}
      <div className="pointer-events-auto flex items-end gap-3">
        <HoldButton game={game} action="left" label="KIRI" Icon={ChevronLeft} className="h-20 w-20 max-[700px]:h-16 max-[700px]:w-16" />
        <HoldButton game={game} action="right" label="KANAN" Icon={ChevronRight} className="h-20 w-20 max-[700px]:h-16 max-[700px]:w-16" />
      </div>

      {/* Tengah: gigi manual + kamera */}
      <div className="tc-center pointer-events-auto mb-0.5 flex items-end gap-1.5">
        <TapButton game={game} tap="down" label="GIGI -" Icon={Minus} className="h-12 w-12 rounded-xl" />
        <TapButton game={game} tap="up" label="GIGI +" Icon={Plus} className="h-12 w-12 rounded-xl" />
        <TapButton game={game} tap="camera" label="KAMERA" Icon={Camera} className="h-12 w-12 rounded-xl" />
      </div>

      {/* Kanan: rem belakang - rem depan - gas */}
      <div className="pointer-events-auto flex items-end gap-2">
        <HoldButton
          game={game}
          action="rearBrake"
          label="REM BLK"
          Icon={Disc2}
          className="h-20 w-16 max-[700px]:h-16 max-[700px]:w-14"
          activeClassName="border-hot bg-hot/90 text-ink"
        />
        <HoldButton
          game={game}
          action="brake"
          label="REM DPN"
          Icon={Disc}
          className="h-20 w-16 max-[700px]:h-16 max-[700px]:w-14"
          activeClassName="border-hot bg-hot/90 text-ink"
        />
        <HoldButton
          game={game}
          action="throttle"
          label="GAS"
          Icon={Zap}
          className="h-24 w-[4.75rem] max-[700px]:h-20 max-[700px]:w-16"
          activeClassName="border-[#35c776] bg-[#35c776]/90 text-ink"
        />
      </div>
    </div>
  );
}
