import Tensor from './tensor.js';
import { Grid, Radial, FIELD_TYPE } from './basis-field.js';
import { insideIndexed, SURELY } from './polygon-util.js';
import { createNoise2D } from './simplex-noise.js';

const smoothstep = t => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

// Combines basis fields. Rotational noise is added inside parks, over the
// whole domain while the river is being integrated, and over any
// neighborhood given its own; near the ring road the streets turn to meet it
// square.
export default class TensorField {
  constructor(noiseParams, random = Math.random) {
    this.noiseParams = noiseParams;
    this.noise2D = createNoise2D(random);
    this.basisFields = [];
    this.patches = [];
    // Land is all inside `land`, a ring (everywhere, with none), less `river`
    this.parks = []; this.land = null; this.river = [];
    this.ignoreRiver = false;
    // Rotational noise over some neighborhoods rather than the whole
    // domain: each { angle, size, share } turns the streets as much as
    // share(point), from 0 to 1, says the point is in them
    this.districtNoise = [];
  }
  enableGlobalNoise(angle, size) {
    this.noiseParams.globalNoise = true; this.noiseParams.noiseAngleGlobal = angle; this.noiseParams.noiseSizeGlobal = size;
  }
  disableGlobalNoise() { this.noiseParams.globalNoise = false; }
  addGrid(centre, size, decay, theta) { this.addField(new Grid(centre, size, decay, theta)); }
  addField(field) { this.basisFields.push(field); }
  // A place with a pattern of its own laid over the grids: wholly its own
  // within `inner` meters of its middle, giving way to them by `outer`
  // (nearer here and further there, so a grid's patch is no circle)
  addPatch(field, inner, outer) { this.patches.push({ field, inner, outer, centre: field.centre, radial: field.FIELD_TYPE === FIELD_TYPE.Radial }); }
  samplePoint(point) {
    // Degenerate point
    if (!this.onLand(point)) return Tensor.zero;
    // Default field is a grid
    if (this.basisFields.length === 0) return new Tensor(1, [0, 0]);
    // (the weighted sum, as Tensor.add makes it: streets are traced through
    // half a million of these, so it is made without a tensor for each field)
    let c2 = 0, s2 = 0;
    for (const field of this.basisFields) { const weight = field.getTensorWeight(point), own = field.getMatrix(point); c2 += own[0] * weight; s2 += own[1] * weight; }
    const tensorAcc = new Tensor(1, [c2, s2]);
    let radialShare = 0;
    for (const { field, inner, outer, centre, radial } of this.patches) {
      const dx = point.x - centre.x, dy = point.y - centre.y, d = Math.sqrt(dx * dx + dy * dy) * (radial ? 1 : 1 + .4 * this.noise2D(point.x / 500, point.y / 500));
      if (d >= outer) continue;
      const share = smoothstep((outer - d) / (outer - inner)), base = tensorAcc.matrix, own = field.getMatrix(point);
      const a = share / (Math.hypot(own[0], own[1]) || 1), b = (1 - share) / (Math.hypot(base[0], base[1]) || 1);
      tensorAcc.matrix = [own[0] * a + base[0] * b, own[1] * a + base[1] * b];
      tensorAcc.r = 1; tensorAcc.oldTheta = true;
      if (radial) radialShare = share;
    }
    // Add rotational noise for parks - range -pi/2 to pi/2
    if (this.inParks(point)) {
      tensorAcc.rotate(this.getRotationalNoise(point, this.noiseParams.noiseSizePark, this.noiseParams.noiseAnglePark));
    }
    if (this.noiseParams.globalNoise) {
      tensorAcc.rotate(this.getRotationalNoise(point, this.noiseParams.noiseSizeGlobal, this.noiseParams.noiseAngleGlobal));
    }
    // A neighborhood's own noise, as much as the point is in it
    for (const { angle, size, share: shareAt } of this.districtNoise) {
      const share = shareAt(point);
      if (share > .01) tensorAcc.rotate(this.getRotationalNoise(point, size, angle) * share);
    }
    if (this.alignment) this.align(point, tensorAcc, radialShare);
    return tensorAcc;
  }
  // Streets near a fixed line (the ring road round the city's edge) turn to
  // run along it or meet it square, more the nearer they are, out to `reach`
  // meters from it (MapGenerator's advice for a waterfront: keep the field
  // parallel to the water there). The line's distance and direction are kept
  // on a grid of `cell` meters.
  alignWith(line, reach, cell = 24) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of line) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    const margin = reach + cell * 2;
    minX -= margin; minY -= margin; maxX += margin; maxY += margin;
    const cols = Math.ceil((maxX - minX) / cell) + 1, rows = Math.ceil((maxY - minY) / cell) + 1, data = new Float32Array(cols * rows * 3);
    // Far from the line is out of reach (a large finite distance, so the interpolation stays a number)
    for (let k = 0; k < data.length; k += 3) { data[k] = 1e6; data[k + 1] = 1; }
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      if (!l2) continue;
      // The direction as a cross (mod 90 degrees), so it interpolates
      const angle = Math.atan2(dy, dx), c4 = Math.cos(4 * angle), s4 = Math.sin(4 * angle);
      const col0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - margin - minX) / cell)), col1 = Math.min(cols - 1, Math.ceil((Math.max(a.x, b.x) + margin - minX) / cell));
      const row0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - margin - minY) / cell)), row1 = Math.min(rows - 1, Math.ceil((Math.max(a.y, b.y) + margin - minY) / cell));
      for (let row = row0; row <= row1; row++) for (let col = col0; col <= col1; col++) {
        const x = minX + col * cell, y = minY + row * cell, k = (row * cols + col) * 3;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)), ex = a.x + dx * t - x, ey = a.y + dy * t - y;
        if (ex * ex + ey * ey > data[k] * data[k] * SURELY) continue;
        const d = Math.hypot(ex, ey);
        if (d < data[k]) { data[k] = d; data[k + 1] = c4; data[k + 2] = s4; }
      }
    }
    this.alignment = { minX, minY, cell, cols, rows, data, reach };
  }
  align(point, tensor, radialShare) {
    const { minX, minY, cell, cols, rows, data, reach } = this.alignment;
    const fx = (point.x - minX) / cell, fy = (point.y - minY) / cell, col = Math.floor(fx), row = Math.floor(fy);
    if (col < 0 || row < 0 || col >= cols - 1 || row >= rows - 1) return;
    const tx = fx - col, ty = fy - row, k00 = (row * cols + col) * 3, k10 = k00 + 3, k01 = k00 + cols * 3, k11 = k01 + 3;
    const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
    const distance = data[k00] * w00 + data[k10] * w10 + data[k01] * w01 + data[k11] * w11;
    if (distance >= reach) return;
    const c4 = data[k00 + 1] * w00 + data[k10 + 1] * w10 + data[k01 + 1] * w01 + data[k11 + 1] * w11;
    const s4 = data[k00 + 2] * w00 + data[k10 + 2] * w10 + data[k01 + 2] * w01 + data[k11 + 2] * w11;
    let delta = (Math.atan2(s4, c4) / 4 - tensor.theta) % (Math.PI / 2);
    if (delta > Math.PI / 4) delta -= Math.PI / 2;
    if (delta < -Math.PI / 4) delta += Math.PI / 2;
    // Streets at 45 degrees to the line could turn either way: they turn
    // less the nearer they are to 45, so the two ways never meet in a seam.
    // A circus keeps its shape.
    const near = smoothstep(1 - distance / reach), square = smoothstep((Math.PI / 4 - Math.abs(delta)) / (Math.PI / 12));
    tensor.rotate(delta * near * square * (1 - radialShare));
  }
  // Noise angle is in degrees
  getRotationalNoise(point, noiseSize, noiseAngle) {
    return this.noise2D(point.x / noiseSize, point.y / noiseSize) * noiseAngle * Math.PI / 180;
  }
  onLand(point) {
    if (this.land && !insideIndexed(point, this.land)) return false;
    return this.ignoreRiver || !insideIndexed(point, this.river);
  }
  inParks(point) {
    for (const p of this.parks) if (insideIndexed(point, p)) return true;
    return false;
  }
}
