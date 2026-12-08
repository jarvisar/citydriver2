// The graphics controller supplies the detail budget (see QUALITY_LEVELS):
// `ahead` of 5 is a radius of three detailed cells, 4 two, and less one.
// The immediate 3 x 3 collision neighborhood is complete at every level, and
// a distant ring keeps the horizon filled.
// `skyline` is how many cells deep the ring of skyline blocks round them is,
// before the far city takes over (see city-far.js).
const DEFAULT = { behind: 3, ahead: 5, skyline: 2 };
let resident = DEFAULT;
export const residentWindow = () => resident;
export function setResidentWindow({ behind, ahead, skyline = DEFAULT.skyline } = DEFAULT) {
  resident = { behind, ahead, skyline };
}
