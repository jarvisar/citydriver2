import * as THREE from 'three';
import { cityWalker, walkerFloat, createWalkerMaterial, walkerAppearance, setWalkerAppearance, setWalkerTurn, taxiGroupAppearance } from './world/city-life.js';
import { ROAD_LEVEL, PAVEMENT_LEVEL, roadAt, surfaceAt } from './world/city-route.js';
import { profileOf } from './world/city.js';
import { RATINGS, FARE_BANDS, MOODS } from './taxi-run.js';
import { taxiResultModel } from './result-model.js';
import { taxiHudModel } from './run-hud-model.js';
import { renderRunHud } from './run-hud-dom.js';
import { goalProgress } from './taxi-goals.js';
import { DestinationArrow, markerCone } from './destination-arrow.js';
import { lookYaw, glance } from './world/pedestrian-reactions.js';
import { timeBonusText } from './units.js';
import { FloatingLabels } from './floating-labels.js';
import { RouteGuide } from './route-guide.js';
import { $, hide, clock, OnceHints } from './hud-dom.js';

const money = value => `$${Math.round(value ?? 0).toLocaleString('en-US')}`;
const passengerFloat = {};
// A party waits in a line along the curb, APART m between them, where a
// stop's street says its curb is. Given `space` (the world's WalkSpace) they
// keep clear of what stands there: the line slides along the curb or across
// the pavement, in its curb-side band, to the first place where everyone is
// on the pavement, clear of the furniture, of a bus stop's own riders and of
// the walk the residents take (and, failing that, each stands where they
// can). Only where they are drawn: the stop, its ring and its fare are as
// they were. Returns each rider's place across (+x, the curb's side of the
// stop) and along (z) the stop's own frame.
const APART = 1.35, ALONG = [0, .8, -.8, 1.6, -1.6, 2.4, -2.4, 3.2, -3.2, 4, -4], ACROSS = [1, 1.5, .65, 2];
export function fareSpots(stop, street, count, space = null) {
  const edge = street.halfWidth - street.lane, line = (across, shift) => Array.from({ length: count }, (_, i) => ({ x: edge + across, z: shift + (i - (count - 1) / 2) * APART }));
  if (!space) return line(2, 0);
  const h = stop.heading ?? 0, cos = Math.cos(h), sin = Math.sin(h), u = p => stop.u + p.x * cos - p.z * sin, s = p => stop.s - p.x * sin - p.z * cos;
  // (the pavement under them and a step toward the road: a curb's corner cuts in)
  const free = p => surfaceAt(s(p), u(p)) === 'pavement' && surfaceAt(s(p) + .35 * sin, u(p) - .35 * cos) === 'pavement' && space.free(u(p), s(p), .32);
  for (const shift of ALONG) for (const across of ACROSS) { const spots = line(across, shift); if (spots.every(free)) return spots; }
  // (no room for the line: each as near their place in it as they can stand,
  // the curb's band first, then anywhere in reach, where a stop has no
  // pavement of its own beside it)
  const spots = [], apart = p => spots.every(other => Math.hypot(other.x - p.x, other.z - p.z) > .9);
  for (const home of line(2, 0)) {
    let best = null;
    search: for (const shift of ALONG) for (const across of ACROSS) {
      const p = { x: edge + across, z: home.z + shift };
      if (free(p) && apart(p)) { best = p; break search; }
    }
    for (let reach = 1.5; !best && reach < 10; reach += 1.5) for (let k = 0; k < 12 && !best; k++) {
      const p = { x: home.x + Math.cos(k * Math.PI / 6) * reach, z: home.z + Math.sin(k * Math.PI / 6) * reach };
      if (free(p) && apart(p)) best = p;
    }
    spots.push(best ?? home);
  }
  return spots;
}
const markerScale = 1.3;
// Riders' meshes kept for reuse, of each party size: a pickup window holds
// about sixty fares, half of them lone riders
const SPARE_RIDERS = 48;
// Fares stood on the pavement each frame (see fareSpots), besides any within
// PLACED_NEAR meters of the cab: until then they are where the street has them
const PLACED_A_FRAME = 2, PLACED_NEAR = 80;
// Hints for new drivers, each shown once in the instruction line and saved
export const HINTS = {
  rings: 'Stop in any ring. Green pays more.',
  drive: 'Follow the green arrow', guide: 'Follow the blue arrows',
  group: 'Each rider has a separate stop',
  tips: 'Drifts and jumps earn tips',
};
const HINT_SECONDS = 7, HINTS_KEY = 'citydriver-taxi-hints';
// Rating colors, as in hud.css
const RATING_COLOURS = { speedy: '#7ce787', normal: '#ffd238', slow: '#ff8a7a' };
// The ring's outline round a drop-off stretch, in the marker's frame (local -z
// is the stop's heading). Each end is a half ring, so a one-point stretch
// gives the plain ring.
export function stretchOutline(stop, radius, cap = 20) {
  const line = stop.stretch?.length ? stop.stretch : [stop], n = line.length - 1, out = [];
  const cos = Math.cos(stop.heading ?? 0), sin = Math.sin(stop.heading ?? 0);
  const put = (p, du, ds) => {
    const x = p.u + du - stop.u, z = -(p.s + ds - stop.s);
    out.push(x * cos + z * sin, -x * sin + z * cos);
  };
  // Direction along the stretch at each point
  const along = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(n, i + 1)], du = b.u - a.u, ds = b.s - a.s, length = Math.hypot(du, ds);
    return length > 1e-6 ? { u: du / length, s: ds / length } : { u: sin, s: cos };
  });
  const turn = (p, t, from) => {
    for (let k = 1; k < cap; k++) {
      const angle = k / cap * Math.PI, c = Math.cos(angle) * from, s = Math.sin(angle) * from;
      put(p, (t.s * c + t.u * s) * radius, (-t.u * c + t.s * s) * radius);
    }
  };
  for (let i = 0; i <= n; i++) put(line[i], along[i].s * radius, -along[i].u * radius);
  turn(line[n], along[n], 1);
  for (let i = n; i >= 0; i--) put(line[i], -along[i].s * radius, along[i].u * radius);
  turn(line[0], along[0], -1);
  return out;
}
function stretchShape(stop) {
  const inner = stretchOutline(stop, 6 * markerScale), outer = stretchOutline(stop, 6.5 * markerScale), middle = stretchOutline(stop, 6.3 * markerScale);
  const count = inner.length / 2, band = [], wall = [], index = [];
  for (let k = 0; k < count; k++) {
    band.push(inner[k * 2], 0, inner[k * 2 + 1], outer[k * 2], 0, outer[k * 2 + 1]);
    wall.push(middle[k * 2], -2.5, middle[k * 2 + 1], middle[k * 2], 2.5, middle[k * 2 + 1]);
    const a = k * 2, b = (k + 1) % count * 2;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geometry = positions => {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); shape.setIndex(index);
    shape.computeBoundingSphere();
    return shape;
  };
  return { band: geometry(band), wall: geometry(wall) };
}
// A fare's badge shows through whatever stands before it, and shrinks away
// over this much of the way to it (m): further off, a street's worth of them
// was a row of colored specks across the housefronts. The street map has them all.
const BADGE_RANGE = [105, 155];
// A special rider's icon, about 32 px, centered on (x, y)
function moodIcon(ctx, mood, x, y) {
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = '#fff8e7'; ctx.beginPath();
  if (mood === 'hurry') [[4, -16], [-9, 2], [-1, 2], [-4, 16], [9, -2], [1, -2]].forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
  else if (mood === 'thrill') for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 6.5 : 15, a = -Math.PI / 2 + i * Math.PI / 5;
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r + 1);
  } else {
    ctx.moveTo(0, 13); ctx.bezierCurveTo(-16, 2, -12, -14, 0, -6); ctx.bezierCurveTo(12, -14, 16, 2, 0, 13);
  }
  ctx.closePath(); ctx.fill(); ctx.restore();
}
export class TaxiView {
  constructor(scene, storage = null) {
    this.storage = storage;
    this.navigation = new DestinationArrow(globalThis.document ? $('taxi-arrow') : null);
    scene.add(this.navigation.headset);
    this.scene = scene; this.group = new THREE.Group(); this.group.name = 'taxi-markers';
    this.ring = new THREE.RingGeometry(6 * markerScale, 6.5 * markerScale, 40); this.ring.rotateX(-Math.PI / 2);
    this.beam = new THREE.CylinderGeometry(6.3 * markerScale, 6.3 * markerScale, 5, 32, 1, true);
    this.cone = markerCone(1, 2);
    this.people = createWalkerMaterial();
    this.partyBadges = new Map();
    this.revision = -1; this.markers = []; this.palette = new Map(); this.spares = new Map();
    this.transform = new THREE.Object3D();
    this.watch = new THREE.Vector3(); this.unplace = new THREE.Matrix4();
    this.labels = new FloatingLabels(scene, 'taxi-labels'); this.shownCash = 0;
    this.guide = new RouteGuide(scene);
  }
  // Labels over the cab for pay, time and tips. True if the event has any
  // (never with popups off, so its whole text is toasted instead).
  pop(event) {
    if (!this.labels.enabled) return false;
    const tip = (amount, stunt) => this.labels.pop({ amount: `+$${amount}`, caption: stunt.toUpperCase(), colour: '#ffe07a' });
    if (event.kind === 'tip') tip(event.tip, `${event.trick}${event.combo > 1 ? ` ×${event.combo}` : ''}`);
    if (event.stunt > 0) tip(event.stunt, 'Crazy stop');
    // (a run of Speedy arrivals is counted on its label)
    if (event.paid) this.labels.pop({ amount: `+$${event.paid.toLocaleString('en-US')}`, caption: `${RATINGS.find(rating => rating.id === event.rating)?.label.toUpperCase() ?? ''}${event.streakOf ? ` STREAK ${event.streakOf}` : ''}`, colour: RATING_COLOURS[event.rating] ?? '#fff8e7' });
    else if (event.kind === 'dropoff') this.labels.pop({ amount: RATINGS.find(rating => rating.id === event.rating)?.label ?? '', colour: RATING_COLOURS[event.rating] ?? '#fff8e7' });
    if (event.seconds > 0) this.labels.pop({ amount: timeBonusText(event.seconds), colour: '#8ff0b0' });
    return event.kind === 'tip' || event.stunt > 0 || Boolean(event.paid) || event.kind === 'dropoff' || event.seconds > 0;
  }
  // Every waiting fare gets a badge: a dollar sign in the ring's color, as in
  // Crazy Taxi, plus ×N for a group or an icon for a special rider (bolt for
  // a hurry, star for a thrill seeker, heart for nervous).
  badge(count, color, mood = null) {
    const key = `${count}${color}${mood ?? ''}`;
    if (!this.partyBadges.has(key) && globalThis.document) {
      const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 64;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#17262f'; ctx.beginPath(); ctx.roundRect(2, 2, 124, 60, 18); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.stroke();
      const suffix = count > 1 ? `×${count}` : '';
      ctx.font = 'bold 42px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const dollar = ctx.measureText('$').width, tail = suffix ? ctx.measureText(suffix).width : mood ? 36 : 0;
      const left = 64 - (dollar + tail) / 2;
      ctx.fillStyle = color; ctx.fillText('$', left, 34);
      if (suffix) { ctx.fillStyle = '#fff8e7'; ctx.fillText(suffix, left + dollar, 34); }
      else if (mood) moodIcon(ctx, mood, left + dollar + 20, 32);
      const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
      this.partyBadges.set(key, new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false }));
    }
    return this.partyBadges.get(key);
  }
  // Fares come in a handful of colors. Keeping their materials keeps their
  // shader programs: disposing a program's last material deletes it, and the
  // next fare would stall the drive while it compiled again.
  markerMaterials(color) {
    if (!this.palette.has(color)) this.palette.set(color, {
      solid: new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
      glow: new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .08, depthWrite: false, side: THREE.DoubleSide }),
      point: new THREE.MeshBasicMaterial({ color, vertexColors: true, toneMapped: false }),
    });
    return this.palette.get(color);
  }
  // Stand-ins for the marker programs, warmed with the city before the first
  // fare, and every badge a fare can wear: drawn at a shift's start, they
  // held up its first frame.
  warmupObjects() {
    const { solid, glow, point } = this.markerMaterials('#ffd240'), badges = [this.badge(1, '#ffd240')];
    for (const { color } of FARE_BANDS) {
      this.markerMaterials(color);
      for (let count = 1; count <= 4; count++) badges.push(this.badge(count, color));
      for (const mood of Object.keys(MOODS)) badges.push(this.badge(1, color, mood));
    }
    // (a drop-off zone's own shape has no normals, so it is another program than the plain ring's)
    const zone = stretchShape({ s: 0, u: 0, heading: 0, stretch: [{ s: 0, u: 0 }, { s: 2, u: 0 }] });
    return [new THREE.Mesh(this.ring, solid), new THREE.Mesh(this.beam, glow), new THREE.Mesh(this.cone, point), new THREE.Mesh(zone.band, solid), new THREE.Mesh(zone.wall, glow), new THREE.Mesh(this.navigation.geometry, this.navigation.material), ...badges.filter(Boolean).map(badge => new THREE.Sprite(badge)), ...this.labels.warmupObjects(), ...this.guide.warmupObjects()];
  }
  // A fare still waiting keeps its marker through a refresh. A marker depends
  // only on its stop, apart from its bob, which follows its place in the list.
  // New markers reuse the riders' meshes of markers that went (the last
  // pickup's, after a drop-off), so their GPU buffers are not freed and made again.
  rebuild(run) {
    const previousReactions = new Map(this.markers.map(marker => [marker.stop.id, marker.reactions]));
    // (standby's fares are pickups that start a shift: the same rings)
    const status = run.status === 'standby' ? 'pickup' : run.status;
    const stops = status === 'pickup' ? run.customers : status === 'driving' ? [{ ...run.target, color: '#ffd240' }] : [];
    const waiting = new Set(stops), kept = new Map();
    for (const marker of this.markers) {
      this.group.remove(marker.group);
      if (marker.status === status && waiting.has(marker.stop)) { kept.set(marker.stop, marker); continue; }
      marker.shape?.band.dispose(); marker.shape?.wall.dispose();
      if (marker.person) this.spare(marker.person);
    }
    this.markers = []; this.revision = run.revision;
    for (const stop of stops) {
      const marker = kept.get(stop) ?? this.marker(stop, status);
      marker.float.phase = this.markers.length * 2.4;
      const previous = previousReactions.get(stop.id), count = marker.person?.count ?? 0;
      marker.reactions = previous?.length === count ? previous : Array.from({ length: count }, (_, i) => previous?.[i] ?? {});
      this.markers.push(marker); this.group.add(marker.group);
    }
  }
  marker(stop, status) {
    const street = stop.profile ?? roadAt(stop.s, stop.u, 60)?.road.profile ?? profileOf('minor');
    const group = new THREE.Group(), { solid, glow, point } = this.markerMaterials(stop.color);
    // Local -z is the way the stop faces; riders wait on the curb to its right.
    group.rotation.y = -(stop.heading ?? 0);
    // A drop-off with a stretch gets its own ring shape
    const shape = status === 'driving' && stop.stretch?.length > 1 ? stretchShape(stop) : null;
    // Keep the full radius across the street and visible over the adjacent curb.
    const ring = new THREE.Mesh(shape?.band ?? this.ring, solid); ring.position.y = PAVEMENT_LEVEL + .07; group.add(ring);
    const beam = new THREE.Mesh(shape?.wall ?? this.beam, glow); beam.position.y = ROAD_LEVEL + 2.5; group.add(beam);
    const arrow = new THREE.Mesh(this.cone, point); arrow.position.y = ROAD_LEVEL + 7; group.add(arrow);
    const badgeMaterial = status === 'pickup' && this.badge(stop.passengers, stop.color, stop.mood), badge = badgeMaterial ? new THREE.Sprite(badgeMaterial) : null;
    if (badge) { badge.position.y = ROAD_LEVEL + 9; badge.renderOrder = 1; group.add(badge); }
    let person = null;
    if (status === 'pickup') {
      person = this.spares.get(stop.passengers)?.pop() ?? new THREE.InstancedMesh(cityWalker, this.people, stop.passengers);
      const seed = Math.imul(Math.round(stop.s * 10), 73856093) ^ Math.imul(Math.round(stop.u * 10), 19349663);
      for (let i = 0; i < stop.passengers; i++) {
        setWalkerAppearance(person, i, stop.passengers > 1 ? taxiGroupAppearance(seed, i) : walkerAppearance(seed));
      }
      person.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // All riders share a draw call and stay in a compact line on the curb.
      const curb = street.halfWidth - street.lane + 2;
      // (wide enough for one knocked flying, see PedestrianContacts)
      person.boundingSphere = new THREE.Sphere(new THREE.Vector3(curb, PAVEMENT_LEVEL + 1.5, 0), 40);
      group.add(person);
    }
    group.traverse(object => { object.userData.ambientOcclusion = false; });
    // (where each rider stands: as the street says until the world is known, see fareSpots)
    return { group, stop, status, arrow, badge, ring, beam, person, float: { phase: 0, speed: .2 }, reactions: null, shape, street, spots: person ? fareSpots(stop, street, person.count) : null, placed: false };
  }
  // Kept for the next party of the same size. Each rider's look is set again
  // when it is taken, and their pose every frame.
  spare(person) {
    if (!this.spares.has(person.count)) this.spares.set(person.count, []);
    const spares = this.spares.get(person.count);
    if (spares.length < SPARE_RIDERS) spares.push(person); else person.dispose();
  }
  reset() {
    this.revision = -1; this.labels.reset(); this.shownCash = 0; this.guide.reset();
    for (const marker of this.markers) marker.reactions = null;
  }
  render(run, vehicle, origin, time, contacts = null, camera = null) {
    this.labels.render(time, camera, vehicle.car, vehicle.spec?.height);
    this.guide.update(run, vehicle, origin, time, camera?.isOrthographicCamera);
    // (a cab on standby in free drive shows its fares too: see TaxiRun.standby)
    const shown = run.running || Boolean(run.waiting);
    // (hidden, its four hundred objects would still have their matrices worked out every frame. The markers are kept for the next fares.)
    if (shown !== Boolean(this.group.parent)) { if (shown) this.scene.add(this.group); else this.group.removeFromParent(); }
    if (!shown) return;
    if (this.revision !== run.revision) this.rebuild(run);
    this.group.position.z = origin;
    // (a couple of fares a frame find their place on the pavement: all at once, a drop-off's new fares held the frame up)
    let placing = PLACED_A_FRAME;
    for (const marker of this.markers) {
      const selected = run.status === 'driving' || marker.stop.id === run.boarding?.id;
      marker.group.position.set(marker.stop.u, 0, -marker.stop.s);
      if (marker.person) {
        const { person } = marker;
        if (!marker.placed && contacts?.space && (Math.hypot(marker.stop.s - vehicle.s, marker.stop.u - vehicle.u) < PLACED_NEAR || placing-- > 0)) { marker.spots = fareSpots(marker.stop, marker.street, person.count, contacts.space); marker.placed = true; }
        marker.group.updateMatrix();
        // (the taxi, where they stand, for them to watch it pull up)
        const taxi = this.watch.set(vehicle.u, 0, -vehicle.s).applyMatrix4(this.unplace.copy(marker.group.matrix).invert());
        for (let i = 0; i < person.count; i++) {
          const motion = walkerFloat(marker.float, time + i * .7, passengerFloat), reaction = marker.reactions[i];
          const curb = marker.spots[i].x, along = marker.spots[i].z;
          this.transform.position.set(curb, PAVEMENT_LEVEL + motion.lift, along);
          this.transform.rotation.set(0, lookYaw(reaction, Math.PI / 2, null, time), motion.roll);
          // (a little taller than most, to be picked out from the people walking past: a quarter taller again made them giants beside the cab)
          this.transform.scale.set(1.1, 1.1 * motion.stretch, 1.1); this.transform.updateMatrix();
          // (a fare only jumps out of the way, and is still there to be picked up)
          contacts?.person(reaction, this.transform.matrix, marker.group.matrix, .35, time, null, true);
          reaction.drawn ??= { x: 0, z: 0 };
          reaction.drawn.x = this.transform.matrix.elements[12]; reaction.drawn.z = this.transform.matrix.elements[14];
          person.setMatrixAt(i, this.transform.matrix);
          setWalkerTurn(person, i, glance(reaction, this.transform.rotation.y, curb, along, taxi, time));
        }
        person.instanceMatrix.needsUpdate = true; person.instanceColor.needsUpdate = true;
      }
      if (marker.badge) {
        const near = 1 - THREE.MathUtils.smoothstep(Math.hypot(marker.stop.s - vehicle.s, marker.stop.u - vehicle.u), ...BADGE_RANGE);
        marker.badge.visible = near > .05; marker.badge.scale.set(3.6 * near, 1.8 * near, 1);
      }
      marker.arrow.position.y = ROAD_LEVEL + 7 + Math.sin(time * 3) * .35; marker.arrow.rotation.y = time * 1.2;
      marker.arrow.scale.setScalar(selected ? 1 : .65);
      marker.beam.visible = selected;
      // Only plain rings pulse
      const pulse = selected && !marker.shape ? 1 + Math.sin(time * 4) * .035 : 1;
      marker.ring.scale.set(pulse, 1, pulse);
    }
  }
  buildHud(run, vehicle, free = false) {
    this.hudModel = taxiHudModel(run, vehicle, { free, shownCash: this.shownCash, hint: key => this.hint(key) });
    this.shownCash = this.hudModel.shownCash;
    return this.hudModel;
  }
  hud(run, vehicle, free = false) {
    const model = this.buildHud(run, vehicle, free);
    renderRunHud(model);
    return model;
  }
  hint(key) {
    this.hints ??= new OnceHints(HINTS, HINTS_KEY, this.storage, HINT_SECONDS);
    return this.hints.get(key === 'drive' && this.guide.enabled ? 'guide' : key);
  }
  results(run, found = []) {
    const model = taxiResultModel(run, found), { license } = model;
    const summary = run.summary, career = run.career, beaten = id => Boolean(summary?.beaten.includes(id));
    const duration = clock(Math.round(run.elapsed));
    $('taxi-result-title').firstChild.textContent = model.heading;
    $('taxi-result-title').setAttribute('aria-label', `${model.heading}. Shift length ${duration}`);
    $('taxi-result-shift').textContent = duration; $('taxi-result-shift').dataset.new = String(beaten('shift'));
    $('taxi-result-cash').textContent = model.cash;
    $('taxi-result-license').dataset.license = license.id;
    $('taxi-license-badge').textContent = license.badge;
    $('taxi-license-name').textContent = model.name;
    $('taxi-license-next').textContent = model.next;
    // The shift in six numbers. A tile turns gold where it beat a career record.
    const rated = RATINGS.reduce((sum, rating) => sum + (run.ratings?.[rating.id] ?? 0), 0);
    const tiles = [['fares', 'Fares', String(run.delivered), beaten('fares')], ['riders', 'Riders', String(run.deliveredPassengers), false],
      ['speedy', 'Speedy', rated ? `${run.ratings.speedy}/${rated}` : '-', false],
      ['combo', 'Combo', run.bestCombo > 1 ? `×${run.bestCombo}` : '-', beaten('combo')], ['streak', 'Streak', String(run.bestStreak), beaten('streak')],
      ['tips', 'Tips', money(run.tipsBanked), beaten('tips')]];
    $('taxi-result-stats').innerHTML = tiles.map(([id, label, value, record]) =>
      `<li data-stat="${id}" data-new="${record}"><strong>${value}</strong><span>${label}</span></li>`).join('');
    const goals = run.goals ?? [], done = goals.filter(goal => goal.done), stats = run.stats;
    $('taxi-result-goals').innerHTML = !goals.length ? '' : `<div class="taxi-result-heading"><span>Goals</span><span>${done.length} / ${goals.length}${run.goalCash ? ` · +${money(run.goalCash)}` : ''}</span></div>`
      + `<ul>${goals.map(goal => `<li data-done="${goal.done}"><span aria-hidden="true">${goal.done ? '✓' : '○'}</span><span>${goal.text}</span>${goal.done ? '' : `<span>${goalProgress(goal, stats)} / ${goal.target}</span>`}</li>`).join('')}</ul>`;
    const rank = career?.rank;
    const career$ = $('taxi-result-career'); hide(career$, !rank);
    if (rank) {
      const span = rank.next ? rank.next.earnings - rank.earnings : 1, into = rank.next ? career.earnings - rank.earnings : 1;
      career$.dataset.promoted = String(Boolean(summary?.promoted));
      $('taxi-career-rank').textContent = summary?.promoted ? `New rank · ${rank.name}` : rank.name;
      $('taxi-career-next').textContent = rank.next ? `${money(rank.next.earnings - career.earnings)} to ${rank.next.name}` : 'Top rank';
      const bar = $('taxi-career-progress'); bar.max = span; bar.value = Math.min(span, into);
      bar.setAttribute('aria-label', `${rank.name} rank, ${money(career.earnings)} career earnings`);
      $('taxi-career-livery').textContent = summary?.liveries.length ? `${summary.liveries.length === 1 ? 'Livery' : 'Liveries'} unlocked · ${summary.liveries.map(livery => livery.name).join(', ')}` : '';
    }
    $('taxi-result-best').textContent = [model.best, model.found].filter(Boolean).join(' · ');
    $('taxi-results').hidden = false;
  }
  dispose() {
    this.navigation.dispose();
    for (const materials of this.palette.values()) for (const material of Object.values(materials)) material.dispose();
    for (const material of this.partyBadges.values()) { material.map.dispose(); material.dispose(); }
    for (const marker of this.markers) { marker.person?.dispose(); marker.shape?.band.dispose(); marker.shape?.wall.dispose(); }
    for (const spares of this.spares.values()) for (const person of spares) person.dispose();
    for (const resource of [this.ring, this.beam, this.cone, this.people]) resource.dispose();
    this.labels.dispose(); this.guide.dispose();
    this.group.removeFromParent();
  }
}
