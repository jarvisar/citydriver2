import { CITY, cityStyleDistrict } from './world/city.js';
import { averagePoint, insidePolygon, polygonBounds } from './mapgen/polygon-util.js';

// Whether buildings stand between a lens and a spot in the streets, however
// far off: roughly, from the lots alone, since only the streets round the
// player have colliders (see CityTraffic.spawn). Each cell of the city holds
// how high its lot is built at the least, which is low (a gap between two
// houses is no gap from most places), and a spot is out of sight where the
// line to it runs BLOCKED m through lots, under that height. (Asking less of
// it, cars turned up in the open spaces among the towers.)
const CELL = 8, STEP = 5, BLOCKED = 25, LOW = 6, HIGHER = { Downtown: 14, Midtown: 10 };
export class CitySight {
  constructor(city = CITY) {
    this.minX = city.minX; this.minY = city.minY;
    this.columns = Math.ceil((city.maxX - city.minX) / CELL); this.rows = Math.ceil((city.maxY - city.minY) / CELL);
    this.heights = new Uint8Array(this.columns * this.rows);
    for (const lot of city.lots) {
      const b = polygonBounds(lot), middle = averagePoint(lot), height = HIGHER[cityStyleDistrict(middle.y, middle.x)] ?? LOW;
      for (let row = Math.max(0, Math.floor((b.minY - this.minY) / CELL)); row <= Math.min(this.rows - 1, Math.floor((b.maxY - this.minY) / CELL)); row++) {
        for (let column = Math.max(0, Math.floor((b.minX - this.minX) / CELL)); column <= Math.min(this.columns - 1, Math.floor((b.maxX - this.minX) / CELL)); column++) {
          if (insidePolygon({ x: this.minX + (column + .5) * CELL, y: this.minY + (row + .5) * CELL }, lot)) this.heights[row * this.columns + column] = height;
        }
      }
    }
  }
  // Whether a car at (s, u) is hidden from a lens at (lensS, lensU), `up` m over the streets
  hides(lensS, lensU, up, s, u) {
    const ds = lensS - s, du = lensU - u, distance = Math.hypot(ds, du), rise = (up - 1.5) / distance;
    let through = 0;
    for (let d = STEP; d < distance; d += STEP) {
      const height = 1.5 + rise * d;
      if (height > HIGHER.Downtown) return false;
      const column = Math.floor((u + du / distance * d - this.minX) / CELL), row = Math.floor((s + ds / distance * d - this.minY) / CELL);
      if (column < 0 || row < 0 || column >= this.columns || row >= this.rows || this.heights[row * this.columns + column] < height) continue;
      through += STEP;
      if (through >= BLOCKED) return true;
    }
    return false;
  }
}
