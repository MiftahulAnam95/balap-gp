import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type TouchEvent as RTouchEvent } from "react";
import { ArrowUpFromLine, Camera, ChevronLeft, ChevronRight, Disc, Zap, type LucideIcon } from "lucide-react";
import type { Game } from "./game/game.js";
import type { ControlMode } from "./prefs";
import { driveSliderValueFromY, steeringSliderValueFromX, stickValueFromPoint } from "./game/analogControl.js";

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
  activeClassName = "border-paper bg-paper/50 text-ink",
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
  const touchPointers = useRef(new Set<number>());
  const touches = useRef(new Set<number>());
  const needsTouchFallback = action === "left" || action === "right" || action === "wheelie";
  // Melepas mode kontrol/jeda saat jari masih ditahan tidak boleh meninggalkan
  // gas/rem boolean aktif ketika tombolnya sudah tidak ada di layar.
  useEffect(() => () => {
    pointers.current.clear();
    touchPointers.current.clear();
    touches.current.clear();
    game.input.setTouch(action, false);
  }, [game, action]);

  const set = (on: boolean) => {
    game.input.setTouch(action, on);
    setActive(on);
  };
  const sync = () => set(pointers.current.size > 0 || touches.current.size > 0);

  const down = (e: RPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* abaikan: fallback ke pointer leave/up biasa */
    }
    pointers.current.add(e.pointerId);
    if (e.pointerType === "touch") touchPointers.current.add(e.pointerId);
    if (navigator.vibrate) navigator.vibrate(8);
    // Selalu tulis ulang input meski tampilan masih active: blur/gate bisa
    // memanggil input.clear() di antara dua sentuhan, dan lastSteer harus
    // mengikuti jari TERAKHIR saat kedua tombol ditahan.
    set(true);
  };
  const release = (e: RPointerEvent<HTMLButtonElement>) => {
    pointers.current.delete(e.pointerId);
    touchPointers.current.delete(e.pointerId);
    sync();
  };
  // Beberapa HP mengirim pointerdown terlambat/kehilangan pointer capture,
  // terutama di area gesture tepi kiri. Touchstart memberi belok/wheelie jalur
  // langsung; touchend membersihkan pointer sentuh yang tidak sempat selesai.
  const touchStart = (e: RTouchEvent<HTMLButtonElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) touches.current.add(e.changedTouches[i].identifier);
    set(true);
  };
  const touchEnd = (e: RTouchEvent<HTMLButtonElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) touches.current.delete(e.changedTouches[i].identifier);
    if (touches.current.size === 0) {
      for (const id of touchPointers.current) pointers.current.delete(id);
      touchPointers.current.clear();
    }
    sync();
  };

  return (
    <button
      type="button"
      aria-label={label}
      data-pressed={active}
      data-control={action}
      className={`${BTN} touch-drive-control ${className} ${active ? activeClassName : "border-white/25 text-paper"}`}
      style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
      onPointerDown={down}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onPointerLeave={(e) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) release(e); }}
      onTouchStart={needsTouchFallback ? touchStart : undefined}
      onTouchEnd={needsTouchFallback ? touchEnd : undefined}
      onTouchCancel={needsTouchFallback ? touchEnd : undefined}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <Icon className="size-8" strokeWidth={2.4} aria-hidden="true" />
      {!iconOnly && <span className="text-[10px] font-extrabold tracking-wide">{label}</span>}
    </button>
  );
}

/** Dua slider berpusat: belok horizontal, dan satu pedal gas/rem vertikal. */
function AxisSlider({ game, axis }: { game: Game; axis: "steer" | "drive" }) {
  const [value, setValue] = useState(0);
  const pointer = useRef<number | null>(null);
  const touch = useRef<number | null>(null);
  const track = useRef<HTMLSpanElement>(null);
  const apply = (amount: number) => {
    if (axis === "steer") game.input.setTouchStick(amount, 0);
    else {
      // Dua kanal input diperbarui bersamaan sebelum frame fisika berikutnya:
      // satu jari tidak bisa memberi gas dan rem sekaligus.
      game.input.setTouchAnalog("throttle", Math.max(0, amount));
      game.input.setTouchAnalog("brake", Math.max(0, -amount));
    }
    setValue(amount);
  };
  const reset = () => {
    pointer.current = null;
    touch.current = null;
    apply(0);
  };
  useEffect(() => {
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("blur", reset);
      // Jeda, ganti mode, atau keluar trek ketika jari masih ditahan.
      if (axis === "steer") game.input.setTouchStick(0, 0);
      else {
        game.input.setTouchAnalog("throttle", 0);
        game.input.setTouchAnalog("brake", 0);
      }
    };
  }, [game, axis]);
  const moveTo = (x: number, y: number) => {
    const rect = track.current?.getBoundingClientRect();
    if (!rect) return;
    apply(axis === "steer"
      ? steeringSliderValueFromX(x, rect.left, rect.width)
      : driveSliderValueFromY(y, rect.top, rect.height));
  };
  const release = (e: RPointerEvent<HTMLButtonElement>) => {
    if (pointer.current === e.pointerId) reset();
  };
  const lostCapture = (e: RPointerEvent<HTMLButtonElement>) => {
    if (pointer.current !== e.pointerId) return;
    if (touch.current !== null) pointer.current = null; // iOS masih punya touchmove
    else reset();
  };
  const touchEnd = (e: RTouchEvent<HTMLButtonElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === touch.current) reset();
    }
  };
  const percent = Math.round(Math.abs(value) * 100);
  const text = value === 0 ? "Netral"
    : `${value > 0 ? axis === "steer" ? "Kanan" : "Gas" : axis === "steer" ? "Kiri" : "Rem"} ${percent} persen`;
  return (
    <button
      type="button"
      role="slider"
      aria-label={axis === "steer" ? "Belok" : "Gas dan rem"}
      aria-orientation={axis === "steer" ? "horizontal" : "vertical"}
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={text}
      data-control={axis}
      data-direction={value > 0 ? axis === "steer" ? "right" : "gas" : value < 0 ? axis === "steer" ? "left" : "brake" : "neutral"}
      data-pressed={value !== 0}
      className={`${BTN} touch-drive-control touch-axis-slider ${axis === "steer" ? "touch-steer-slider" : "touch-drive-slider"} border-white/25 text-paper`}
      style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
      onPointerDown={(e) => {
        e.preventDefault();
        if (pointer.current !== null || touch.current !== null) return;
        pointer.current = e.pointerId;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* touchmove tetap tersedia */ }
        moveTo(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => { if (pointer.current === e.pointerId) { e.preventDefault(); moveTo(e.clientX, e.clientY); } }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={lostCapture}
      onPointerLeave={(e) => { if (touch.current === null && !e.currentTarget.hasPointerCapture(e.pointerId)) release(e); }}
      onTouchStart={(e) => {
        if (touch.current !== null) return;
        const finger = e.changedTouches[0];
        if (!finger) return;
        touch.current = finger.identifier;
        moveTo(finger.clientX, finger.clientY);
      }}
      onTouchMove={(e) => {
        for (let i = 0; i < e.changedTouches.length; i++) {
          const finger = e.changedTouches[i];
          if (finger.identifier === touch.current) moveTo(finger.clientX, finger.clientY);
        }
      }}
      onTouchEnd={touchEnd}
      onTouchCancel={touchEnd}
      onKeyDown={(e) => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        if (e.key === "Home") apply(0);
        else if (e.key === "End") apply(1);
        else if (axis === "steer" && (e.key === "ArrowLeft" || e.key === "ArrowRight"))
          apply(Math.max(-1, Math.min(1, value + (e.key === "ArrowRight" ? 0.1 : -0.1))));
        else if (axis === "drive" && (e.key === "ArrowUp" || e.key === "ArrowDown"))
          apply(Math.max(-1, Math.min(1, value + (e.key === "ArrowUp" ? 0.1 : -0.1))));
      }}
      onKeyUp={(e) => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "End"].includes(e.key)) reset(); }}
      onBlur={reset}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      {axis === "steer" ? (
        <span className="touch-steer-guide" aria-hidden="true">
          <span>KIRI</span>
          <span ref={track} className="touch-axis-track touch-axis-track--horizontal">
            <span className="touch-axis-center" />
            <span className="touch-axis-thumb" style={{ left: `${50 + value * 42}%` }} />
          </span>
          <span>KANAN</span>
        </span>
      ) : (
        <span className="touch-drive-guide" aria-hidden="true">
          <span className="touch-drive-guide-gas">GAS</span>
          <span ref={track} className="touch-axis-track touch-axis-track--vertical">
            <span className="touch-axis-center" />
            <span className="touch-axis-thumb" style={{ top: `${50 - value * 42}%` }} />
          </span>
          <span className="touch-drive-guide-brake">REM</span>
        </span>
      )}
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
      data-pressed={flash}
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

/** Stik virtual spring-center: horizontal untuk arah proporsional, tarik ke bawah untuk wheelie. */
function AnalogStick({ game }: { game: Game }) {
  const pointer = useRef<number | null>(null);
  const touch = useRef<number | null>(null);
  const base = useRef<HTMLButtonElement>(null);

  const reset = () => {
    pointer.current = null;
    touch.current = null;
    game.input.setTouchStick(0, 0);
    if (base.current) {
      base.current.style.setProperty("--stick-x", "0px");
      base.current.style.setProperty("--stick-y", "0px");
      base.current.dataset.pressed = "false";
      base.current.dataset.wheelie = "false";
    }
  };
  // Jeda, pergantian mode, hilang fokus tab, atau lepas di luar pad selalu
  // mengembalikan stik ke tengah. Jangan tinggalkan input belok/wheelie aktif.
  useEffect(() => {
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("blur", reset);
      game.input.setTouchStick(0, 0);
    };
  }, [game]);

  const moveTo = (clientX: number, clientY: number, button: HTMLButtonElement) => {
    const rect = button.getBoundingClientRect();
    // Thumb 45% dari diameter; pusatnya bisa bergeser hingga menyentuh ring.
    const travel = Math.min(rect.width, rect.height) * 0.275;
    const point = stickValueFromPoint(clientX, clientY,
      rect.left + rect.width / 2, rect.top + rect.height / 2, travel);
    game.input.setTouchStick(point.steer, point.wheelie);
    button.style.setProperty("--stick-x", `${point.x.toFixed(1)}px`);
    button.style.setProperty("--stick-y", `${point.y.toFixed(1)}px`);
    button.dataset.pressed = "true";
    button.dataset.wheelie = point.wheelie > 0.5 ? "true" : "false";
  };
  const release = (e: RPointerEvent<HTMLButtonElement>) => {
    if (pointer.current === e.pointerId) reset();
  };
  const lostCapture = (e: RPointerEvent<HTMLButtonElement>) => {
    if (pointer.current !== e.pointerId) return;
    if (touch.current !== null) pointer.current = null; // touchmove masih aktif di iOS
    else reset();
  };
  const touchStart = (e: RTouchEvent<HTMLButtonElement>) => {
    if (touch.current !== null) return;
    const first = e.changedTouches[0];
    if (!first) return;
    touch.current = first.identifier;
    moveTo(first.clientX, first.clientY, e.currentTarget);
  };
  const touchMove = (e: RTouchEvent<HTMLButtonElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const finger = e.changedTouches[i];
      if (finger.identifier === touch.current) moveTo(finger.clientX, finger.clientY, e.currentTarget);
    }
  };
  const touchEnd = (e: RTouchEvent<HTMLButtonElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === touch.current) reset();
    }
  };

  return (
    <button
      ref={base}
      type="button"
      aria-label="Stik analog: geser kiri kanan untuk belok, tarik ke bawah untuk wheelie"
      data-control="stick"
      data-pressed="false"
      data-wheelie="false"
      className="touch-analog"
      style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
      onPointerDown={(e) => {
        e.preventDefault();
        if (pointer.current !== null || touch.current !== null) return;
        pointer.current = e.pointerId;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* touchmove tetap tersedia */ }
        moveTo(e.clientX, e.clientY, e.currentTarget);
        navigator.vibrate?.(8);
      }}
      onPointerMove={(e) => { if (pointer.current === e.pointerId) moveTo(e.clientX, e.clientY, e.currentTarget); }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={lostCapture}
      onPointerLeave={(e) => { if (touch.current === null && !e.currentTarget.hasPointerCapture(e.pointerId)) release(e); }}
      onTouchStart={touchStart}
      onTouchMove={touchMove}
      onTouchEnd={touchEnd}
      onTouchCancel={touchEnd}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <span className="touch-analog-ring" aria-hidden="true" />
      <span className="touch-analog-thumb" aria-hidden="true" />
    </button>
  );
}

/** Dua tombol belok, slider horizontal + wheelie, atau satu stik Analog PS. */
export function SteeringControls({ game, mode = "current" }: { game: Game; mode?: ControlMode }) {
  return (
    <div className="touch-steering pointer-events-auto flex items-center gap-2" data-steering={mode === "analog" ? "analog" : mode === "slider" ? "slider" : "buttons"}>
      {mode === "analog" ? <AnalogStick game={game} /> : (
        <>
          {mode !== "slider" && <HoldButton game={game} action="left" label="KIRI" Icon={ChevronLeft} className="h-20 w-20 max-[700px]:h-16 max-[700px]:w-16" />}
          <HoldButton game={game} action="wheelie" label="WHEELIE" Icon={ArrowUpFromLine} iconOnly
            className="touch-wheelie h-12 w-12 max-[700px]:h-11 max-[700px]:w-11"
            activeClassName="border-hot bg-hot/50 text-paper" />
          {mode === "slider" ? <AxisSlider game={game} axis="steer" /> :
            <HoldButton game={game} action="right" label="KANAN" Icon={ChevronRight} className="h-20 w-20 max-[700px]:h-16 max-[700px]:w-16" />}
        </>
      )}
    </div>
  );
}

/**
 * Kontrol sentuh untuk mobile landscape.
 * Atas tengah: kamera dan orbit; kiri: tombol/stik/slider; kanan: rem dan gas atau satu slider gabungan.
 * Gigi manual tetap lewat keyboard.
 */
export function TouchControls({ game, active, isTouch, mode = "current" }: {
  game: Game; active: boolean; isTouch: boolean; mode?: ControlMode;
}) {
  if (!isTouch || !active) return null;
  return (
    <>
      <TouchCamera game={game} />
      <div
        className="touch-controls pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between gap-2 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2"
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Di portrait tetap seperti semula; landscape memakainya di dalam HUD kiri. */}
        <SteeringControls game={game} mode={mode} />

        {/* Slider: satu pedal atas gas / bawah rem. Mode current & Analog PS tetap dua tombol. */}
        <div className="pointer-events-auto flex items-end gap-2">
          {mode === "slider" ? (
            <AxisSlider game={game} axis="drive" />
          ) : (
            <>
              <HoldButton
                game={game}
                action="brake"
                label="REM"
                Icon={Disc}
                className="h-20 w-16 max-[700px]:h-16 max-[700px]:w-14"
                activeClassName="border-[#ff451e] bg-[#ff451e]/50 text-paper"
              />
              <HoldButton
                game={game}
                action="throttle"
                label="GAS"
                Icon={Zap}
                className="h-24 w-[4.75rem] max-[700px]:h-20 max-[700px]:w-16"
                activeClassName="border-[#35c776] bg-[#35c776]/50 text-ink"
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}
