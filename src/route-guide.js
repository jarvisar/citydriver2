import * as THREE from 'three';
import { planRoute, LanePath } from './route-plan.js';
import { insideStop } from './taxi-run.js';

// The way to the drop-off, laid on the road while riders are aboard: chevrons
// down the lane to take, round the corners as the traffic goes, into the ring.
// One mesh and one draw. The pattern is worked out in the shader and averaged
// over each pixel, so far off it settles into a plain line and never shimmers.
//
// The chevrons stay put on the road and the cab drives over them. A soft pulse
// runs along them the way to go. They lie flat and all have one shape, turned
// to the way on: drawn along the line itself they were bent out of shape by
// every corner. A fainter band under them joins them up.
// (blue: nothing else on the road is, where green is the lawns' and yellow the
// center lines', the ring's and the jumps')
export const GUIDE_COLOUR = '#45bdff';
// Half the line's width, how far apart its chevrons are and how far back their
// arms reach (m), as seen from the street and from overhead, where it is small
const STREET = { half: 1.15, spacing: 5.5, arms: 1.45, opacity: .42 }, OVERHEAD = { half: 1.9, spacing: 8, arms: 2.4, opacity: .6 };
const PAINTED = .38;      // The part of the way that is chevron
const PULSES = 48;        // and from pulse to pulse, each this much faster than the cab (m/s)
const PULSE_SPEED = 24;
// How far ahead it is drawn, at rest and more with speed: the turn after a
// fast street has to be seen in time
const REACH = 130, REACH_TIME = 3.2, REACH_MOST = 260;
const LIFT = .045;        // Over the road's paint and fittings
const SWEEP = 170;        // How fast a new way runs out ahead of the cab (m/s)
const FADE = .16;         // How long the old one takes to go (s)
const POINTS = 420, BEHIND = 6, SPARE = 60, CHEVRONS = Math.ceil(POINTS / STREET.spacing) + 1;
// Off the way, or driving back along it, for this long (s) and it is planned
// again. So it is this far (m) past a corner not taken, or a U-turn: a corner
// taken wide goes less far out.
// (Off the streets altogether, no way fits for long: SETTLE s between tries,
// or the line would keep flashing up somewhere new)
const LOST = .3, WRONG_WAY = .9, SETTLE = 1.5, PAST_CORNER = 9, PAST_U_TURN = 5;
const ALWAYS = 1e6;

function createMaterial(uniforms) {
  const material = new THREE.MeshBasicMaterial({ color: GUIDE_COLOUR, transparent: true, opacity: STREET.opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec3 way;
      varying vec3 vWay;`).replace('#include <begin_vertex>', `#include <begin_vertex>
      vWay = way;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      uniform vec4 guideSpan;   // drawn from and to, where the line ends, how far a new one has run out
      uniform vec4 guidePhase;  // of the chevrons and of the pulse, and the pulse's strength
      uniform vec2 guideShape;  // the chevrons' spacing, and their arms' reach back
      varying vec3 vWay;        // across (-1 to 1), meters along, and 1 for a chevron or 0 for the band
      // How much of a stretch w long round x is painted, when a part d of every 1 is
      float painted(float x, float w, float d) {
        float a = x - .5 * w, b = x + .5 * w;
        return (floor(b) * d + min(fract(b), d) - floor(a) * d - min(fract(a), d)) / w;
      }`).replace('#include <color_fragment>', `#include <color_fragment>
      float across = abs(vWay.x), along = vWay.y;
      float acrossPixel = fwidth(vWay.x), alongPixel = fwidth(along);
      float chevron = painted((along + across * guideShape.y) / guideShape.x - guidePhase.x, max((alongPixel + acrossPixel * guideShape.y) / guideShape.x, .0001), ${PAINTED});
      chevron *= 1. - smoothstep(1. - acrossPixel, 1., across);
      float glow = .16 * (1. - smoothstep(.35, 1., across));
      float pulse = .5 + .5 * cos(6.2831853 * (along / ${PULSES.toFixed(1)} - guidePhase.y));
      float shown = smoothstep(guideSpan.x, guideSpan.x + 9., along) * (1. - smoothstep(mix(guideSpan.x, guideSpan.y, .5), guideSpan.y, along))
        * (1. - smoothstep(guideSpan.z - 3., guideSpan.z, along)) * (1. - smoothstep(guideSpan.w - 14., guideSpan.w, along));
      diffuseColor.a *= mix(glow, chevron, vWay.z) * shown * (1. + guidePhase.z * pulse * pulse * pulse);`);
  };
  material.customProgramCacheKey = () => 'route-guide-v2';
  return material;
}

export class RouteGuide {
  constructor(scene) {
    this.enabled = true;
    this.uniforms = { guideSpan: { value: new THREE.Vector4(0, REACH, ALWAYS, ALWAYS) }, guidePhase: { value: new THREE.Vector4() }, guideShape: { value: new THREE.Vector2(STREET.spacing, STREET.arms) } };
    this.shape = STREET;
    this.material = createMaterial(this.uniforms);
    // (a patch of road for each chevron, then the band)
    const index = [], corners = CHEVRONS * 4 + POINTS * 2, quad = i => index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    for (let i = 0; i < CHEVRONS; i++) quad(i * 4);
    for (let i = 0; i < POINTS - 1; i++) quad(CHEVRONS * 4 + i * 2);
    this.positions = new THREE.BufferAttribute(new Float32Array(corners * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.way = new THREE.BufferAttribute(new Float32Array(corners * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', this.positions); this.geometry.setAttribute('way', this.way);
    this.geometry.setIndex(index);
    // (one length of nothing until there is a way, for the warm-up to draw)
    this.geometry.setDrawRange(0, 6);
    this.mesh = new THREE.Mesh(this.geometry, this.material); this.mesh.name = 'route-guide';
    this.mesh.frustumCulled = false; this.mesh.userData.ambientOcclusion = false;
    // (over the lamps' and headlights' light on the road, which would bleach it)
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    this.reset();
  }
  // Compiled with everything else, before the first fare
  warmupObjects() { return [new THREE.Mesh(this.geometry, this.material)]; }
  reset() {
    this.stop = null; this.path = null; this.next = null; this.time = undefined;
    this.at = 0; this.along = 0;                 // The nearest point of the path, and meters along it
    this.run = 0; this.fade = 1; this.shown = 0; // How far it has run out, and how much of it shows
    this.reach = REACH; this.phase = 0; this.pulse = 0;
    this.lost = 0; this.wrong = 0; this.since = 0; this.ignored = 0; this.built = null;
    this.mesh.visible = false;
  }
  // One frame. The way is kept up with the guide switched off too, for the map.
  update(run, vehicle, origin, time, overhead = false) {
    this.look(overhead ? OVERHEAD : STREET);
    const dt = Math.max(0, Math.min(.1, time - (this.time ?? time))); this.time = time;
    const stop = run.status === 'driving' ? run.target : null;
    if (stop !== this.stop) {
      this.stop = stop; this.ignored = 0; this.next = null;
      if (stop && !this.plan(vehicle)) this.path = null;
    }
    // (gone at once with the shift: its results stop the clock)
    if (!run.running) this.path = null;
    this.since += dt;
    if (this.path && !this.next && stop) this.follow(vehicle, dt);
    // The old way goes before the new one runs out
    if (this.path && (this.next || !stop)) { this.fade -= dt / FADE; if (this.fade <= 0) this.path = null; }
    if (!this.path && this.next) { this.take(this.next); this.run = 0; this.phase = 0; this.next = null; }
    this.shown = Math.max(0, Math.min(1, this.shown + (this.enabled ? dt : -dt) / FADE));
    const speed = Math.abs(vehicle.speed ?? 0);
    this.reach += (Math.min(REACH_MOST, REACH + speed * REACH_TIME) - this.reach) * (1 - Math.exp(-dt * 1.5));
    if (this.path) this.path.extend(Math.min(this.path.length + 40, this.along + REACH_MOST + SPARE));
    this.mesh.visible = Boolean(this.path) && this.shown > 0 && this.path.points.length > 1;
    if (!this.mesh.visible) return;
    this.run = this.run < this.along + this.reach ? this.run + (SWEEP + speed) * dt : ALWAYS;
    this.pulse = (this.pulse + (speed + PULSE_SPEED) * dt / PULSES) % 1;
    this.lay();
    this.mesh.position.z = origin;
    this.material.opacity = this.shape.opacity * this.shown * Math.max(0, this.fade);
    const from = this.along + (vehicle.spec?.length ?? 4) / 2 + 1;
    this.uniforms.guideSpan.value.set(from, this.along + this.reach, this.path.done ? this.path.length : ALWAYS, this.run === ALWAYS ? ALWAYS : from + this.run - this.along);
    this.uniforms.guidePhase.value.set(this.phase, this.pulse, this.calm?.matches ? 0 : .35, 0);
  }
  look(shape) {
    if (shape === this.shape) return;
    this.shape = shape; this.built = null; this.uniforms.guideShape.value.set(shape.spacing, shape.arms);
  }
  // The rest of the way as a line, for the map, or null with none
  line() {
    if (!this.stop) return null;
    return this.next ? this.next.line() : this.path?.line(this.at) ?? null;
  }
  take(path) { this.path = path; this.at = 0; this.along = 0; this.fade = 1; this.built = null; }
  // Works out the way from where the cab is now. False if there is none.
  plan(vehicle) {
    this.lost = this.wrong = this.since = 0;
    const plan = planRoute(vehicle, this.stop, { ignored: this.ignored });
    if (!plan) return false;
    const next = new LanePath(plan); next.extend(60);
    // Still the same way for now: carried on without a break, its chevrons where they were
    const kept = this.path && this.fade >= 1 ? this.sharedWith(next) : null;
    if (!kept) { this.next = next; return true; }
    const { run, phase } = this;
    this.take(next);
    this.phase = (phase - kept.from / this.shape.spacing) % 1; this.run = Math.min(run - kept.from, kept.length);
    return true;
  }
  // How far a new path runs along the one shown, and from where on it
  sharedWith(next) {
    const old = this.path.points, off = (k, p) => Math.hypot(old[k].u - p.u, old[k].s - p.s);
    let k = this.at, from = null, length = 0;
    for (const p of next.points) {
      while (k + 1 < old.length && off(k + 1, p) < off(k, p)) k++;
      if (off(k, p) > .8) break;
      from ??= old[k].d + (p.u - old[k].u) * old[k].tx + (p.s - old[k].s) * old[k].ty; length = p.d;
    }
    return length > 25 ? { from, length } : null;
  }
  // Where the cab is along the path, and whether it is still on it
  follow(vehicle, dt) {
    const { points } = this.path;
    if (!points.length) { if (!insideStop(this.stop, vehicle)) this.astray(vehicle, dt); return; }
    const tx = Math.sin(vehicle.heading), ty = Math.cos(vehicle.heading);
    let best = Infinity, at = this.at;
    for (let i = Math.max(0, this.at - 15), end = Math.min(points.length, this.at + 45); i < end; i++) {
      // (the way it faces tells the two sides of a U-turn apart)
      const p = points[i], score = Math.hypot(p.u - vehicle.u, p.s - vehicle.s) + 5 * (1 - p.tx * tx - p.ty * ty);
      if (score < best) { best = score; at = i; }
    }
    const p = points[at], du = vehicle.u - p.u, ds = vehicle.s - p.s;
    this.at = at; this.along = p.d + Math.max(-1, Math.min(1, du * p.tx + ds * p.ty));
    // (in the air it may land anywhere, and in the ring it has arrived)
    if (vehicle.aloft || insideStop(this.stop, vehicle)) { this.lost = this.wrong = 0; return; }
    const moving = vehicle.speed > 5, turn = points[Math.min(points.length - 1, at + 8)].corner;
    this.wrong = moving && p.tx * tx + p.ty * ty < -.4 ? this.wrong + dt : 0;
    // (run on past where the line turned off)
    const past = moving && du * tx + ds * ty > (Math.abs(turn) > 2.5 ? PAST_U_TURN : PAST_CORNER);
    if (past || Math.hypot(du, ds) > p.room || this.wrong > WRONG_WAY) this.astray(vehicle, dt); else this.lost = 0;
  }
  astray(vehicle, dt) {
    this.lost += dt;
    if ((this.lost < LOST && this.wrong < WRONG_WAY) || this.since < SETTLE) return;
    // (a U-turn driven past is asked for less readily again)
    if (this.path.plan.turnsBack) this.ignored++;
    this.plan(vehicle);
  }
  // Lays the stretch of path round the cab into the buffers, again only once
  // the cab has gone some way along it or there is more of it
  lay() {
    const { points } = this.path, { built, shape: { half, spacing, arms } } = this;
    if (built && this.at >= built.at && this.at - built.at < SPARE && (built.count === POINTS || built.length === points.length)) return;
    const start = Math.max(0, this.at - BEHIND), count = Math.min(POINTS, points.length - start), last = start + count - 1, position = this.positions.array, way = this.way.array;
    // Two corners, `left` and `right` of a point on the way
    const edge = (at, u, s, y, tx, ty, left, right, d, chevron) => {
      position.set([u - ty * left, y + LIFT, -(s + tx * left), u + ty * right, y + LIFT, -(s - tx * right)], at * 3);
      way.set([-1, d, chevron, 1, d, chevron], at * 3);
    };
    // Each chevron on a flat patch as long as they are apart, so on a straight
    // the patches meet and far off they average out as one line
    const middle = (PAINTED * spacing - arms) / 2;
    let i = start, n = 0;
    for (let k = Math.ceil((points[start].d - middle) / spacing - this.phase); n < CHEVRONS; k++, n++) {
      const d = (k + this.phase) * spacing + middle;
      if (d > points[last].d) break;
      while (i < last - 1 && points[i + 1].d < d) i++;
      const a = points[i], b = points[i + 1] ?? a, t = Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d || 1))), mix = key => a[key] + (b[key] - a[key]) * t;
      const norm = Math.hypot(mix('tx'), mix('ty')) || 1, tx = mix('tx') / norm, ty = mix('ty') / norm, u = mix('u'), s = mix('s'), y = Math.max(a.y, b.y);
      for (const side of [0, 1]) { const on = (side - .5) * spacing; edge((n * 2 + side) * 2, u + tx * on, s + ty * on, y, tx, ty, half, half, d + on, 1); }
    }
    position.fill(0, n * 12, CHEVRONS * 12);
    for (let k = 0; k < count; k++) {
      const p = points[start + k], ahead = points[start + k + 1];
      // (round a corner tighter than the band is wide, its inside edge would fold over itself)
      const bend = ahead ? Math.atan2(p.ty * ahead.tx - p.tx * ahead.ty, p.tx * ahead.tx + p.ty * ahead.ty) / Math.max(.2, ahead.d - p.d) : 0;
      edge(CHEVRONS * 4 + k * 2, p.u, p.s, p.y, p.tx, p.ty, Math.min(half, .8 / Math.max(-bend, .001)), Math.min(half, .8 / Math.max(bend, .001)), p.d, 0);
    }
    this.positions.needsUpdate = this.way.needsUpdate = true;
    this.geometry.setDrawRange(0, (CHEVRONS + Math.max(0, count - 1)) * 6);
    this.built = { at: this.at, length: points.length, count };
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); this.mesh.removeFromParent(); }
}
