import { PAVEMENT_LEVEL as G } from './city-route.js';
import { TALL_OLD } from './tall-old.js';
import { TALL_CIVIC } from './tall-civic.js';
import { TALL_WORKS } from './tall-works.js';
import { TALL_GARDENS } from './tall-gardens.js';
import { TALL_MODERN } from './tall-modern.js';
import { TALL_PLACES } from './city-places.js';

// The tall landmarks by kind (see TALL_PLACES in city-places.js), each in a
// module with others like it. A kind is:
//   build(kit)     a generator that builds it, a few steps each about a
//                  millisecond, from the pieces buildLandmarkSteps hands it
//   court(W, D)    how wide its forecourt is, if not half its front
//   keep(site)     what stands over or before its front that the grounds'
//                  pieces keep off, as rectangles { u, v, w, d, over }
//   held(site)     what it lays out on its grounds itself, or wants open, as
//                  rectangles { u, v, w, d } the trees and the grounds' pieces
//                  keep off
//   grounds        what its grounds hold, as an entry of GROUNDS
//   movers(place)  its moving parts, if it has any (see city-movers.js)
const placeholder = { *build({ W, D, front, localRing, bodies, entrance, nameBoard, record, solidBody }) {
  const body = localRing(W, D); bodies.prism(body, G, G + 9, '#c9bda6'); bodies.polygon(body, G + 9, '#8d8c80'); entrance(0, front); nameBoard(G + 4, G + 6, W * .5); record(9); solidBody(body, G + 9); } };
export const TALL_LANDMARKS = { ...Object.fromEntries(Object.keys(TALL_PLACES).map(type => [type, placeholder])), ...TALL_OLD, ...TALL_CIVIC, ...TALL_WORKS, ...TALL_GARDENS, ...TALL_MODERN };
