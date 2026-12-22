import * as THREE from 'three';

// Shop windows and office lobbies light up after dark. Their panes are drawn
// with every other window's glass, and a pane whose instance color has its
// red raised by one (see nightLit) is lit: the shader takes the one off for
// its daylight color and adds a glow as the lit rooms come on (see
// setWindowGlow). Green raised too makes it a cool white shop light, blue a
// dimmer one. That needs no material or draw of its own, which works because
// the glass batches are never merged, so their colors stay floats (see
// mergeable in citydriver-world.js). So no glass may be pure white in any
// channel: 1 and over is the mark.
//
// A building's lit rooms are in the same draw: green raised alone marks a pane
// as one (see roomLit), its color its own light, unshaded and untoned, times
// `rooms` (the lit material's color, which setWindowGlow turns up at dusk).
const WARM = new THREE.Color('#ffc274'), COOL = new THREE.Color('#d8e5f4');
const vec = c => `vec3( ${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)} )`;

export function createGlassMaterial(rooms = new THREE.Color()) {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .2, metalness: .25, flatShading: true });
  const glow = material.userData.shopGlow = { value: 0 };
  material.onBeforeCompile = shader => {
    shader.uniforms.shopGlow = glow; shader.uniforms.roomGlow = { value: rooms };
    // (how far up its pane a point is: the ceiling lights make a shop brighter at the top)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying float vShopHeight;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n\tvShopHeight = position.y + .5;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float shopGlow;\nuniform vec3 roomGlow;\nvarying float vShopHeight;`)
      .replace('#include <color_fragment>', `vec3 shopLight = vec3( 0.0 );
float room = 0.0;
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	vec3 shopMark = step( vec3( 1.0 ), vColor.rgb );
	diffuseColor *= vec4( vColor.rgb - shopMark, vColor.a );
	room = shopMark.y * ( 1.0 - shopMark.x );
	shopLight = shopMark.x * ( 1.0 - .45 * shopMark.z ) * mix( ${vec(WARM)}, ${vec(COOL)}, shopMark.y );
#endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
	totalEmissiveRadiance += shopGlow * shopLight * ( .2 + .9 * vShopHeight * vShopHeight );`)
      .replace('#include <tonemapping_fragment>', `vec3 roomLight = roomGlow * diffuseColor.rgb;
#include <tonemapping_fragment>
	gl_FragColor.rgb = mix( gl_FragColor.rgb, roomLight, room );`);
  };
  material.customProgramCacheKey = () => 'city-glass';
  return material;
}

// A pane's color by day, as a hex string, whether or not it is marked
export function daylight(colour) {
  if (typeof colour === 'string') return colour;
  const c = new THREE.Color(colour);
  if (c.r >= 1) { c.r -= 1; if (c.g >= 1) c.g -= 1; if (c.b >= 1) c.b -= 1; }
  return `#${c.getHexString()}`;
}

// A lit room's color, marked to be drawn with the glass (see above), and back
const rooms = new Map();
export function roomLit(colour) {
  let lit = rooms.get(colour);
  // (red and blue under one: at one, a mast's red lamp was taken for a shop's)
  if (!lit) { lit = new THREE.Color(colour); lit.setRGB(Math.min(lit.r, .999), lit.g + 1, Math.min(lit.b, .999), THREE.LinearSRGBColorSpace); if (typeof colour === 'string') rooms.set(colour, lit); }
  return lit;
}
export const roomColour = colour => { if (colour.g >= 1 && colour.r < 1) colour.g -= 1; return colour; };

// A pane's color, marked to glow at night: `light` 0 warm, 1 cool white, 2 dim warm
const marked = new Map();
export function nightLit(colour, light = 0) {
  const key = `${colour} ${light}`;
  let lit = marked.get(key);
  if (!lit) {
    lit = new THREE.Color(colour);
    lit.r += 1; if (light === 1) lit.g += 1; if (light === 2) lit.b += 1;
    marked.set(key, lit);
  }
  return lit;
}
