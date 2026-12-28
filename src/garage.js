import { carArt, gearArt } from './car-art.js';
import { DEFAULT_PAINT, DEFAULT_PAINT_NAME, PAINTS, PAINT_PRICE, RAINBOW_NAME, RAINBOW_PAINT, paintName, readPaint } from './car-paint.js';
import { GEAR, ROUTE_PAINT, carEntry, carPrice, shopName } from './cars.js';
import { fleetMoney, garageModel, readyToBuy, savingFor, shownPaint, wornPaint } from './chooser-model.js';
import { $ } from './hud-dom.js';
import { readSetting, saveSetting } from './settings.js';
import { pressOnRelease } from './touch-stick.js';

const SEEN_KEY = 'citydriver-garage-seen';
const metersHtml = meters => meters.map(({ label, level }) =>
  `<span class="car-meter"><span>${label}</span><span class="car-meter-track"><span style="width:${level}%"></span></span></span>`).join('');
// With no garage color set, every car shows the finish it arrived in. The
// default car has none of its own, so it shows the city's.
const ownPaint = id => carEntry(id).plain ? ROUTE_PAINT.city : carEntry(id).paint;
// (how far off the car being saved for is)
const toGo = saving => saving.short ? `${saving.label} · ${fleetMoney(saving.short)} to go` : `${saving.label} · ready to buy`;

// The garage dialog: the cars and the gear with their prices, an unowned one's
// offer, the cabs' liveries and the paint. garageModel says what is in it, for
// the page and the headset alike. `actions` are what a choice does to the
// drive, `dress` puts the paint on the car in the street, and `shopping` is
// whether the whole garage is open (in a shift it is only the cabs).
export function setupGarage({ game, fleet, career, vehicle, shopping, dress, toast, cue, actions }) {
  const dialog = $('car-dialog'), swatches = $('paint-swatches'), well = $('paint-custom-well'), custom = $('paint-custom');
  // One color dresses the whole garage and follows the player from car to car
  // (null: every car its own). It is saved with the fleet, since it costs
  // money (see TaxiFleet.setPaint): this is the color worn, paid for or not.
  let paint = fleet.paint;
  // The unowned car whose offer is open over the cards, and the one last drawn
  let offerId = null, offerShown = null;
  const inShift = () => game.started && game.mode === 'taxi';
  const choices = (shift = !shopping()) => garageModel({ carId: game.carId, paint, ownPaint, fleet, offer: offerId, career, shift },
    { ...actions, chooseLivery, applyPaint, openOffer, closeOffer, saveFor });
  // A garage car as it should look (see wornPaint), and one color of it for a portrait
  // (the rainbow cycles the cards' paint in CSS, from each car's own color, but for the cabs)
  const worn = id => wornPaint(id, fleet, paint);
  const cardPaint = id => shownPaint(id, fleet, paint, ownPaint);
  const shopCard = id => dialog.querySelector(GEAR[id] ? `[data-gear="${id}"]` : `[data-car="${id}"]`);

  // The cards, under a heading for each kind (cabs, cars, specials, aircraft),
  // with the cabs' liveries under theirs, and the paints
  function build() {
    const { cars, gear } = choices(false), sections = new Map();
    for (const car of cars) sections.set(car.group, [...sections.get(car.group) ?? [], car]);
    const livery = '<div class="garage-livery"><div class="garage-livery-heading"><span>Livery</span><span id="garage-livery-name" role="status"></span></div>'
      + '<div id="garage-liveries" class="paint-swatches" role="radiogroup" aria-label="Cab livery"></div><p id="garage-career" class="garage-livery-note"></p></div>';
    $('garage-sections').innerHTML = [...sections].map(([group, cars], index) => `<h3 id="garage-group-${index}" class="garage-subheading" data-group="${group}">${group}</h3>`
      + (cars.some(car => carEntry(car.id).taxi) ? livery : '')
      // The portrait is drawn in whatever the garage is wearing, so the grid
      // doubles as the preview: one color repaints the whole fleet at once.
      + `<div class="chooser-options car-options" role="group" aria-labelledby="garage-group-${index}" data-group="${group}">${cars.map(({ id, label, meters }) =>
        `<button type="button" class="chooser-card car-card" data-car="${id}" aria-label="${label}" aria-current="false" style="--car-paint:${cardPaint(id)}">`
          + '<span class="car-price" hidden></span>' + carArt(id)
          + `<span class="chooser-card-copy"><span class="chooser-card-title">${label}</span>`
          + `<span class="car-meters">${metersHtml(meters)}</span><span class="chooser-current">CURRENT CAR</span></span></button>`).join('')}</div>`).join('')
      // (and the gear, the jetpack, under its own heading)
      + '<h3 id="garage-group-gear" class="garage-subheading" data-group="Gear">Gear</h3><div class="chooser-options car-options" role="group" aria-labelledby="garage-group-gear" data-group="Gear">'
      + gear.map(({ id, label, about }) => `<button type="button" class="chooser-card car-card gear-card" data-gear="${id}" aria-label="${label}">`
        + '<span class="car-price" hidden></span>' + gearArt(id)
        + `<span class="chooser-card-copy"><span class="chooser-card-title">${label}</span><span class="gear-about">${about}</span></span></button>`).join('') + '</div>';
    // (a car the fleet owns is picked, any other opens its offer)
    for (const button of dialog.querySelectorAll('[data-car]')) pressOnRelease(button, () => choices().cars.find(car => car.id === button.dataset.car)?.activate(), { keepFocus: true });
    for (const button of dialog.querySelectorAll('[data-gear]')) pressOnRelease(button, () => choices().gear.find(item => item.id === button.dataset.gear)?.activate(), { keepFocus: true });
    $('garage-liveries').addEventListener('click', event => {
      const swatch = event.target.closest('[data-livery]');
      if (!swatch) return;
      choices().liveries.find(livery => livery.id === swatch.dataset.livery)?.activate();
      $('garage-liveries').querySelector(`[data-livery="${swatch.dataset.livery}"]`)?.focus();
    });
    $('paint-note').textContent = `Paint applies to every car except cabs, which wear a livery. A new color is ${fleetMoney(PAINT_PRICE)}, and each car's own color is free.`;
    paintCards(); buildPaints();
  }
  // What the garage says about money: a price on each car the fleet doesn't
  // own (gold once it can be bought), the balance over them all, and the car
  // being saved for. An offer, when one is open, takes the cards' place.
  function render() {
    const garage = choices(), { saving } = garage;
    // (in a shift it shows only the cabs and their liveries: see garageModel)
    dialog.dataset.shift = String(garage.shift); paintCards();
    $('garage-wallet').textContent = garage.summary;
    $('garage-saving').textContent = garage.shift ? 'Cab changes apply to the next shift' : !saving ? 'All cars owned' : saving.short
      ? `${saving.chosen ? 'Saving for' : 'Next:'} ${toGo(saving)}` : toGo(saving);
    for (const car of [...garage.cars, ...garage.gear]) {
      const card = shopCard(car.id), tag = card?.querySelector('.car-price');
      if (!card) continue;
      tag.hidden = Boolean(car.current); tag.textContent = car.owned ? car.shiftCab ? 'Shift cab' : 'Owned' : car.goal ? `Saving · ${car.value}` : car.value;
      card.dataset.owned = String(car.owned); card.dataset.affordable = String(car.affordable); card.dataset.shiftCab = String(Boolean(car.shiftCab));
      card.setAttribute('aria-label', car.owned ? `${car.label}${car.shiftCab ? ', shift cab' : ''}` : `${car.label}, ${car.value}${car.affordable ? ', can buy now' : ''}`);
      if (car.gear) card.querySelector('.gear-about').textContent = car.about;
      else { card.setAttribute('aria-current', String(car.current)); card.querySelector('.chooser-current').textContent = garage.shift ? 'NEXT SHIFT' : 'CURRENT CAR'; }
    }
    $('garage-liveries').innerHTML = garage.liveries.map(({ id, current, disabled, swatch, accessibilityLabel }) =>
      `<button type="button" class="paint-swatch garage-livery-swatch" role="radio" aria-checked="${current}" data-livery="${id}" data-locked="${disabled}"
          style="--swatch:${swatch}" aria-label="${accessibilityLabel}" title="${accessibilityLabel}" ${disabled ? 'disabled' : ''}><span class="paint-chip" aria-hidden="true"></span></button>`).join('');
    $('garage-livery-name').textContent = garage.liveryName; $('garage-career').textContent = garage.career;
    renderBank();
    renderOffer(garage.offer);
    // (what the balance covers has a say in the paints too)
    refreshPaints();
  }
  // (a run's results end on the balance and the car it is going toward.
  // `news`: the cab just taken in the garage, since a toast doesn't show there)
  function renderBank(news = '') {
    const saving = savingFor(fleet);
    for (const label of document.querySelectorAll('[data-bank=balance]')) label.textContent = `${news}Balance ${fleetMoney(fleet.balance)}`;
    for (const label of document.querySelectorAll('[data-bank=next]')) label.textContent = saving ? toGo(saving) : '';
    for (const bar of document.querySelectorAll('[data-bank=bar]')) bar.value = saving?.fraction ?? 1;
  }

  function renderOffer(offer) {
    const panel = $('garage-offer');
    // (All cars sits in the heading, where it stays in reach however far the offer scrolls, in place of the balance the offer shows itself)
    panel.hidden = !offer; $('paint-shop').hidden = Boolean(offer); $('garage-sections').hidden = Boolean(offer);
    $('offer-back').hidden = !offer; $('garage-wallet').parentElement.hidden = Boolean(offer);
    if (!offer) { offerShown = null; return; }
    if (offerShown !== offer.id) {
      offerShown = offer.id;
      $('offer-art').innerHTML = offer.gear ? gearArt(offer.id) : carArt(offer.id);
      // (gear has no meters: it says what it does)
      $('offer-meters').innerHTML = offer.gear ? `<span class="gear-about">${offer.about}</span>` : metersHtml(offer.meters);
    }
    if (offer.gear) $('offer-meters').firstChild.textContent = offer.about;
    panel.style.setProperty('--car-paint', offer.paint); panel.dataset.group = offer.group;
    $('offer-group').textContent = offer.group; $('offer-name').textContent = offer.label; $('offer-price').textContent = offer.price;
    $('offer-progress').textContent = offer.progress; $('offer-savings').value = offer.fraction;
    const buy = $('offer-buy'), test = $('offer-test'), goal = $('offer-goal');
    buy.textContent = offer.buy; buy.disabled = !offer.canBuy; buy.dataset.primary = String(offer.canBuy);
    test.textContent = `${offer.trying} · ${offer.test}`; test.disabled = !offer.canTest; test.dataset.primary = String(!offer.canBuy && offer.canTest);
    goal.textContent = offer.goal ? 'Saving for this' : 'Save for this'; goal.setAttribute('aria-pressed', String(offer.goal)); goal.hidden = !offer.canSave;
    $('offer-note').textContent = offer.note; $('offer-earn').textContent = offer.earn; $('offer-earn').hidden = !offer.earn;
  }
  function openOffer(id) {
    offerId = id; render(); game.needsRender = true;
    // (Buy if it can be bought, else whatever can be done, with as much of the offer above it in view as fits)
    const first = [$('offer-buy'), $('offer-test'), $('offer-goal')].find(button => !button.disabled && !button.hidden);
    dialog.scrollTop = 0; first.focus({ preventScroll: true }); first.scrollIntoView({ block: 'nearest' });
  }
  function closeOffer() {
    const id = offerId;
    offerId = null; render(); game.needsRender = true;
    if (id) shopCard(id)?.focus();
  }
  // Back a step: out of an offer to the cars. False if there was none to leave.
  function back() {
    if (!offerId) return false;
    closeOffer(); return true;
  }
  pressOnRelease($('offer-back'), closeOffer, { keepFocus: true });
  for (const id of ['offer-buy', 'offer-test', 'offer-goal'])
    pressOnRelease($(id), () => choices().offer?.items.find(item => item.id === id && !item.disabled)?.activate(), { keepFocus: true });

  // The car to save for (null: none), shown on the results and in the garage,
  // and said once in free drive when the balance first covers it, unless it already does
  let goalTold = null;
  function saveFor(id) {
    if (!fleet.setGoal(id)) return;
    goalTold = id && fleet.balance >= carPrice(id) ? id : null;
    if (id) toast(`Saving for the ${shopName(id)}`);
    render(); game.needsRender = true;
  }
  function tellGoal() {
    const { goal } = fleet;
    if (!goal || goal === goalTold || fleet.balance < carPrice(goal) || !game.started || game.paused || game.mode !== 'free') return;
    goalTold = goal; toast(`${shopName(goal)} · Ready to buy in the Garage`, 'goal'); cue('goal');
  }

  // Cars the balance has come to cover since the garage was last open. The
  // garage tile and the pause button are marked until it is opened again.
  let seen = new Set(), markedAt = null;
  try { seen = new Set(JSON.parse(readSetting(SEEN_KEY) ?? '[]')); } catch { /* Damaged. */ }
  const newToBuy = () => readyToBuy(fleet).filter(id => !seen.has(id));
  function see(ids) { seen = new Set(ids); saveSetting(SEEN_KEY, JSON.stringify(ids)); }
  function mark() {
    if (markedAt === fleet.balance) return;
    markedAt = fleet.balance;
    // (one the balance no longer covers is news again when it does)
    const still = readyToBuy(fleet).filter(id => seen.has(id));
    if (still.length < seen.size) see(still);
    const news = String(newToBuy().length > 0);
    for (const id of ['pause', 'menu-garage']) $(id).dataset.news = news;
  }

  // The pause menu's Garage tile: the car (in a shift, the next shift's cab), and what is next to buy
  let tileCar = null;
  function renderTile() {
    const id = inShift() ? fleet.selected : game.carId, saving = savingFor(fleet), ready = newToBuy();
    if (tileCar !== id) { tileCar = id; $('garage-tile-art').innerHTML = carArt(id); }
    $('garage-tile-art').style.setProperty('--car-paint', cardPaint(id));
    $('garage-tile-next').textContent = saving ? toGo(saving) : 'All cars owned';
    $('garage-tile-progress').value = saving?.fraction ?? 1;
    $('garage-tile-badge').hidden = !ready.length; $('garage-tile-badge').textContent = ready.length > 1 ? `${ready.length} ready to buy` : 'Ready to buy';
  }
  const pickName = () => inShift() ? `${carEntry(fleet.selected).name} · next shift` : carEntry(game.started && game.mode !== 'free' ? vehicle.carId : game.carId).name;
  // After another car is picked or got into
  function showPick() {
    for (const { id, current } of choices().cars) shopCard(id)?.setAttribute('aria-current', String(current));
    $('current-car').textContent = pickName();
    $('change-car').setAttribute('aria-label', `Garage: ${pickName()}`);
    refreshPaints();
  }

  // A cab's livery (rank unlocks them). It is only paint, so unlike a cab it can change mid-shift.
  function chooseLivery(id) {
    if (!fleet.setLivery(id, career)) return;
    dress(); render();
  }
  function buildPaints() {
    const { paints } = choices();
    swatches.innerHTML = paints.map(choice => `<button type="button" class="paint-swatch${choice.id === DEFAULT_PAINT ? ' paint-default' : ''}" role="radio" aria-checked="${choice.current}" data-paint="${choice.id}" style="--swatch:${choice.swatch}" aria-label="${choice.label}" title="${choice.label}"><span class="paint-chip" aria-hidden="true"></span></button>`).join('');
    for (const swatch of swatches.querySelectorAll('[data-paint]')) {
      const choice = paints.find(choice => choice.id === swatch.dataset.paint);
      swatch.addEventListener('click', choice.activate);
      for (const event of ['pointerenter', 'focus']) swatch.addEventListener(event, () => { $('paint-current').textContent = choice.label; });
      for (const event of ['pointerleave', 'blur']) swatch.addEventListener(event, showPaintName);
    }
    refreshPaints();
  }
  // (the custom color is shown while it is picked, and paid for once it is let go)
  custom.addEventListener('input', () => applyPaint(custom.value, { preview: true }));
  custom.addEventListener('change', () => applyPaint(custom.value));
  function paintCards() {
    for (const card of dialog.querySelectorAll('[data-car]')) card.style.setProperty('--car-paint', cardPaint(card.dataset.car));
    dialog.dataset.rainbow = String(paint === RAINBOW_PAINT);
  }
  function showPaintName() {
    $('paint-current').textContent = paint === RAINBOW_PAINT ? RAINBOW_NAME : paint ? paintName(paint) ?? paint.toUpperCase() : DEFAULT_PAINT_NAME;
  }
  function refreshPaints() {
    for (const choice of choices().paints) {
      const swatch = swatches.querySelector(`[data-paint="${choice.id}"]`);
      swatch?.setAttribute('aria-checked', String(choice.current));
      if (swatch) swatch.disabled = choice.disabled;
    }
    const mixed = Boolean(paint) && paint !== RAINBOW_PAINT && !PAINTS.some(swatch => swatch.color === paint), own = mixed ? paint : ownPaint(game.carId);
    well.dataset.active = String(mixed);
    well.style.setProperty('--swatch', own);
    custom.value = own; custom.disabled = fleet.balance < PAINT_PRICE && !mixed;
    showPaintName();
  }
  // The color lands on the car where it stands (but a cab: see wornPaint) and
  // on every card at once. Default clears it, and the fleet goes back to its
  // own finishes. A new color is paid for as it is chosen (`preview`: shown
  // but not paid for, and put back if the garage closes on it).
  function applyPaint(value, { preview = false } = {}) {
    const color = value === DEFAULT_PAINT ? null : value === RAINBOW_PAINT ? RAINBOW_PAINT : readPaint(value);
    if (value !== DEFAULT_PAINT && !color) return;
    if (!preview && !fleet.setPaint(color)) {
      showPaint(fleet.paint);
      $('paint-current').textContent = `A new color is ${fleetMoney(PAINT_PRICE)}`;
      return;
    }
    showPaint(color);
    if (!preview) render();
  }
  function showPaint(color) {
    paint = color;
    dress(); paintCards(); refreshPaints();
  }

  function open() {
    offerId = null; render();
    markedAt = null; see(readyToBuy(fleet));
    dialog.showModal(); dialog.scrollTop = 0;
    shopCard(shopping() ? game.carId : fleet.selected).focus();
  }
  function close() { offerId = null; dialog.close(); }
  dialog.addEventListener('cancel', event => { if (back()) event.preventDefault(); });
  // (and a custom color picked but never let go is put back)
  dialog.addEventListener('close', () => { offerId = null; if (paint !== fleet.paint) showPaint(fleet.paint); });

  return { build, render, renderBank, renderTile, showPick, buildPaints, applyPaint, open, close, back, choices, worn, pickName, tellGoal, mark, get paint() { return paint; } };
}
