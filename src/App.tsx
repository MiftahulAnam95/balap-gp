import { useEffect, useMemo, useRef, useState } from 'react';
import { Game, type GameState, type HudHandle } from './game/game';
import { Track } from './game/track';
import { Hud } from './game/hud';
import { formatTime } from './game/timing';

const CONTROLS: [string, string][] = [
  ['W / ↑', 'Akselerasi'],
  ['S / ↓', 'Rem / Mundur (tahan di berhenti)'],
  ['A / ←', 'Belok kiri'],
  ['D / →', 'Belok kanan'],
  ['Space', 'Rem belakang'],
  ['Shift / E', 'Naik gigi'],
  ['Ctrl / Q', 'Turun gigi'],
  ['C', 'Ganti kamera'],
  ['J / L (tahan)', 'Putar kamera kiri / kanan'],
  ['I (tahan)', 'Nengok ke belakang'],
  ['R', 'Reset posisi motor'],
  ['ESC', 'Pause'],
];

function Controls() {
  return (
    <>
      <div className="keys">
        {CONTROLS.map(([k, v]) => (
          <div className="keys-row" key={k}>
            <kbd>{k}</kbd>
            <span>{v}</span>
          </div>
        ))}
      </div>
      <p className="note">
        Tahan <b>R</b> 1 detik untuk reset sesi dari awal. <b>Q</b>/<b>E</b> = turun/naik gigi (pengganti Ctrl/Shift).{' '}
        <b>G</b> gigi otomatis · <b>M</b> suara · <b>F</b> layar penuh.
        <br />
        Perhatian: Ctrl+W dapat menutup tab di browser — gunakan Q atau mode layar penuh.
      </p>
    </>
  );
}

function Options({
  autoGear,
  muted,
  onAuto,
  onMute,
}: {
  autoGear: boolean;
  muted: boolean;
  onAuto: (v: boolean) => void;
  onMute: () => void;
}) {
  return (
    <div className="opts">
      <label>
        <input type="checkbox" checked={autoGear} onChange={(e) => onAuto(e.target.checked)} />
        Gigi otomatis
      </label>
      <label>
        <input type="checkbox" checked={!muted} onChange={onMute} />
        Suara mesin
      </label>
    </div>
  );
}

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HudHandle>(null);
  const gameRef = useRef<Game | null>(null);
  const track = useMemo(() => new Track(), []);
  const [state, setState] = useState<GameState>('menu');
  const [muted, setMuted] = useState(false);
  const [autoGear, setAutoGear] = useState(true); // default: gigi otomatis aktif
  const [record, setRecord] = useState<number | null>(null);

  useEffect(() => {
    const hud: HudHandle = {
      update: (d) => hudRef.current?.update(d),
      message: (t, k) => hudRef.current?.message(t, k),
    };
    const g = new Game(containerRef.current!, track, hud, {
      onState: setState,
      onMute: setMuted,
      onAutoGear: setAutoGear,
    });
    gameRef.current = g;
    setRecord(g.getRecord());
    return () => {
      g.dispose();
      gameRef.current = null;
    };
  }, [track]);

  useEffect(() => {
    setRecord(gameRef.current?.getRecord() ?? null);
  }, [state]);

  return (
    <div className="game-root">
      <div className="game-canvas" ref={containerRef} />
      {state !== 'menu' && <Hud ref={hudRef} track={track} onResetSession={() => gameRef.current?.resetSession()} />}

      {state === 'menu' && (
        <div className="overlay">
          <div className="panel">
            <div className="kicker">SIMULATOR BALAP MOTOR 3D</div>
            <h1 className="title">
              MOTO<span>GP</span>
              <br />
              TIME ATTACK
            </h1>
            <p className="lead">
              Sirkuit Tirta Samudra · 4,03 km · 15 tikungan. Kendarai motor prototipe, atur kecepatan sebelum tikungan, dan
              pecahkan rekor waktu Anda sendiri.
            </p>
            {record !== null && (
              <div className="record">
                REKOR LAP <b>{formatTime(record)}</b>
              </div>
            )}
            <button className="btn" onClick={() => gameRef.current?.start()}>
              MULAI BALAPAN
            </button>
            <Options
              autoGear={autoGear}
              muted={muted}
              onAuto={(v) => gameRef.current?.setAutoGear(v)}
              onMute={() => gameRef.current?.toggleMute()}
            />
            <Controls />
          </div>
        </div>
      )}

      {state === 'paused' && (
        <div className="overlay">
          <div className="panel">
            <div className="kicker">TIME ATTACK</div>
            <h2 className="title small">PAUSE</h2>
            {record !== null && (
              <div className="record">
                REKOR LAP <b>{formatTime(record)}</b>
              </div>
            )}
            <div className="btns">
              <button className="btn" onClick={() => gameRef.current?.togglePause()}>
                LANJUT (ESC)
              </button>
              <button className="btn ghost" onClick={() => gameRef.current?.resetBike()}>
                RESET POSISI (R)
              </button>
              <button className="btn ghost" onClick={() => gameRef.current?.resetSession()}>
                RESET SESI
              </button>
            </div>
            <Options
              autoGear={autoGear}
              muted={muted}
              onAuto={(v) => gameRef.current?.setAutoGear(v)}
              onMute={() => gameRef.current?.toggleMute()}
            />
            <Controls />
          </div>
        </div>
      )}
    </div>
  );
}
