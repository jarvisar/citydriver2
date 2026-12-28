import { $, text, hide, data, attribute, property, width } from './hud-dom.js';

// A new multiplier jumps (see hud.css), so it isn't said in words as well
function bump(id, value) {
  const element = $(id), before = element.textContent;
  if (before === value) return;
  element.textContent = value;
  if (value > before && before) { element.classList.remove('bumped'); void element.offsetWidth; element.classList.add('bumped'); }
}

// When the card's words are up (see `note` in run-hud-model.js): for a few
// seconds the first time each is said, for as long as they hold, and again
// once the car has stood still a moment, when there is time to read them.
const WORDS_SECONDS = 5, STILL_AFTER = 2.5, STILL_LINGER = 1;
export class CardWords {
  constructor() { this.said = new Map(); this.still = 0; this.linger = 0; this.last = null; this.up = false; }
  // `now` in seconds, `still` whether the car is standing. The HUD goes on
  // being updated behind the pause menu, which uses up none of the time
  update(note, still, now, paused = false) {
    if (paused) this.last = null; else this.up = this.count(note, still, now);
    return this.up;
  }
  count(note, still, now) {
    const dt = this.last === null ? 0 : Math.min(.25, Math.max(0, now - this.last)); this.last = now;
    this.still = still ? this.still + dt : 0;
    this.linger = this.still >= STILL_AFTER ? STILL_LINGER : Math.max(0, this.linger - dt);
    if (!note) return false;
    if (note.hold) return true;
    const said = this.said.get(note.key) ?? 0;
    this.said.set(note.key, said + dt);
    if (this.said.size > 24) this.said.delete(this.said.keys().next().value);
    return said < WORDS_SECONDS || this.linger > 0;
  }
  // Nothing to say at all: the next job starts afresh
  clear() { this.said.clear(); }
}
const words = new CardWords();

// A run shows its clock, money and speed all along. The card under or beside
// them comes and goes in either, with what there is to count and to say.
export function renderRunHud(model, paused = false) {
  const strip = model.strip ?? '', noted = words.update(model.note, model.speed < 1, performance.now() / 1000, paused), task = Boolean(strip) || noted;
  if (!strip && !model.note) words.clear();
  hide($('taxi-hud'), !model.running); hide($('taxi-task'), !task); hide($('taxi-dash'), !model.running);
  hide($('task-strip'), !strip); hide($('task-note'), !noted); hide($('taxi-nav'), !strip || !model.navigation);
  hide($('taxi-buttons'), !model.buttons); hide($('taxi-boost'), !model.boostVisible);
  if (model.buttons) {
    text('taxi-boost-state', model.boostState);
    data('taxi-buttons', 'boosting', model.boosting); data('taxi-buttons', 'drifting', model.drifting);
    data('taxi-buttons', 'stage', String(model.driftStage)); data('taxi-buttons', 'turbo', model.turbo);
    property('drift-charge', '--level', Math.round(model.driftCharge * 100) / 100);
    const state = $('drift-state');
    text('drift-state', model.driftState ?? state.dataset.idle ?? '');
  }
  if (model.running) {
    text('taxi-clock-label', model.clockLabel); text('taxi-clock', model.clock);
    data('taxi-clock', 'urgent', model.urgent); data('taxi-hud', 'overtime', model.overtime);
    text('taxi-cash', model.cash); attribute($('taxi-cash'), 'aria-label', model.cashLabel);
    text('taxi-fares', model.meter || model.fares); text('taxi-speed', model.speed); text('taxi-speed-unit', model.speedUnit); text('taxi-combo', model.combo);
    property('taxi-boost', '--level', Math.round(model.boost * 100) / 100);
    attribute($('taxi-boost'), 'aria-valuenow', Math.round(model.boost * 100));
    if ($('taxi-controller-boost').value !== model.boost) $('taxi-controller-boost').value = model.boost;
  }
  if (!task) return;
  data('taxi-task', 'strip', strip); data('taxi-task', 'held', Boolean(model.note?.hold)); text('task-label', strip === 'test' ? model.stage : '');
  bump('task-multiplier', model.multiplier); text('task-pot', model.pot);
  text('taxi-task-title', strip === 'chain' && model.detail ? '' : model.title); text('task-tag', model.tag); text('taxi-task-detail', model.detail);
  data('taxi-task', 'stage', model.status); data('taxi-task', 'urgent', model.taskUrgent); data('taxi-task', 'arriving', model.arriving);
  data('taxi-task', 'info', model.info);
  text('taxi-party', model.party); data('taxi-party', 'band', model.band);
  text('taxi-next-stop', model.nextStop); data('taxi-next-stop', 'mood', model.mood);
  const progress = model.stopProgress, track = $('taxi-stop-progress').parentElement;
  hide(track, !progress?.visible);
  if (progress) {
    attribute(track, 'aria-label', progress.label); attribute(track, 'aria-valuenow', Math.round(progress.fraction * 100));
    width('taxi-stop-progress', `${progress.fraction * 100}%`);
  }
  const timer = model.timer;
  hide($('taxi-timer'), !timer || strip === 'chain'); hide($('taxi-timer-fill').parentElement, !timer || timer.fraction === null);
  if (timer) {
    text('taxi-timer', timer.text); data('taxi-timer', 'rating', timer.tone); data('taxi-timer-fill', 'rating', timer.tone);
    attribute($('taxi-timer'), 'aria-label', timer.label);
    if (timer.fraction !== null) width('taxi-timer-fill', `${timer.fraction * 100}%`);
  }
  if (model.navigation) {
    text('taxi-nav-distance', model.navigation.distance); attribute($('taxi-nav'), 'aria-label', model.navigation.label);
  }
}

export function renderLocationHud(model) {
  text('distance', model.distance); text('city-heading', model.heading); text('city-location', model.place);
  text('world-map-here', model.place); text('city-cash', model.cash);
}
