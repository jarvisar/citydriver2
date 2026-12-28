// The graphics controller supplies the detail budget (see QUALITY_LEVELS):
// `cells` is how many detailed cells there are out from the car's own. One is
// the 3 x 3 the car can touch, which every level has.
// `skyline` is how many cells deep the ring of skyline blocks round them is,
// before the far city takes over (see city-far.js).
const DEFAULT = { cells: 3, skyline: 2 };
let resident = DEFAULT;
export const residentWindow = () => resident;
export function setResidentWindow({ cells, skyline = DEFAULT.skyline } = DEFAULT) {
  resident = { cells, skyline };
}
// Seen from the air, the blocks the far city hands over at 320 m fill a good
// part of the view, where houses hide them from the street. So up there the
// ring is at least AIR_RING deep, at any level that can afford the draws.
const AIR_RING = 2, AIR_ABOVE = 30, AIR_BELOW = 18;
export const skylineRing = (settings, inAir) => inAir && settings.id !== 'basic' ? Math.max(AIR_RING, settings.skyline) : settings.skyline;
// Whether someone `height` m over the street is up in the air, given whether they were
export const inTheAir = (height, was) => height > (was ? AIR_BELOW : AIR_ABOVE);
