import { KonamiCode } from './konami-code.js';
import { lookStick, roundStick } from './stick-look.js';

const CODE_BUTTONS = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight', 1: 'KeyB', 0: 'KeyA' };
const deadzone = (value = 0, threshold = .12) => Math.abs(value) <= threshold ? 0 : Math.sign(value) * Math.min(1, (Math.abs(value) - threshold) / (1 - threshold));
const buttonValue = (pad, index) => {
  const button = pad.buttons[index];
  return button ? Math.min(1, Math.max(0, button.value ?? Number(button.pressed))) : 0;
};

// Use the browser's standard Xbox / PlayStation layout, with the same indices
// as a best-effort fallback for handhelds exposing an unmapped gamepad.
//
// The layout follows the driving games people know (Need for Speed Heat,
// Burnout Paradise, GTA V): RT / LT gas and brake, A boost, X drift, Y gets
// in and out, B changes the camera. The right stick looks round, in
// everything and nothing else; pressed in and held it looks behind, and
// clicked it brings the view back ahead. The shoulders do what Space and
// Shift do on the keyboard, in everything: LB drifts, climbs and jumps, RB
// boosts, descends and sprints. The left stick flies as well as steers (see
// flyingStick). The D-pad
// has the rest: Down resets the car, Up autodrive, left and right the
// camera's distance. View is the city map and Menu pauses.
// A click of the right stick held longer than this (ms) looks behind
const CLICK = 160;

export class GamepadInput {
  constructor(onAction, onConnection, getGamepads = () => navigator.getGamepads?.() ?? [], onKonami = () => {}, clock = () => performance.now()) {
    this.onAction = onAction; this.onConnection = onConnection; this.getGamepads = getGamepads;
    this.index = null; this.connected = false; this.state = {}; this.scroll = 0;
    this.previousButtons = []; this.requireNeutral = false; this.clock = clock; this.clicked = null; this.look = { x: 0, y: 0 }; this.walk = { x: 0, y: 0 };
    this.konami = new KonamiCode(); this.onKonami = onKonami;
  }
  clear({ preserveKonami = false } = {}) {
    this.state = {}; this.requireNeutral = true; this.clicked = null;
    if (!preserveKonami) this.konami.reset();
  }
  // A rumble on the pad in use, if it has motors: `strong` and `weak` 0 to 1,
  // for `seconds`. Browsers without the Vibration Actuator API do nothing.
  rumble(strong, weak, seconds) {
    try {
      const pad = Array.from(this.getGamepads()).find(pad => pad?.connected && pad.index === this.index);
      pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: Math.round(seconds * 1000), strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
    } catch { /* No motors to drive. */ }
  }
  // `menu` is 'pause' for the pause screen and the results card, 'welcome' for
  // the title screen, truthy for a modal chooser, and false during a drive.
  update({ blocked = false, paused = false, menu = false } = {}) {
    let pads;
    try { pads = Array.from(this.getGamepads()).filter(pad => pad?.connected); }
    catch { pads = []; } // Unsupported or restricted Gamepad API: keep other inputs available.
    const pad = pads.find(pad => pad.index === this.index) ?? pads.find(pad => pad.mapping === 'standard') ?? pads[0];
    if ((pad?.index ?? null) !== this.index) {
      this.index = pad?.index ?? null; this.state = {}; this.previousButtons = [];
      this.konami.reset();
      // A replacement controller must start at rest; the first can start with Gas.
      this.requireNeutral = this.connected;
    }
    if (Boolean(pad) !== this.connected) {
      this.connected = Boolean(pad); this.onConnection(this.connected);
    }
    if (!pad) { this.state = {}; this.scroll = 0; return; }
    // The right stick scrolls a long menu, so read-only panels are reachable too.
    this.scroll = menu ? deadzone(pad.axes[3], .2) : 0;
    const buttons = pad.buttons.map((_, index) => buttonValue(pad, index) > .5);
    // Treat stick directions as menu buttons so they fire once per tilt. The two
    // axes stay apart so a grid of cards can be crossed by row as well as along.
    buttons[17] = (pad.axes[0] ?? 0) < -.5;
    buttons[18] = (pad.axes[0] ?? 0) > .5;
    buttons[19] = (pad.axes[1] ?? 0) < -.5;
    buttons[20] = (pad.axes[1] ?? 0) > .5;
    const pressed = index => buttons[index] && !this.previousButtons[index];
    const steer = deadzone(pad.axes[0]), look = lookStick(pad.axes[2], pad.axes[3], this.look), walk = roundStick(pad.axes[0], pad.axes[1], .12, this.walk);
    const now = this.clock(), unclicked = this.previousButtons[11] && !buttons[11] && this.clicked !== null && now - this.clicked <= CLICK;
    if (pressed(11)) this.clicked = now; else if (!buttons[11]) this.clicked = null;
    const state = {
      forward: deadzone(buttonValue(pad, 7), .08),
      brake: deadzone(buttonValue(pad, 6), .08),
      left: Math.max(-steer, 0),
      right: Math.max(steer, 0),
      // A / Cross boosts and X / Square drifts, or R1 / RB and L1 / LB
      boost: Math.max(buttonValue(pad, 0), buttonValue(pad, 5)),
      handbrake: Math.max(buttonValue(pad, 2), buttonValue(pad, 4)),
      // The helicopter and the plane climb and descend on L1 / LB and R1 /
      // RB: up on the button that jumps on foot, as Space is
      climb: buttonValue(pad, 4), descend: buttonValue(pad, 5),
      // On foot the left stick walks, the right looks round, A / Cross or
      // L1 / LB jumps and RT / R2 or R1 / RB sprints (see walkingInput)
      moveX: walk.x, moveY: -walk.y,
      lookX: look.x, lookY: look.y, lookBehind: this.clicked !== null && now - this.clicked > CLICK ? 1 : 0,
      jump: Math.max(buttonValue(pad, 0), buttonValue(pad, 4)),
      sprint: Math.max(deadzone(buttonValue(pad, 7), .08), buttonValue(pad, 5)),
    };
    const active = Object.values(state).some(Boolean) || buttons.some(Boolean);
    // Menu stays usable while a held pedal waits for neutral.
    if (!blocked && pressed(9) && this.requireNeutral && (!menu || menu === 'pause')) {
      this.state = {}; this.scroll = 0; this.previousButtons = buttons;
      this.onAction('pause');
      return;
    }
    if (blocked || this.requireNeutral) {
      if (blocked) this.konami.reset();
      this.state = {}; this.scroll = 0; this.previousButtons = buttons;
      this.requireNeutral = blocked || active;
      return;
    }
    // D-pad directions, then the east and south face buttons (B/A or Circle/Cross).
    // Menus keep their normal navigation; held buttons count only once.
    if (paused || menu) this.konami.reset();
    else {
      const presses = buttons.flatMap((down, index) => down && pressed(index) && index < 17 ? [index] : []);
      if (presses.length > 1) this.konami.reset();
      else if (presses.length === 1 && this.konami.press(CODE_BUTTONS[presses[0]] ?? 'Other')) {
        this.previousButtons = buttons; this.clear(); this.onKonami();
        return;
      }
    }
    // Sample once per display frame, including while paused, so held shortcuts
    // fire once and Start can resume the game without a keyboard or touchscreen.
    this.state = paused ? {} : state;
    const pause = pressed(9), view = pressed(1), use = pressed(3), tabNext = pressed(5), tabPrevious = pressed(4);
    const map = pressed(8), recenter = paused ? pressed(11) : unclicked, reset = pressed(13);
    const back = pressed(1), confirm = pressed(0), autodrive = pressed(12);
    const zoomIn = pressed(14), zoomOut = pressed(15);
    const previous = zoomIn || pressed(17), next = zoomOut || pressed(18);
    const up = pressed(12) || pressed(19), down = pressed(13) || pressed(20);
    this.previousButtons = buttons;
    // A chooser takes the whole pad. The pause screen only borrows the
    // directions and A, so the shortcuts below still work from it.
    if (menu && menu !== 'pause' && menu !== 'welcome') {
      this.state = {};
      if (map || back) this.onAction('menuClose');
      else if (previous) this.onAction('menuPrevious');
      else if (next) this.onAction('menuNext');
      else if (up) this.onAction('menuUp');
      else if (down) this.onAction('menuDown');
      else if (confirm) this.onAction('menuConfirm');
      return;
    }
    // The title screen is a menu with the car cruising behind it: the D-pad and
    // face buttons choose, and only the gas pedal takes the wheel.
    if (menu === 'welcome') {
      this.state = { forward: deadzone(buttonValue(pad, 7), .08) };
      if (this.state.forward) this.onAction('drive');
      else if (previous) this.onAction('menuPrevious');
      else if (next) this.onAction('menuNext');
      else if (up) this.onAction('menuUp');
      else if (down) this.onAction('menuDown');
      else if (confirm || pause) this.onAction('menuConfirm');
      else if (view) this.onAction('view');
      return;
    }
    if (map) { this.onAction('map'); return; }
    if (pause) { this.onAction('pause'); return; }
    if (recenter) { this.onAction('recenter'); return; }
    if (paused) {
      // Paused, the D-pad and sticks move the pause screen's focus ring rather
      // than the car, so resume, the garage and the graphics settings are all
      // reachable without a keyboard or a touchscreen.
      // The shoulders switch its tabs.
      if (menu !== 'pause') return;
      if (tabPrevious) this.onAction('menuTabPrevious');
      else if (tabNext) this.onAction('menuTabNext');
      else if (previous) this.onAction('menuPrevious');
      else if (next) this.onAction('menuNext');
      else if (up) this.onAction('menuUp');
      else if (down) this.onAction('menuDown');
      else if (confirm) this.onAction('menuConfirm');
      else if (back) this.onAction('menuClose');
      return;
    }
    if (state.forward || state.brake) this.onAction('drive');
    if (zoomIn) this.onAction('zoomIn');
    if (zoomOut) this.onAction('zoomOut');
    if (autodrive) this.onAction('autodrive');
    // (D-pad Down resets while driving, and in a menu moves the focus. Y
    // in a run asks to end it, as E does: see main.js)
    if (reset) this.onAction('reset');
    if (view) this.onAction('view');
    if (use) this.onAction('use');
  }
}
