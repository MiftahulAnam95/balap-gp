/** Keyboard berbasis status tombol, jadi kombinasi tombol apa pun bisa ditahan bersamaan. */
const HOLD = {
  KeyW: 'throttle',
  KeyS: 'brake',
  ArrowUp: 'riderForward',
  ArrowDown: 'riderBack',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'rearBrake',
  KeyK: 'lookBack',
  KeyJ: 'lookLeft',
  KeyL: 'lookRight',
};
const VIRTUAL_HOLD = new Set(['throttle', 'brake', 'left', 'right']);
const TAP = {
  ShiftLeft: 'up',
  ShiftRight: 'up',
  KeyE: 'up',
  ControlLeft: 'down',
  ControlRight: 'down',
  KeyQ: 'down',
  KeyC: 'camera',
  KeyR: 'reset',
  KeyM: 'mute',
  Escape: 'pause',
};

export class Input {
  constructor(onAction, isPlaying) {
    this.keys = new Set();
    this.virtual = new Set();
    this.lastSteer = 0;
    this.lastRiderLean = 0;
    this.down = (e) => {
      if (!isPlaying()) {
        if (e.code === 'Escape' && !e.repeat) onAction('pause');
        return;
      }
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
        if (hold === 'riderForward') this.lastRiderLean = 1;
        if (hold === 'riderBack') this.lastRiderLean = -1;
      } else onAction(tap);
    };
    this.up = (e) => this.keys.delete(e.code);
    this.clear = () => {
      this.keys.clear();
      this.virtual.clear();
    };
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
    window.addEventListener('blur', this.clear);
    this.state = { throttle: 0, brake: 0, rearBrake: 0, steer: 0, look: null, riderLean: 0 };
    this.look = null;
  }

  /** Input dari tombol touch/pointer tanpa mengubah status keyboard. */
  setVirtualHold(action, active) {
    if (!VIRTUAL_HOLD.has(action)) return;
    if (active) {
      this.virtual.add(action);
      if (action === 'left') this.lastSteer = -1;
      if (action === 'right') this.lastSteer = 1;
    } else this.virtual.delete(action);
  }

  read() {
    let l = false;
    let r = false;
    let riderForward = false;
    let riderBack = false;
    const s = this.state;
    s.throttle = s.brake = s.rearBrake = 0;
    s.look = null;
    const actions = [...this.keys].map((key) => HOLD[key]).concat([...this.virtual]);
    for (const a of actions) {
      if (!a) continue;
      if (a === 'left') l = true;
      else if (a === 'right') r = true;
      else if (a === 'lookBack') s.look = 'back';
      else if (a === 'lookLeft') s.look = 'left';
      else if (a === 'lookRight') s.look = 'right';
      else if (a === 'riderForward') riderForward = true;
      else if (a === 'riderBack') riderBack = true;
      else s[a] = 1;
    }
    // tombol yang terakhir ditekan menang bila beberapa tombol pandang ditahan bersamaan
    this.look = s.look;
    // +1 = lean depan/stoppie, -1 = lean belakang/wheelie
    s.riderLean = riderForward && riderBack ? this.lastRiderLean : riderForward ? 1 : riderBack ? -1 : 0;
    // kiri + kanan ditekan bersamaan: tombol terakhir yang menang
    s.steer = l && r ? this.lastSteer : r ? 1 : l ? -1 : 0;
    return s;
  }

  dispose() {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    window.removeEventListener('blur', this.clear);
  }
}
