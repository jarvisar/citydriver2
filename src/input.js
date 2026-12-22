import { GamepadInput } from './gamepad.js';
import { TouchStick } from './touch-stick.js';
import { KonamiCode } from './konami-code.js';
import { XRInput } from './xr-input.js';

// Held along with the stick, not in place of it: what the touch buttons press, and the look behind
const BUTTONS = new Set(['boost', 'handbrake', 'climb', 'descend', 'jump', 'sprint', 'lookBehind']);

// A thumb this far (px) outside a round drive button still has it, and one
// between the two, this near both, has both
const NEAR = 13, BETWEEN = 25;
// How far outside a round button a touch is
function beside(button, event) {
  const box = button.getBoundingClientRect(), radius = box.width / 2;
  return Math.hypot(event.clientX - box.left - radius, event.clientY - box.top - radius) - radius;
}

export class Input {
  constructor(onAction, onControllerConnection = () => {}, onKonami = () => {}) {
    this.keys = new Set(); this.onAction = onAction;
    this.xr = new XRInput(onAction); this.xrActive = false;
    this.konami = new KonamiCode();
    this.touchStick = new TouchStick(document.querySelector('#touch-stick'), () => onAction('drive'), document.querySelector('#scene'));
    // Climb and descend fly the helicopter and the plane, on the keys a car
    // uses to drift and boost, which they have no use for; on foot they jump
    // and sprint (see walkingInput). E gets out of all of them.
    this.codes = { forward: ['KeyW', 'ArrowUp', 'Numpad8'], brake: ['KeyS', 'ArrowDown', 'Numpad2'], left: ['KeyA', 'ArrowLeft', 'Numpad4'], right: ['KeyD', 'ArrowRight', 'Numpad6'], handbrake: ['Space'], boost: ['ShiftLeft', 'ShiftRight'], climb: ['Space'], descend: ['ShiftLeft', 'ShiftRight'], jump: ['Space'], sprint: ['ShiftLeft', 'ShiftRight'], lookBehind: ['KeyC'] };
    this.touchButtons = {}; this.buttonPointers = new Map();
    // Each touch button presses what its key does: Space's drifts, climbs or jumps, Shift's boosts, descends or sprints
    const buttons = [['boost', ['boost', 'descend', 'sprint']], ['handbrake', ['handbrake', 'climb', 'jump']]]
      .map(([key, actions]) => ({ button: document.querySelector(`[data-drive-button="${key}"]`), actions })).filter(({ button }) => button);
    const hold = () => { for (const { button, actions } of buttons) {
      const held = [...this.buttonPointers.values()].some(pointer => pointer.buttons.includes(button));
      for (const action of actions) this.touchButtons[action] = held;
    } };
    const under = event => {
      if (event.pointerType === 'mouse') return [];
      const near = buttons.map(({ button }) => ({ button, off: beside(button, event) })), on = near.find(each => each.off <= 0);
      if (on) return [on.button];
      return near.filter(near.every(each => each.off <= BETWEEN) ? () => true : each => each.off <= NEAR).map(each => each.button);
    };
    // (and the space between them, on a touch screen: see hud.css)
    const seam = document.querySelector('.drive-seam');
    for (const button of [...buttons.map(each => each.button), ...seam ? [seam] : []]) {
      button.addEventListener('pointerdown', event => {
        // (a thumb down between the two holds both)
        event.preventDefault(); this.buttonPointers.set(event.pointerId, { button, buttons: button === seam ? buttons.map(each => each.button) : [...new Set([button, ...under(event)])], x: event.clientX, y: event.clientY });
        button.setPointerCapture(event.pointerId); hold();
      });
      button.addEventListener('pointermove', event => {
        const held = this.buttonPointers.get(event.pointerId);
        if (!held) return;
        // (sliding onto the other presses it instead. Off them both, what was held still is, and the view turns)
        const on = under(event);
        if (on.length && (on.length !== held.buttons.length || on.some(each => !held.buttons.includes(each)))) { held.buttons = on; hold(); }
        this.touchStick.dragButton(held, event, !on.length);
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, event => {
        this.buttonPointers.delete(event.pointerId); this.touchStick.liftButton(event.pointerId);
        hold();
        if (type === 'pointerup') button.blur();
      });
    }
    // (turned over, not its browser's bars sliding away: see TouchStick)
    let width = window.innerWidth;
    window.addEventListener('resize', () => { if (window.innerWidth !== width) { width = window.innerWidth; this.clearTouchButtons(); } });
    // The driving simulation reads this up to twelve times per displayed frame, so
    // it fills one reused record rather than building a fresh object each step.
    this.actions = Object.keys(this.codes);
    this.driving = Object.fromEntries([...this.actions.map(action => [action, false]), ['moveX', 0], ['moveY', 0], ['lookX', 0], ['lookY', 0], ['touchStick', null], ['touchDrive', null]]);
    this.gamepad = new GamepadInput(onAction, connected => {
      this.keys.clear(); this.touchStick.clear(); this.clearTouchButtons();
      document.body.dataset.controller = String(connected);
      onControllerConnection(connected);
    }, undefined, () => { this.clear(); onKonami(); });
    window.addEventListener('keydown', e => {
      // Native mixer sliders own their arrow, Home and End keys. Editing a
      // volume must not also accelerate the car or swallow keyboard access.
      if (e.target.matches?.('input, select, textarea') && !['Escape', 'KeyP'].includes(e.code)) return;
      // Let menu buttons keep their native keyboard activation.
      if (e.target.closest?.('button') && ['Space', 'Enter'].includes(e.code)) return;
      // The keyboard and controller sequences share the same hidden toggle.
      if (this.konami.keydown(e)) {
        e.preventDefault(); this.clear(); onKonami();
        return;
      }
      if (e.code === 'F3' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) onAction('fps');
        return;
      }
      if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) onAction('fullscreen');
        return;
      }
      // M opens and closes the city map, so it works with the map open too
      if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) onAction('map');
        return;
      }
      if (e.code === 'KeyG' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) onAction('car');
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if (e.code === 'KeyQ' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); onAction('recenter'); return; }
      // N shows or hides the street map, beside M for the city map
      if (e.code === 'KeyN' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); if (!e.repeat) onAction('streetMap'); return; }
      if (['BracketLeft', 'BracketRight'].includes(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); onAction(e.code === 'BracketLeft' ? 'zoomIn' : 'zoomOut'); return;
      }
      // E gets out of the car and into another (free drive)
      if (e.code === 'KeyE' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) onAction('use');
      // (copying is no look behind, and a Mac sends no keyup for a key held with Command)
      if (e.code === 'KeyC' && (e.ctrlKey || e.metaKey || e.altKey)) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Numpad8', 'Numpad2', 'Numpad4', 'Numpad6', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (!e.repeat) {
        if ([...this.codes.forward, ...this.codes.brake].includes(e.code)) onAction('drive');
        if (['KeyP', 'Escape'].includes(e.code)) onAction('pause');
        if (e.code === 'KeyR') onAction('reset');
        if (e.code === 'KeyV') onAction('view');
        if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) onAction('autodrive');
        if (e.code === 'KeyO' && !e.ctrlKey && !e.metaKey && !e.altKey) onAction('ambientOcclusion');
      }
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clear());
  }
  get state() {
    const state = this.driving;
    let held = false;
    for (const action of this.actions) {
      const value = this.xrActive ? this.xr.state[action] || false : this.codes[action].some(code => this.keys.has(code)) || this.gamepad.state[action] || this.touchButtons[action] || false;
      state[action] = value;
      if (value && !BUTTONS.has(action)) held = true;
    }
    // Set iteration preserves press order. Overlapping A/D presses select the
    // newest direction immediately; releasing it restores the still-held key.
    let steering = 0, ahead = 0;
    if (!this.xrActive) {
      for (const code of this.keys) {
        if (this.codes.left.includes(code)) steering = -1;
        if (this.codes.right.includes(code)) steering = 1;
      }
      if (steering) { state.left = steering < 0; state.right = steering > 0; }
      ahead = Number(this.codes.forward.some(code => this.keys.has(code))) - Number(this.codes.brake.some(code => this.keys.has(code)));
    }
    // On foot (see walkingInput): the way to walk, as a stick pushes it
    // (right, and away), and the way the right stick looks
    const pad = this.xrActive ? this.xr.state : this.gamepad.state;
    state.moveX = steering || pad.moveX || 0; state.moveY = ahead || pad.moveY || 0;
    state.lookX = pad.lookX || 0; state.lookY = pad.lookY || 0;
    state.touchStick = null; state.touchDrive = null;
    if (held || this.gamepad.connected || this.xrActive) this.touchStick.clear();
    else if (this.touchStick.engaged) state.touchStick = this.touchStick.vector;
    return state;
  }
  clearTouchButtons() {
    const pointers = [...this.buttonPointers]; this.buttonPointers.clear(); this.touchButtons = {};
    for (const [id, { button }] of pointers) if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
  }
  clear(options) { this.keys.clear(); this.clearTouchButtons(); this.touchStick.clear(); this.gamepad.clear(options); this.xr.clear(); this.konami.reset(); }
}
