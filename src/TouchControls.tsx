import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { ArrowUpFromLine, Camera, ChevronLeft, ChevronRight, ChevronsUp, Disc, Disc2, type LucideIcon } from "lucide-react";
import type { Game } from "./game/game.js";

type HoldAction = "left" | "right" | "throttle" | "brake" | "rearBrake" | "wheelie";

/** Tampilkan tombol sentuh di perangkat layar sentuh (atau paksa via #touch untuk pengujian). */
export function useTouchDevice() {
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
  "flex flex-col items-center justify-center gap-0.5 rounded-[18px] border font-sans shadow-[0_8px_24px_rgb(0_0_0/0.28)] backdrop-blur-md transition-colors duration-75 select-none";

function HoldButton({
  game,
  action,
  label,
  Icon,
  className = "",
  activeClassName = "border-paper bg-paper text-ink",
  iconOnly = false,
}: {
  game: Game;
  action: HoldAction;
  label: string;
  Icon: LucideIcon;
  className?: string;
  activeClassName?: string;
  iconOnly?: boolean;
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
      aria-pressed={active}
      data-pressed={active}
      className={`${BTN} ${className} ${active ? activeClassName : "border-white/25 bg-ink/65 text-paper"}`}
      style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
      onPointerDown={down}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <Icon className="size-8" strokeWidth={2.4} aria-hidden="true" />
      {!iconOnly && <span className="text-[10px] font-extrabold tracking-wide">{label}</span>}
    </button>
  );
}

export function TapButton({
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
      data-flash={flash}
      className={`${BTN} border-white/20 bg-ink/55 text-paper active:border-hot active:bg-hot active:text-paper ${flash ? "border-hot bg-hot/70 text-paper" : ""} ${className}`}
      style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
      onPointerDown={(e) => {
        e.preventDefault();
        game.input.tap(tap);
        setFlash(true);
        window.setTimeout(() => setFlash(false), 140);
      }}
      onClick={(e) => { if (e.detail === 0) game.input.tap(tap); }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Icon className="size-6 [@media(pointer:coarse)]:size-8" strokeWidth={2.4} />
      <span className="text-[11px] font-extrabold tracking-wide [@media(pointer:coarse)]:text-sm">{label}</span>
    </button>
  );
}

type LookPointer = { id: number; x: number; angle: number };

/** Di atas tengah: ketuk kamera untuk ganti mode, tahan/geser sisi kiri-kanan untuk orbit. */
function TouchCamera({ game }: { game: Game }) {
  const pointer = useRef<LookPointer | null>(null);
  const glanceTimer = useRef(0);
  useEffect(() => () => {
    window.clearTimeout(glanceTimer.current);
    game.input.setTouchLook(null);
  }, [game]);

  const down = (e: RPointerEvent<HTMLButtonElement>, angle: number) => {
    e.preventDefault();
    window.clearTimeout(glanceTimer.current);
    if (pointer.current) return;
    pointer.current = { id: e.pointerId, x: e.clientX, angle };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* fallback ke pointer leave */ }
    game.input.setTouchLook(angle);
    navigator.vibrate?.(8);
  };
  const move = (e: RPointerEvent<HTMLButtonElement>) => {
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) return;
    e.preventDefault();
    const distance = Math.min(180, Math.max(100, window.innerWidth * 0.24));
    game.input.setTouchLook(p.angle + ((p.x - e.clientX) / distance) * Math.PI);
  };
  const release = (e: RPointerEvent<HTMLButtonElement>) => {
    if (pointer.current?.id !== e.pointerId) return;
    pointer.current = null;
    game.input.setTouchLook(null);
  };
  const glance = (angle: number) => {
    // Aktivasi keyboard/pembaca layar tidak membuat PointerEvent: beri pandangan singkat.
    window.clearTimeout(glanceTimer.current);
    game.input.setTouchLook(angle);
    glanceTimer.current = window.setTimeout(() => {
      if (!pointer.current) game.input.setTouchLook(null);
    }, 850);
  };
  const lookButton = (side: "left" | "right") => {
    const left = side === "left";
    const Icon = left ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        aria-label={`Tahan atau geser untuk melihat ke ${left ? "kiri" : "kanan"}`}
        className="flex h-11 min-w-0 flex-1 flex-col items-center justify-center rounded-xl text-paper/80 transition-colors active:bg-paper/20 focus-visible:outline-2 focus-visible:outline-paper"
        style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
        onPointerDown={(e) => down(e, left ? Math.PI / 2 : -Math.PI / 2)}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onPointerLeave={(e) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) release(e); }}
        onClick={(e) => { if (e.detail === 0) glance(left ? Math.PI / 2 : -Math.PI / 2); }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Icon className="size-5" strokeWidth={2.3} aria-hidden="true" />
        <span className="text-[8px] font-extrabold tracking-wide">PUTAR</span>
      </button>
    );
  };

  return (
    <div
      className="touch-camera pointer-events-auto absolute left-1/2 top-[max(0.5rem,env(safe-area-inset-top))] z-30 flex h-12 w-[min(36vw,12rem)] -translate-x-1/2 items-center gap-1 rounded-2xl border border-paper/25 bg-ink/70 p-0.5 opacity-60 shadow-[0_8px_24px_rgb(0_0_0/0.35)] backdrop-blur-md"
      role="group"
      aria-label="Kamera: ketuk tengah untuk ganti mode, tahan atau geser kiri-kanan untuk memutar"
      onContextMenu={(e) => e.preventDefault()}
    >
      {lookButton("left")}
      <TapButton game={game} tap="camera" label="KAMERA" Icon={Camera} className="camera-switch h-11 w-14 shrink-0 rounded-xl border-hot/60 bg-hot/90 text-paper focus-visible:outline-2 focus-visible:outline-paper" />
      {lookButton("right")}
    </div>
  );
}

/**
 * Kontrol sentuh untuk mobile landscape.
 * Atas tengah: kamera dan orbit; bawah kiri: wheelie di antara belok; bawah kanan: rem dan gas.
 * Gigi manual tetap lewat keyboard.
 */
export function TouchControls({ game, active }: { game: Game; active: boolean }) {
  const isTouch = useTouchDevice();
  if (!isTouch || !active) return null;
  return (
    <>
      <TouchCamera game={game} />
      <div
        className="touch-controls pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between gap-2 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2"
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Belok dan wheelie berbagi satu rail; target sentuh tetap terpisah untuk multitouch. */}
        <div className="touch-steering pointer-events-auto flex items-center gap-2" role="group" aria-label="Belok dan wheelie">
          <HoldButton game={game} action="left" label="KIRI" Icon={ChevronLeft} className="touch-turn h-20 w-20 max-[700px]:h-16 max-[700px]:w-16" />
          <HoldButton game={game} action="wheelie" label="WHEELIE" Icon={ArrowUpFromLine} iconOnly
            className="touch-wheelie h-12 w-12 max-[700px]:h-11 max-[700px]:w-11"
            activeClassName="border-hot bg-hot text-paper" />
          <HoldButton game={game} action="right" label="KANAN" Icon={ChevronRight} className="touch-turn h-20 w-20 max-[700px]:h-16 max-[700px]:w-16" />
        </div>

        {/* Dua rem satu rail, gas terpisah agar mudah dikenali tanpa melihat. */}
        <div className="touch-pedals pointer-events-auto flex items-end gap-2" role="group" aria-label="Rem dan gas">
          <div className="touch-brakes flex items-center" role="group" aria-label="Rem depan dan belakang">
            <HoldButton
              game={game}
              action="rearBrake"
              label="REM BLK"
              Icon={Disc2}
              className="touch-brake h-20 w-16 max-[700px]:h-16 max-[700px]:w-14"
              activeClassName="border-[#ff451e] bg-[#ff451e]/90 text-paper"
            />
            <HoldButton
              game={game}
              action="brake"
              label="REM DPN"
              Icon={Disc}
              className="touch-brake h-20 w-16 max-[700px]:h-16 max-[700px]:w-14"
              activeClassName="border-[#ff451e] bg-[#ff451e]/90 text-paper"
            />
          </div>
          <HoldButton
            game={game}
            action="throttle"
            label="GAS"
            Icon={ChevronsUp}
            className="touch-gas h-24 w-[4.75rem] max-[700px]:h-20 max-[700px]:w-16"
            activeClassName="border-[#35c776] bg-[#35c776]/90 text-ink"
          />
        </div>
      </div>
    </>
  );
}
