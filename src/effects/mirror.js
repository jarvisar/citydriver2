import * as THREE from 'three';

// The city upside down in a level plane, a wet street's or the water's, as
// the lens about to draw will see it there. It is made of the last picture:
// each of its points, put where its depth says it stood, is turned over in
// the plane and drawn as a dot, the nearest winning. So it costs one draw
// whatever is in view, thin posts and wires come out whole, and what stands
// still is mirrored without a lag. What the last picture did not hold (the
// sky, and whatever is off the screen) is left out: see surface/mirrored.js.
const vertexShader = /* glsl */`
uniform sampler2D picture;     // the last picture, made small
uniform highp sampler2D depth; // and its depth, at its own size
uniform ivec3 grid;            // the small one's width and height, and how many of the picture's pixels go to one of its
uniform mat4 lensAt;           // where its lens was
uniform vec4 lens;             // half its view's width and height a meter off, and its near and far planes
uniform float level;
uniform vec4 own;              // round the player as they were then (m), and how far they have moved since
uniform vec3 moved;
varying vec4 vColor;
void main() {
	ivec2 cell = ivec2( gl_VertexID % grid.x, gl_VertexID / grid.x ), pixel = cell * grid.z + grid.z / 2;
	gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); gl_PointSize = 2.0; vColor = vec4( 0.0 );
	float d = texelFetch( depth, pixel, 0 ).r;
	if ( d >= 1.0 ) return;
	float away = lens.z * lens.w / ( lens.w - d * ( lens.w - lens.z ) );
	vec2 at = ( vec2( pixel ) + 0.5 ) / vec2( textureSize( depth, 0 ) ) * 2.0 - 1.0;
	vec3 place = ( lensAt * vec4( at * lens.xy * away, - away, 1.0 ) ).xyz;
	if ( distance( place, own.xyz ) < own.w ) place += moved;
	// (the plane itself is not in it, nor its waves, nor far off what a 24 bit depth cannot tell from it. An antialiased
	// canvas gives the depth of one sample, up to half a pixel off: the sea was dark with itself toward the horizon)
	float up = place.y - level;
	if ( up < 0.12 + 1.8e-7 * away * away / lens.z + away * lens.y / float( textureSize( depth, 0 ).y ) ) return;
	gl_Position = projectionMatrix * viewMatrix * vec4( place.x, level - up, place.z, 1.0 );
	// (it gives way toward the picture's sides and top, where what goes on past them would be cut off)
	vec2 edge = 1.0 - smoothstep( vec2( 0.86, 0.7 ), vec2( 1.0 ), vec2( abs( at.x ), at.y ) );
	vColor = vec4( texelFetch( picture, cell, 0 ).rgb, 1.0 ) * ( edge.x * edge.y );
}`;
const fragmentShader = /* glsl */`
varying vec4 vColor;
void main() { gl_FragColor = vColor; }`;

export class Mirror {
  // `shared`: the last picture's uniforms (see Effects), `level`: the plane's height
  constructor(shared, level) {
    this.target = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
    this.material = new THREE.ShaderMaterial({ name: 'Mirrored', vertexShader, fragmentShader, uniforms: { ...shared, level: { value: level } }, blending: THREE.NoBlending, toneMapped: false, fog: false });
    // (the dots are counted off, with nothing to read for each)
    this.points = new THREE.Points(new THREE.BufferGeometry(), this.material); this.points.frustumCulled = false;
  }
  draw(renderer, camera, width, height) {
    if (this.target.width !== width || this.target.height !== height) this.target.setSize(width, height);
    this.points.geometry.setDrawRange(0, width * height);
    renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(this.points, camera);
    return this.target.texture;
  }
  release() { this.target.setSize(1, 1); }
  dispose() { this.target.dispose(); this.material.dispose(); this.points.geometry.dispose(); }
}
