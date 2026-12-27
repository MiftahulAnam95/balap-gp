import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { HudData, HudHandle } from './game';
import { formatTime } from './timing';
import { REDLINE } from './physics';
import type { Track } from './track';

const FONT = '"Barlow Condensed", "Arial Narrow", Arial, sans-serif';
const TACH = 250;
const MAP = 170;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

function drawTach(g: CanvasRenderingContext2D, S: number, d: HudData) {
  g.clearRect(0, 0, S, S);
  const cx = S / 2;
  const cy = S / 2;
  const R = S * 0.4;
  const a0 = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  const f = clamp(d.rpm / REDLINE, 0, 1);

  g.beginPath();
  g.arc(cx, cy, R + S * 0.075, 0, Math.PI * 2);
  g.fillStyle = 'rgba(8,10,14,0.84)';
  g.fill();

  g.lineWidth = S * 0.055;
  g.lineCap = 'butt';
  g.beginPath();
  g.arc(cx, cy, R, a0, a0 + sweep);
  g.strokeStyle = 'rgba(255,255,255,0.16)';
  g.stroke();
  const seg = (from: number, to: number, color: string) => {
    if (to <= from) return;
    g.beginPath();
    g.arc(cx, cy, R, a0 + sweep * from, a0 + sweep * to);
    g.strokeStyle = color;
    g.stroke();
  };
  seg(0, Math.min(f, 0.8), '#f4f6f8');
  seg(0.8, Math.min(f, 0.92), '#ffd400');
  seg(0.92, f, '#ff2a1a');

  // skala RPM (x1000)
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let k = 0; k <= 16; k++) {
    const a = a0 + sweep * (k / 16.5);
    const major = k % 4 === 0;
    const r1 = R - S * 0.035;
    const r2 = R - S * (major ? 0.062 : 0.05);
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    g.strokeStyle = k >= 15 ? '#ff2a1a' : 'rgba(255,255,255,0.85)';
    g.lineWidth = major ? 2.5 : 1.2;
    g.stroke();
    if (major) {
      g.fillStyle = k >= 16 ? '#ff2a1a' : 'rgba(255,255,255,0.8)';
      g.font = `600 ${S * 0.036}px ${FONT}`;
      g.fillText(String(k), cx + Math.cos(a) * (R - S * 0.092), cy + Math.sin(a) * (R - S * 0.092));
    }
  }

  // lampu shift
  const leds = 8;
  const lit = clamp((f - 0.8) / 0.17, 0, 1) * leds;
  const flash = f > 0.975 && Math.floor(performance.now() / 70) % 2 === 0;
  for (let k = 0; k < leds; k++) {
    const on = flash || k < lit;
    g.beginPath();
    g.arc(cx + (k - (leds - 1) / 2) * S * 0.046, cy - R * 0.66, S * 0.015, 0, Math.PI * 2);
    g.fillStyle = on ? (flash ? '#ff2a1a' : k < 4 ? '#39ff14' : k < 6 ? '#ffd400' : '#ff2a1a') : 'rgba(255,255,255,0.14)';
    g.fill();
  }

  // kecepatan
  g.fillStyle = '#ffffff';
  g.font = `italic 700 ${S * 0.16}px ${FONT}`;
  g.fillText(String(Math.round(d.speed)), cx, cy - R * 0.2);
  g.font = `600 ${S * 0.04}px ${FONT}`;
  g.fillStyle = 'rgba(255,255,255,0.72)';
  g.fillText('km/h', cx, cy - R * 0.2 + S * 0.05);

  // gigi
  g.fillStyle = '#ffffff';
  g.font = `italic 700 ${S * 0.21}px ${FONT}`;
  g.fillText(String(d.gear), cx, cy + R * 0.38);

  g.font = `600 ${S * 0.042}px ${FONT}`;
  g.fillStyle = 'rgba(255,255,255,0.78)';
  g.fillText(`${Math.round(d.rpm)} RPM`, cx, cy + R * 0.62);
  g.fillText(`LEAN ${Math.round(d.lean)}°`, cx, cy + R * 0.78);

  // throttle & rem
  const barH = R * 0.8;
  const bx = cx + R * 1.02;
  const by = cy + R * 0.55;
  g.fillStyle = 'rgba(8,10,14,0.6)';
  g.fillRect(bx - 3, by - barH - 3, S * 0.026 + 6, barH + 6);
  g.fillRect(bx + S * 0.045 - 3, by - barH - 3, S * 0.026 + 6, barH + 6);
  g.fillStyle = '#39ff14';
  g.fillRect(bx, by - barH * clamp(d.throttle, 0, 1), S * 0.026, barH * clamp(d.throttle, 0, 1));
  g.fillStyle = '#ff2a1a';
  g.fillRect(bx + S * 0.045, by - barH * clamp(d.brake, 0, 1), S * 0.026, barH * clamp(d.brake, 0, 1));
}

interface Props {
  track: Track;
  onResetSession: () => void;
}

export const Hud = forwardRef<HudHandle, Props>(function Hud({ track, onResetSession }, ref) {
  const lapRef = useRef<HTMLSpanElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const lapTimeRef = useRef<HTMLSpanElement>(null);
  const lastRef = useRef<HTMLSpanElement>(null);
  const bestRef = useRef<HTMLSpanElement>(null);
  const totalRef = useRef<HTMLSpanElement>(null);
  const msgRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const tachRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const cache = useRef<Record<string, string>>({});
  const mapCache = useRef<{
    off: HTMLCanvasElement;
    sx: (x: number) => number;
    sy: (z: number) => number;
    dpr: number;
  } | null>(null);
  const msgTimer = useRef(0);

  const setText = (key: string, el: HTMLElement | null, v: string) => {
    if (cache.current[key] !== v && el) {
      cache.current[key] = v;
      el.textContent = v;
    }
  };

  useEffect(() => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (tachRef.current) {
      tachRef.current.width = TACH * dpr;
      tachRef.current.height = TACH * dpr;
    }
    const c = mapRef.current;
    if (!c) return;
    c.width = MAP * dpr;
    c.height = MAP * dpr;
    const b = track.bounds;
    const pad = 14;
    const sc = Math.min((MAP - 2 * pad) / (b.maxX - b.minX), (MAP - 2 * pad) / (b.maxZ - b.minZ));
    // tampak atas sejati: +X (kiri motor saat menghadap +Z) digambar ke kiri
    const ox = (MAP - (b.maxX - b.minX) * sc) / 2;
    const oz = (MAP - (b.maxZ - b.minZ) * sc) / 2;
    const sx = (x: number) => ox + (b.maxX - x) * sc;
    const sy = (z: number) => oz + (b.maxZ - z) * sc;
    const off = document.createElement('canvas');
    off.width = c.width;
    off.height = c.height;
    const g = off.getContext('2d')!;
    g.scale(dpr, dpr);
    g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i < track.n; i += 3) {
      const x = sx(track.px[i]);
      const y = sy(track.pz[i]);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.strokeStyle = 'rgba(0,0,0,0.65)';
    g.lineWidth = 7;
    g.stroke();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3;
    g.stroke();
    // garis start
    g.strokeStyle = '#e10600';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(sx(track.px[0] + track.nx[0] * 16), sy(track.pz[0] + track.nz[0] * 16));
    g.lineTo(sx(track.px[0] - track.nx[0] * 16), sy(track.pz[0] - track.nz[0] * 16));
    g.stroke();
    mapCache.current = { off, sx, sy, dpr };
  }, [track]);

  useImperativeHandle(ref, () => ({
    update(d: HudData) {
      setText('lap', lapRef.current, String(d.lap));
      setText('status', statusRef.current, d.started ? '' : `GARIS START  ${Math.round(d.distToLine)} m`);
      setText('lapTime', lapTimeRef.current, formatTime(d.started ? d.lapTime : 0));
      setText('last', lastRef.current, formatTime(d.lastLap));
      setText('best', bestRef.current, formatTime(d.bestLap));
      setText('total', totalRef.current, formatTime(d.totalTime));
      const hint = d.started && d.totalTime > 14 ? '0' : '1';
      if (cache.current.hint !== hint && hintRef.current) {
        cache.current.hint = hint;
        hintRef.current.style.opacity = hint;
      }
      const tc = tachRef.current;
      if (tc) {
        const g = tc.getContext('2d');
        if (g) {
          const dpr = tc.width / TACH;
          g.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawTach(g, TACH, d);
        }
      }
      const mc = mapRef.current;
      const m = mapCache.current;
      if (mc && m) {
        const g = mc.getContext('2d');
        if (g) {
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.clearRect(0, 0, mc.width, mc.height);
          g.drawImage(m.off, 0, 0);
          g.setTransform(m.dpr, 0, 0, m.dpr, 0, 0);
          const x = m.sx(d.x);
          const y = m.sy(d.z);
          g.beginPath();
          g.arc(x, y, 5, 0, Math.PI * 2);
          g.fillStyle = '#e10600';
          g.fill();
          g.lineWidth = 2;
          g.strokeStyle = '#ffffff';
          g.stroke();
        }
      }
    },
    message(text: string, kind: 'info' | 'best' | 'warn') {
      const el = msgRef.current;
      if (!el) return;
      el.textContent = text;
      el.className = `hud-msg ${kind}`;
      void el.offsetWidth; // mulai ulang animasi
      el.classList.add('show');
      window.clearTimeout(msgTimer.current);
      msgTimer.current = window.setTimeout(() => el.classList.remove('show'), 3000);
    },
  }));

  return (
    <div className="hud">
      <div className="hud-tl">
        <div className="hud-tag">TIME ATTACK</div>
        <div className="hud-lap">
          <span className="lbl">CURRENT LAP</span>
          <span className="num" ref={lapRef}>
            1
          </span>
        </div>
        <div className="hud-status" ref={statusRef} />
      </div>

      <div className="hud-tr">
        <div className="hud-row big">
          <span className="lbl">LAP TIME</span>
          <span className="val" ref={lapTimeRef}>
            0:00.000
          </span>
        </div>
        <div className="hud-row">
          <span className="lbl">LAST LAP</span>
          <span className="val" ref={lastRef}>
            -:--.---
          </span>
        </div>
        <div className="hud-row best">
          <span className="lbl">BEST LAP</span>
          <span className="val" ref={bestRef}>
            -:--.---
          </span>
        </div>
        <div className="hud-row">
          <span className="lbl">TOTAL TIME</span>
          <span className="val" ref={totalRef}>
            0:00.000
          </span>
        </div>
      </div>

      <div className="hud-bl">
        <canvas ref={mapRef} />
      </div>
      <div className="hud-br">
        <canvas ref={tachRef} />
      </div>

      <div className="hud-msg" ref={msgRef} />
      <div className="hud-hint" ref={hintRef}>
        <b>W</b> gas · <b>S</b> rem · <b>A/D</b> belok · <b>E</b>/<b>Q</b> gigi · <b>Space</b> rem belakang · <b>C</b> kamera ·{' '}
        <b>R</b> reset
        <button className="hud-reset" onClick={onResetSession} tabIndex={-1}>
          RESET SESI
        </button>
      </div>
    </div>
  );
});
