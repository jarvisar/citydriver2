import StreamlineGenerator from './streamlines.js';
import { bufferPolyline, calcPolygonArea, distanceToPolyline, insidePolygon, offsetPolylineClean, extendPolyline, polylineLength, splitPolygonByPolyline } from './polygon-util.js';
import { filletPolyline, clipInside } from './road-network.js';
import { simplify } from './simplify.js';

// Whether a line comes back within `apart` of itself: two points on it
// nearer than that, though a half turn that wide or more apart along it.
// A river's bank roads either side of both reaches meet there, or the inner
// bank of a bend tighter than the bank folds into a spike.
export function doublesBack(line, apart) {
  const points = [line[0]], along = [0];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], length = a.distanceTo(b), count = Math.max(1, Math.ceil(length / 5));
    for (let k = 1; k <= count; k++) { points.push(a.clone().add(b.clone().sub(a).multiplyScalar(k / count))); along.push(along.at(-1) + length / count); }
  }
  const turn = Math.PI * apart / 2;
  for (let i = 0, j = 0; i < points.length; i++) {
    while (j < points.length && along[j] - along[i] < turn) j++;
    for (let k = j; k < points.length; k++) if (points[i].distanceTo(points[k]) < apart) return true;
  }
  return false;
}

// Integrates a river across an island, with controllable noise. params extend
// the streamline params with riverNoise ({ noiseEnabled, noiseSize,
// noiseAngle }), riverBankSize and riverSize, and riverApart (see
// doublesBack).
export default class WaterGenerator extends StreamlineGenerator {
  constructor(integrator, origin, worldDimensions, params, tensorField, random = Math.random) {
    super(integrator, origin, worldDimensions, params, random);
    this.tensorField = tensorField;
    this.TRIES = 100;
    this.hasRiver = false;
    this.riverCentre = null;  // Smoothed center line, from shore to shore
    this.riverPolygon = [];
    this.banks = [];  // The road along each bank
  }
  // shore: the island's outline, a ring
  createRiver(shore) {
    if (this.params.riverNoise.noiseEnabled) this.tensorField.enableGlobalNoise(this.params.riverNoise.noiseAngle, this.params.riverNoise.noiseSize);
    // One smoothed center line is the river: its channel, the bank roads either
    // side of it and the water the game draws are all offsets of it, so the
    // quays are the same width all along and no bank road dips into the water.
    let centre = null, major;
    for (let i = 0; i < this.TRIES && !centre; i++) {
      major = this.random() < .5;
      const seed = this.getSeed(major);
      if (seed === null) break;
      const smooth = filletPolyline(simplify(this.extendStreamline(this.integrateStreamline(seed, major)), 3), this.params.riverRadius ?? 90);
      // (where the stream runs out to sea and back, its longest run on land)
      const run = clipInside(smooth, shore).sort((a, b) => polylineLength(b) - polylineLength(a))[0];
      if (run && this.suits(run, shore)) centre = run;
    }
    this.tensorField.disableGlobalNoise();
    if (!centre) return false;
    this.hasRiver = true;
    this.riverCentre = centre;
    this.riverPolygon = bufferPolyline(centre, this.params.riverSize - this.params.riverBankSize);
    // (offsets of the center carried on out to sea, so both reach the ring road)
    this.banks = [1, -1].map(side => offsetPolylineClean(extendPolyline(centre, 150), side * this.params.riverSize)).filter(line => line.length > 1);
    if (this.banks.length < 2) { this.tensorField.river = this.riverPolygon; return true; }
    this.tensorField.river = [...this.banks[0], ...this.banks[1].slice().reverse()];
    // Dense samples, so the separation tests see the banks all along
    for (const road of this.banks) this.grid(major).addPolyline(this.complexifyStreamline(road));
    return true;
  }
  // Whether a line across the island will do for its river: from shore to
  // shore, meeting both well across, with real land on either bank. Not one
  // that runs along the shore, beside the ring road: it would leave the ring
  // on a causeway two roads wide between river and sea; nor one that doubles
  // back on itself, with no room between its reaches for their banks.
  suits(line, shore) {
    const { riverMinLength = 600, riverEdgeRun = 150, riverApart = 2 * this.params.riverSize, riverLeast = .08, riverMouth = .6 } = this.params;
    if (insidePolygon(line[0], shore) || insidePolygon(line.at(-1), shore) || polylineLength(line) < riverMinLength) return false;
    const closed = [...shore, shore[0]];
    if (this.across(line, closed) < riverMouth || this.across(line.slice().reverse(), closed) < riverMouth || this.alongEdge(line, closed) > riverEdgeRun || doublesBack(line, riverApart)) return false;
    const banks = splitPolygonByPolyline(shore, line).map(calcPolygonArea), land = banks.reduce((sum, area) => sum + area, 0);
    return banks.length > 1 && banks.every(area => area > land * riverLeast);
  }
  // How squarely a line sets out from the shore: 1 straight in, 0 along it
  across(line, shore, reach = 120) {
    let k = 1;
    while (k < line.length - 1 && line[0].distanceTo(line[k]) < reach) k++;
    const inland = line[k].clone().sub(line[0]).normalize();
    let least = Infinity, along = null;
    for (let i = 1; i < shore.length; i++) { const d = shore[i].distanceToSquared(line[0]); if (d < least) { least = d; along = shore[i].clone().sub(shore[i - 1]).normalize(); } }
    return Math.abs(inland.x * along.y - inland.y * along.x);
  }
  // How far a line runs within `riverEdge` meters of the shore, away from its ends
  alongEdge(line, shore, { margin = this.params.riverEdge ?? 170, mouth = 250 } = {}) {
    const total = polylineLength(line);
    let along = 0, near = 0;
    for (let i = 1; i < line.length; i++) {
      const p = line[i], step = p.distanceTo(line[i - 1]);
      along += step;
      if (along > mouth && total - along > mouth && distanceToPolyline(p, shore) < margin) near += step;
    }
    return near;
  }
  // Insert samples until neighbors are at most dstep apart
  complexifyStreamline(s) {
    const out = [];
    for (let i = 0; i < s.length - 1; i++) out.push(...this.complexifyStreamlineRecursive(s[i], s[i + 1]));
    return out;
  }
  complexifyStreamlineRecursive(v1, v2) {
    if (v1.distanceToSquared(v2) <= this.paramsSq.dstep) return [v1, v2];
    const halfway = v1.clone().add(v2.clone().sub(v1).multiplyScalar(.5));
    const complex = this.complexifyStreamlineRecursive(v1, halfway);
    complex.push(...this.complexifyStreamlineRecursive(halfway, v2));
    return complex;
  }
  // Pushes both ends out past the domain edge (mutates)
  extendStreamline(streamline) {
    streamline.unshift(streamline[0].clone().add(streamline[0].clone().sub(streamline[1]).setLength(this.params.dstep * 5)));
    streamline.push(streamline[streamline.length - 1].clone().add(
      streamline[streamline.length - 1].clone().sub(streamline[streamline.length - 2]).setLength(this.params.dstep * 5)));
    return streamline;
  }
}
