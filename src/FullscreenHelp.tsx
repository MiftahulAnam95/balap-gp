import { useEffect, useRef } from "react";
import { Maximize2 } from "lucide-react";

type Reason = "unsupported" | "installed" | "rejected";

/** Fullscreen API tidak sama dengan mode aplikasi iPhone. Jangan menjanjikan layar penuh jika API tak tersedia. */
export function FullscreenHelp({ reason, ios, onClose, onRetry }: {
  reason: Reason;
  ios: boolean;
  onClose: () => void;
  onRetry: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const closeLatest = useRef(onClose);
  closeLatest.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (reason === "rejected" ? retry : close).current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeLatest.current(); }
      if (event.key === "Tab") {
        const buttons = reason === "rejected" ? [retry.current, close.current] : [close.current];
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault(); last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first?.focus();
        }
      }
      // Input game mendengarkan window juga; jangan lepas jeda/pindah kamera
      // ketika pemain sedang membaca bantuan fullscreen.
      event.stopImmediatePropagation();
    };
    const onUp = (event: KeyboardEvent) => event.stopImmediatePropagation();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onUp, true);
      previous?.focus({ preventScroll: true });
    };
  }, [reason]);

  return (
    <section role="dialog" aria-modal="true" aria-labelledby="fullscreen-help-title" aria-describedby="fullscreen-help-description"
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#0c0f15]/95 px-[max(1rem,env(safe-area-inset-left))] py-[max(0.75rem,env(safe-area-inset-top))] text-center">
      <div className="m-auto flex w-full max-w-sm flex-col items-center rounded-2xl border border-paper/20 bg-[#141923] px-5 py-4 shadow-2xl">
        <Maximize2 size={25} className="text-hot" aria-hidden="true" />
        <h2 id="fullscreen-help-title" className="wide mt-3 text-lg font-extrabold">
          {reason === "installed" ? "Tampilan aplikasi aktif" : "Opsi layar penuh"}
        </h2>
        <p id="fullscreen-help-description" className="mt-2 text-xs leading-relaxed text-mute">
          {reason === "installed"
            ? "Game sedang dibuka dalam mode aplikasi tanpa bilah alamat browser. Tombol ini tidak dapat menutup mode aplikasi; buka situs di tab browser untuk kembali ke tampilan biasa. Indikator sistem masih dapat terlihat."
            : ios
              ? "Browser iPhone/iPad ini tidak dapat mengaktifkan layar penuh untuk halaman game melalui Fullscreen API. Untuk tampilan tanpa bilah alamat, buka situs di Safari, ketuk Bagikan → Tambahkan ke Layar Utama, lalu jalankan dari ikon. Bilah status atau indikator sistem masih dapat terlihat."
              : reason === "rejected"
                ? "Browser menolak permintaan layar penuh. Coba ketuk lagi, atau lanjutkan bermain dalam tab biasa."
                : "Browser ini tidak menyediakan Fullscreen API untuk halaman game. Anda tetap dapat bermain dalam tab biasa; memasang aplikasi dari browser dapat memberi tampilan tanpa bilah alamat."
          }
        </p>
        {reason === "rejected" && <button ref={retry} type="button" onClick={onRetry}
          className="mt-4 min-h-11 w-full rounded-xl bg-hot px-4 text-sm font-extrabold text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper">
          Coba lagi
        </button>}
        <button ref={close} type="button" onClick={onClose}
          className="mt-2 min-h-11 w-full rounded-xl border border-paper/25 px-4 text-sm font-bold text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper">
          {reason === "installed" ? "Tutup" : "Lanjutkan bermain"}
        </button>
      </div>
    </section>
  );
}
