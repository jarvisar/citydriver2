// The views V goes through. `height` is how many meters of the city the
// overhead one shows from top to bottom at its usual zoom.
export const CAMERA_VIEWS = [
  { id: 'overhead', label: 'Overhead view', height: 165 },
  { id: 'third', label: 'Third-person view', thirdPerson: true },
  { id: 'first', label: 'First-person view', firstPerson: true },
];
// How many times its usual distance the chase camera can be (nearer than the
// least is first person), and the overhead view its usual height
export const CAMERA_ZOOM_MIN = .45, CAMERA_ZOOM_MAX = 6;
export const OVERHEAD_ZOOM_MIN = .35, OVERHEAD_ZOOM_MAX = 1.35;
export const CAMERA_INPUTS = ['mouse', 'touch', 'controller'];
const KEY = 'citydriver.camera', VERSION = 3;
// Older saves had six views, then four (Far, Close, third and first person).
// The overhead seats are all one view now, at the height each had.
const SIX = [0, 0, 1, 1, 2, 3], FOUR = [{ view: 0, height: 1 }, { view: 0, height: .45 }, { view: 1 }, { view: 2 }];
const within = (value, least, most) => Number.isFinite(value) && value >= least && value <= most;
const VALID = {
  view: value => Number.isInteger(value) && value >= 0 && value < CAMERA_VIEWS.length,
  zoom: value => within(value, CAMERA_ZOOM_MIN, CAMERA_ZOOM_MAX),
  height: value => within(value, OVERHEAD_ZOOM_MIN, OVERHEAD_ZOOM_MAX),
};

// Only deliberate choices are saved: the title camera, collision pull-ins and
// headset views never overwrite the player's driving/walking preferences.
export class CameraPreferences {
  // `height` is the overhead view's to start with (lower on a phone)
  constructor(storage, { height = 1 } = {}) {
    this.listeners = new Set();
    let saved;
    try { this.storage = storage ?? globalThis.localStorage; saved = JSON.parse(this.storage?.getItem(KEY) ?? 'null'); } catch { /* Optional storage. */ }
    this.inputs = Object.fromEntries(CAMERA_INPUTS.map(input => {
      const value = saved?.inputs?.[input];
      return [input, { sensitivity: within(value?.sensitivity, .25, 2) ? value.sensitivity : 1, invertX: value?.invertX === true, invertY: value?.invertY === true }];
    }));
    // Whether the view comes back ahead by itself (see Gaze), and whether the
    // mouse looks round without a click first (see MouseLook)
    this.autoCenter = saved?.autoCenter !== false; this.mouseLook = saved?.mouseLook !== false;
    this.profiles = Object.fromEntries(['driving', 'walking'].map(mode => {
      const value = saved?.profiles?.[mode], old = saved?.version === VERSION ? value : FOUR[saved?.version === 2 ? value?.view : SIX[value?.view]];
      const kept = { view: old?.view, zoom: value?.zoom, height: old?.height };
      return [mode, { view: VALID.view(kept.view) ? kept.view : 1, zoom: VALID.zoom(kept.zoom) ? kept.zoom : 1, height: VALID.height(kept.height) ? kept.height : height }];
    }));
  }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  save() {
    try { this.storage?.setItem(KEY, JSON.stringify({ version: VERSION, inputs: this.inputs, autoCenter: this.autoCenter, mouseLook: this.mouseLook, profiles: this.profiles })); } catch { /* Works for this visit. */ }
    for (const fn of this.listeners) fn();
  }
  setInput(input, values) {
    if (!CAMERA_INPUTS.includes(input)) return;
    const current = this.inputs[input];
    if (Number.isFinite(values.sensitivity)) current.sensitivity = Math.max(.25, Math.min(2, values.sensitivity));
    for (const key of ['invertX', 'invertY']) if (typeof values[key] === 'boolean') current[key] = values[key];
    this.save();
  }
  // `autoCenter` or `mouseLook`
  toggle(key) { this[key] = !this[key]; this.save(); }
  setProfile(mode, values) {
    const current = this.profiles[mode];
    if (!current) return;
    let changed = false;
    for (const key of Object.keys(VALID)) if (VALID[key](values[key]) && current[key] !== values[key]) { current[key] = values[key]; changed = true; }
    if (changed) this.save();
  }
  resetInput(input) { this.setInput(input, { sensitivity: 1, invertX: false, invertY: false }); }
  // Call at input boundaries; never scale tracked head motion or vehicle controls.
  look(input, yaw, pitch, apply) {
    const { sensitivity, invertX, invertY } = this.inputs[input];
    apply(yaw * sensitivity * (invertX ? -1 : 1), pitch * sensitivity * (invertY ? -1 : 1), input);
  }
}
