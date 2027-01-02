/** Keyboard berbasis status tombol, jadi kombinasi tombol apa pun bisa ditahan bersamaan. */
const HOLD = {
  KeyW: 'throttle',
  ArrowUp: 'throttle',
  KeyS: 'brake',
  ArrowDown: 'wheelie',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'rearBrake',
  KeyJ: 'lookLeft',
  KeyK: 'lookBack',
  KeyL: 'lookRight',
};
const TAP = {
  ShiftLeft: 'up',
  ShiftRight: 'up',
  KeyE: 'up',
  ControlLeft: 'down',
  ControlRight: 'down',
  KeyQ: 'down',
  KeyC: 'camera',
  KeyV: 'replay',
  KeyR: 'reset',
  KeyM: 'mute',
  Escape: 'pause',
};

const REPLAY_TAP = {
  Space: 'replayTogglePlay',
  KeyK: 'replayTogglePlay',
  KeyC: 'camera',
  KeyP: 'photo',
  ArrowLeft: 'replayBack',
  KeyA: 'replayBack',
  ArrowRight: 'replayForward',
  KeyD: 'replayForward',
  Digit1: 'speed05',
  Digit2: 'speed10',
  Digit3: 'speed20',
  KeyH: 'toggleHud',
  KeyM: 'mute',
  KeyV: 'replayExit',
  Escape: 'pause',
};

export class Input {
  constructor(onAction, getPhase) {
    this.keys = new Set();
    // Status tombol virtual sentuh (mobile). Struktur sama seperti keyboard
    // sehingga gas + rem + belok bisa ditahan bersamaan (multi-touch).
    this.touch = { throttle: false, brake: false, rearBrake: false, wheelie: false, left: false, right: false };
    // Slider sentuh kedua mengatur satu pedal gas/rem bertahap melalui dua
    // kanal yang saling eksklusif. S/Spasi di keyboard tetap memisahkan rem
    // depan/belakang; input AI tidak memakai jalur sentuh.
    this.touchAnalog = { throttle: 0, brake: 0 };
    this.setTouchAnalog = (action, value) => {
      if (action !== 'throttle' && action !== 'brake') return;
      this.touchAnalog[action] = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    };
    // Mode stik memberi arah kontinu; menurunkannya memicu wheelie dengan
    // ambang fisika yang sama seperti tombol lama (butuh gas dan motor tegak).
    this.touchStick = { steer: 0, wheelie: 0 };
    this.setTouchStick = (steer, wheelie) => {
      this.touchStick.steer = Number.isFinite(steer) ? Math.max(-1, Math.min(1, steer)) : 0;
      this.touchStick.wheelie = Number.isFinite(wheelie) ? Math.max(0, Math.min(1, wheelie)) : 0;
    };
    this.setTouch = (action, pressed) => {
      const on = !!pressed;
      if (action === 'left' || action === 'right') {
        this.touch[action] = on;
        if (on) this.lastSteer = action === 'left' ? -1 : 1;
      } else if (action in this.touch) {
        this.touch[action] = on;
      }
    };
    // Aksi sekali-tekan dari tombol virtual (gigi, kamera).
    this.tap = (a) => onAction(a);
    this.lastSteer = 0;
    this.look = null;
    // Drag/hold di area kamera mobile mengesampingkan J/K/L selama disentuh.
    this.touchLook = null;
    this.setTouchLook = (angle) => {
      this.touchLook = typeof angle === 'number' && Number.isFinite(angle)
        ? Math.max(-Math.PI, Math.min(Math.PI, angle)) : null;
      this.updateLook();
    };
    this.down = (e) => {
      const phase = getPhase();
      if (phase === 'photo') {
        if (e.code === 'Escape' || (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey)) {
          e.preventDefault();
          if (!e.repeat) onAction('photo');
        }
        return;
      }
      if (phase === 'replay') {
        if (e.ctrlKey || e.metaKey) return;
        if (e.target instanceof HTMLSelectElement && (e.code === 'Space' || e.code.startsWith('Arrow'))) return;
        const act = REPLAY_TAP[e.code];
        if (!act) return;
        e.preventDefault();
        if (!e.repeat || act === 'replayBack' || act === 'replayForward') onAction(act);
        return;
      }
      if (phase !== 'running') {
        if (e.code === 'Escape' && !e.repeat) onAction('pause');
        else if (phase === 'paused' && e.code === 'KeyP' && !e.repeat && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          onAction('photo');
        }
        return;
      }
      // Arrow pada slider horizontal/vertikal adalah penyesuaian analog,
      // bukan tombol setir/gas/wheelie digital di belakangnya.
      if (e.target?.getAttribute?.('role') === 'slider' &&
          ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) return;
      const hold = HOLD[e.code];
      const tap = TAP[e.code];
      if (!hold && !tap) return;
      // cegah scroll, Ctrl+S, Ctrl+D, dan pintasan lain ketika Ctrl dipakai turun gigi
      e.preventDefault();
      if (e.repeat) return;
      if (hold) {
        this.keys.add(e.code);
        if (hold === 'left') this.lastSteer = -1;
        if (hold === 'right') this.lastSteer = 1;
        this.updateLook();
      } else onAction(tap);
    };
    this.up = (e) => {
      this.keys.delete(e.code);
      this.updateLook();
    };
    this.clear = () => {
      this.keys.clear();
      this.touchLook = null;
      this.updateLook();
      for (const action in this.touch) this.touch[action] = false;
      this.touchAnalog.throttle = this.touchAnalog.brake = 0;
      this.touchStick.steer = this.touchStick.wheelie = 0;
    };
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
    window.addEventListener('blur', this.clear);
    this.state = { throttle: 0, brake: 0, rearBrake: 0, touchBrake: false, wheelie: 0, steer: 0, look: null };
  }

  /** Tombol pandang terakhir yang ditahan menentukan arah; melepasnya mengaktifkan tombol lain. */
  updateLook() {
    let look = null;
    for (const key of this.keys) {
      const action = HOLD[key];
      if (action === 'lookBack') look = 'back';
      else if (action === 'lookLeft') look = 'left';
      else if (action === 'lookRight') look = 'right';
    }
    this.look = this.touchLook ?? look;
    if (this.state) this.state.look = this.look;
  }

  read() {
    // Tombol/slider REM sentuh menyalurkan tekanan yang sama ke dua poros;
    // keyboard S/Spasi tetap independen. Penanda touchBrake hanya untuk profil
    // daya rem pemain sentuh, tidak bocor ke keyboard ataupun AI.
    let l = this.touch.left;
    let r = this.touch.right;
    const s = this.state;
    const touchBrake = Math.max(this.touch.brake ? 1 : 0, this.touchAnalog.brake);
    s.throttle = Math.max(this.touch.throttle ? 1 : 0, this.touchAnalog.throttle);
    s.brake = touchBrake;
    s.rearBrake = Math.max(this.touch.rearBrake ? 1 : 0, touchBrake);
    s.touchBrake = touchBrake > 0;
    s.wheelie = Math.max(this.touch.wheelie ? 1 : 0, this.touchStick.wheelie);
    for (const k of this.keys) {
      const a = HOLD[k];
      if (a === 'left') l = true;
      else if (a === 'right') r = true;
      else if (a === 'lookBack' || a === 'lookLeft' || a === 'lookRight') continue;
      else s[a] = 1;
    }
    // Keyboard/tombol lama tetap menang jika sedang ditahan; stik memberi
    // steering proporsional hanya saat tidak ada tombol arah digital aktif.
    s.steer = l && r ? this.lastSteer : r ? 1 : l ? -1 : this.touchStick.steer;
    this.updateLook();
    return s;
  }

  dispose() {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    window.removeEventListener('blur', this.clear);
  }
}
