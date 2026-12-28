// The district card (heading, district and fleet balance) only comes up for a
// few seconds on driving into a district, at the start of a drive, and when
// the balance changes. A new name has to hold for a moment first, and one
// shown in the last half minute isn't shown again: along the water the name
// flicks between Harbor or Riverfront and the district behind it.
const SHOWN = 4, HOLD = 1.5, AGAIN = 30;

export class DistrictCard {
  constructor(element = document.querySelector('.city-hud')) {
    this.element = element; this.current = null; this.next = null; this.since = 0; this.until = -Infinity;
    this.shown = new Map(); this.balance = null;
  }
  announce(place, time) {
    this.current = place; this.next = null; this.shown.set(place, time); this.until = time + SHOWN;
  }
  // `free`: in free drive. `moving`: and nothing holds it (a menu, a new city).
  update(place, balance, time, { free, moving }) {
    const driving = free && moving;
    if (driving && this.balance !== null && balance !== this.balance) this.until = time + SHOWN;
    this.balance = balance;
    if (!free) this.current = null;
    else if (driving) {
      if (this.current === null) this.announce(place, time);
      else if (place === this.current) this.next = null;
      else if (place !== this.next) { this.next = place; this.since = time; }
      else if (time - this.since >= HOLD) {
        if (time - (this.shown.get(place) ?? -Infinity) > AGAIN) this.announce(place, time);
        else this.current = place;
      }
    }
    const show = String(driving && time < this.until);
    if (this.element.dataset.show !== show) this.element.dataset.show = show;
  }
}
