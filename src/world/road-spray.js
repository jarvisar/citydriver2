import * as THREE from 'three';
import { AIR_DRAW, AIR_LIGHT } from '../surface/air-light.js';
import { sendRows } from '../surface/light-map.js';

// What a car's wheels throw up off a wet street, or out of lying snow: a low
// plume behind the back wheels that thickens with speed, the player's and the
// traffic's near them. The CPU writes down where and when each puff left a
// wheel and nothing more. How it is dragged along after the car, spreads,
// falls and thins out is worked out from its age in the shader.
//
// Each puff is a soft card of fine spray and a few beads.
const ROW = 12, BEADS = 4, LIFE = .6;
const PUFFS = { high: 240, balanced: 160, smooth: 90, basic: 48 };
// A puff from behind the back wheels for every so many meters a car goes, the
// player's and the others', and how far off the others' is seen (m)
const EVERY = { high: .46, balanced: .6, smooth: .9, basic: 1.5 }, OTHERS_EVERY = 1.1, REACH = 60;
// The spray starts at a speed and is thickest at another (m/s)
const SPEEDS = [6, 27];
const clamp = value => Math.max(0, Math.min(1, value)), smooth = (from, to, value) => { const t = clamp((value - from) / (to - from)); return t * t * (3 - 2 * t); };

const vertex = /* glsl */`
attribute vec4 left;   // where it left the wheel (from the world's own zero), and when
attribute vec4 thrown; // the way it was thrown (m/s), and how thick it is
attribute vec4 sort;   // chance, how big (m), 1 for snow
attribute float bead;
uniform vec3 screen;
uniform vec2 clock; // the time now, and the world's zero (z)
${AIR_LIGHT}
varying vec2 vAt;
varying vec4 vColor;
void main() {
	gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
	float age = clock.x - left.w, life = ${LIFE.toFixed(2)} * ( 0.8 + 0.4 * sort.x ), t = age / life;
	if ( t < 0.0 || t >= 1.0 || thrown.w <= 0.0 ) return;
	vec3 place = left.xyz + vec3( 0.0, 0.0, clock.y );
	// (the air soon takes its speed)
	float gone = ( 1.0 - exp( - 3.2 * age ) ) / 3.2, seen = thrown.w;
	vec2 size;
	if ( bead < 0.5 ) {
		place += thrown.xyz * gone;
		size = vec2( 1.3 + 0.3 * fract( sort.x * 5.7 ), 0.42 + 0.2 * fract( sort.x * 9.1 ) ) * sort.y * ( 0.65 + 0.75 * sqrt( t ) );
		place.y += size.y * 0.7;
		seen *= smoothstep( 0.0, 0.12, t ) * ( 1.0 - t ) * ( 1.0 - t ) * ( sort.z > 0.5 ? 0.28 : 0.19 );
	} else {
		float a = fract( sort.x * 17.3 + bead * 0.618 ), b = fract( sort.x * 41.7 + bead * 0.383 );
		vec2 back = - normalize( thrown.xz + vec2( 1e-4 ) );
		place += thrown.xyz * gone + vec3( back.x * ( 1.0 + 2.6 * a ) + back.y * ( b - 0.5 ) * 2.6, ( 1.2 + 2.6 * b ) - 4.9 * age, back.y * ( 1.0 + 2.6 * a ) - back.x * ( b - 0.5 ) * 2.6 ) * age;
		if ( place.y < 24.0 ) return;
		size = vec2( ( sort.z > 0.5 ? 0.024 : 0.013 ) * ( 0.7 + 0.6 * a ) );
		seen *= ( 1.0 - t ) * 0.9;
	}
	vec4 mv = viewMatrix * vec4( place, 1.0 );
	float away = isOrthographic ? 1.0 : - mv.z, least = 0.6 / ( projectionMatrix[1][1] * screen.y / max( away, 0.1 ) );
	if ( ! isOrthographic ) seen *= smoothstep( bead < 0.5 ? 3.6 : 2.0, bead < 0.5 ? 8.0 : 4.0, away );
	if ( seen <= 0.018 ) return;
	seen *= min( size.x / least, 1.0 );
	mv.xy += position.xy * max( size, vec2( least ) );
	gl_Position = projectionMatrix * mv;
	seen *= 1.0 - hazeOver( place );
	vec3 sky = sort.z > 0.5 ? airWhite * 1.12 : skyOn( isOrthographic ? vec3( 0.0, 0.5, 0.0 ) : place - cameraPosition ) * 0.94;
	vColor = airLit( min( sky, 1.0 ), lampsOn( place ) * 0.3, 1.0, 1.0 ) * seen;
	vAt = position.xy;
}`;
const fragment = /* glsl */`
varying vec2 vAt;
varying vec4 vColor;
void main() {
	float body = max( 1.0 - dot( vAt, vAt ), 0.0 );
	// (broad and flat, so that puffs lie into each other and none is seen by itself)
	gl_FragColor = vColor * ( body * body * ( 3.0 - 2.0 * body ) );
}`;

export class RoadSpray {
  // `into`: the Precipitation it is drawn with
  constructor(into) {
    const geometry = new THREE.InstancedBufferGeometry(), position = [], bead = [], index = [];
    for (let k = 0; k <= BEADS; k++) { index.push(...[0, 1, 2, 0, 2, 3].map(i => i + k * 4)); position.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0); bead.push(k, k, k, k); }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute('bead', new THREE.Float32BufferAttribute(bead, 1)); geometry.setIndex(index);
    this.rows = new THREE.InstancedInterleavedBuffer(new Float32Array(PUFFS.high * ROW), ROW).setUsage(THREE.DynamicDrawUsage);
    ['left', 'thrown', 'sort'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.rows, 4, i * 4)));
    this.clock = new THREE.Vector2();
    this.mesh = into.draw('road-spray', geometry, new THREE.ShaderMaterial({ name: 'RoadSpray', uniforms: { ...into.shared, clock: { value: this.clock } }, vertexShader: vertex, fragmentShader: fragment, ...AIR_DRAW }), 4);
    this.into = into; this.time = 0; this.next = 0; this.until = -1; this.chance = 0; this.turn = 1; this.trails = new Map();
    this.setDetail('high');
  }
  setDetail(id) { this.most = PUFFS[id] ?? PUFFS.high; this.every = EVERY[id] ?? EVERY.high; this.next = 0; this.rows.array.fill(0); this.rows.needsUpdate = true; this.others = id === 'basic' ? 3 : 10; }
  update(state, dt, vehicle, origin) {
    this.time += dt; this.clock.set(this.time, origin);
    const snow = smooth(.3, .75, state.snowCover ?? 0), wet = Math.max(smooth(.3, .8, state.wetness ?? 0) * (1 - snow), snow);
    if (wet > .02 && dt > 0 && vehicle?.car) {
      const first = this.next;
      this.wrote = 0;
      if (!vehicle.pilot && !vehicle.walker && !vehicle.aloft && !vehicle.airborne) this.trail(vehicle, vehicle.car, vehicle.spec, vehicle.speed, wet, snow, dt, origin, this.every, 1);
      const { traffic } = vehicle, { x, z } = vehicle.car.position;
      let near = 0;
      if (traffic?.enabled) for (const other of traffic.vehicles) {
        if (near >= this.others) break;
        const at = other.car.position;
        if (!other.car.visible || Math.abs(other.speed) < SPEEDS[0] || Math.abs(at.x - x) > REACH || Math.abs(at.z - z) > REACH) continue;
        near++; this.trail(other, other.car, other.spec, other.speed, wet, snow, dt, origin, Math.max(OTHERS_EVERY, this.every), .9);
      }
      if (this.wrote) {
        if (this.next > first) sendRows(this.rows, first, this.next); else { this.rows.clearUpdateRanges(); this.rows.needsUpdate = true; }
        this.until = this.time + LIFE * 1.2;
      }
    }
    this.into.show(this.mesh, this.time < this.until ? this.most : 0);
  }
  // The puffs a car has left since the last frame, evenly along the way it has come
  trail(key, car, spec, speed, wet, snow, dt, origin, every, share) {
    let trail = this.trails.get(key);
    if (!trail) { if (this.trails.size > 60) this.trails.clear(); this.trails.set(key, trail = { x: NaN, z: 0, gone: 0, time: -1 }); }
    const { position: p, quaternion: q } = car, z = p.z - origin, dx = p.x - trail.x, dz = z - trail.z, went = Math.hypot(dx, dz), fresh = this.time - trail.time < .3 && went < 8;
    trail.x = p.x; trail.z = z; trail.time = this.time;
    const thick = smooth(SPEEDS[0], SPEEDS[1], Math.abs(speed)) * wet * share;
    if (!fresh || thick < .03) { trail.gone = 0; return; }
    const fx = -2 * (q.x * q.z + q.w * q.y), fz = 2 * (q.x * q.x + q.y * q.y) - 1, back = spec.length * .36, wide = spec.width * .5, vx = dx / dt, vz = dz / dt;
    for (trail.gone += went; trail.gone >= every; trail.gone -= every) {
      const ago = (trail.gone - every) / Math.max(went, 1e-3);
      if (ago > 1) continue;
      // (from one wheel and the other by turns, and now and then from between them)
      this.chance = (this.chance + .618034) % 1; this.turn = -this.turn;
      const c = this.chance, d = (c * 7.31) % 1, side = this.turn * c, o = this.next * ROW, a = this.rows.array;
      a[o] = p.x - dx * ago - fx * back - fz * wide * side; a[o + 1] = p.y + .04; a[o + 2] = z - dz * ago - fz * back + fx * wide * side; a[o + 3] = this.time - ago * dt;
      // (drawn along behind the car, up, and out to the side)
      a[o + 4] = vx * (.4 + .24 * d) - fz * side * (.4 + .7 * d); a[o + 5] = .25 + .6 * d + Math.abs(speed) * .012; a[o + 6] = vz * (.4 + .24 * d) + fx * side * (.4 + .7 * d); a[o + 7] = thick;
      a[o + 8] = c; a[o + 9] = (.44 + .2 * d) * (snow > .5 ? 1.1 : 1) * (.7 + .3 * thick) * spec.width / 1.7; a[o + 10] = snow > .5 ? 1 : 0; a[o + 11] = 0;
      this.next = (this.next + 1) % this.most; this.wrote++;
    }
  }
}
