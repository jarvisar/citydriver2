import { cityJumps } from './world/city-jumps.js';
import { Save } from './save.js';

// Jumps in free drive (see CarAir and city-jumps.js): how far each of the
// city's named jumps has been taken (stars, for this visit, as the places
// are), and the longest and highest jumps ever, which are saved.
const KEY = 'citydriver-jumps';
const STAR = '★', NO_STAR = '☆';
// Each star newly taken off a named jump pays into the fleet balance
export const STAR_PAY = 100;

export const starText = count => STAR.repeat(count) + NO_STAR.repeat(3 - count);

export class JumpBook {
  constructor(storage = null) {
    this.store = new Save(storage, KEY, 1); this.best = new Map();
    this.records = { longest: 0, air: 0, turns: 0, jumps: 0 };
    this.sync();
  }
  get saved() { return this.store.kept; }
  // Another tab's records are picked up before a landing changes them (see TaxiFleet.sync)
  sync() {
    const saved = this.store.read();
    for (const key of Object.keys(this.records)) if (Number.isFinite(saved?.[key]) && saved[key] >= 0) this.records[key] = saved[key];
  }
  // The city's named jumps: loading ramps and the river jump (mounds have no names)
  get sites() { return cityJumps().sites.filter(site => site.stars); }
  stars(site, distance = this.best.get(site.id) ?? 0) { return site.stars.filter(d => distance >= d).length; }
  // How many of the city's named jumps have been landed
  get landed() { return this.sites.filter(site => this.best.has(site.id)).length; }
  // A landing: `gained`, the stars it newly took off a named jump, for one of
  // those its `name` and the `stars` this landing reached, and `gold`, whether
  // it was worth a chime. Null for one in the river.
  land(event) {
    if (event.landing === 'splash') return null;
    this.sync();
    // (off a named jump and down on a roof, it is a jump like any other:
    // the cars past a loading ramp are there to be cleared)
    const distance = Math.round(event.distance), spun = event.landing === 'spun', site = event.jump?.stars && !event.roof ? event.jump : null;
    const records = this.records, turns = Math.abs(event.turns);
    records.jumps++;
    // (a spin out lands, but badly: no records from it)
    if (!spun) {
      records.longest = Math.max(records.longest, distance); records.turns = Math.max(records.turns, turns);
      records.air = Math.max(records.air, +event.air.toFixed(2));
    }
    this.store.write(records);
    if (!site || spun) return { gained: 0, gold: turns > 0 && !spun };
    const stars = this.stars(site, distance), had = this.stars(site);
    this.best.set(site.id, Math.max(distance, this.best.get(site.id) ?? 0));
    return { gained: Math.max(0, stars - had), gold: stars > 0, name: site.name, stars };
  }
}
