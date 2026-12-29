// The sky in glass, water and wet streets: the haze's own color the way it is
// mirrored (see hazeSky), mixed in as the display shows it, so a window or a
// puddle always shows the very sky behind the player. It costs no pass.
//
// Wet ground mirrors no more sky than stands open over it: the ray is
// followed to the housefronts along the street, and to where it would pass
// over whatever stands across its end, and shows a wall if they are that
// high, with some of its rooms lit after dark.
export const SKY_MIRROR = /* glsl */`
// (0 behind a wall \`top\` m high, 1 over it)
float overWall( float height, float top ) { return 1.0 - smoothstep( 0.0, 0.5 * top + 0.5, top - height ); }
float roomHash( vec2 cell ) {
	vec3 seed = fract( cell.xyx * 0.1031 ); seed += dot( seed, seed.yzx + 33.33 );
	return fract( ( seed.x + seed.y ) * seed.z );
}
vec3 streetMirror( vec3 place, vec3 ray, vec3 sky ) {
	float level = max( length( ray.xz ), 1e-4 ), climb = ray.y / level, open = 1.0;
	vec2 way = ray.xz / level;
	vec3 wall = mix( hazeZenith, hazeAway, 0.5 ) * 0.36;
	if ( surfaceStreet.z >= 0.0 ) {
		float left = - dot( way, surfaceAside );
		float reach = min( ( streetKinds[ int( surfaceStreet.z + 0.5 ) ].w - sign( left ) * surfaceStreet.x ) / max( abs( left ), 1e-3 ), 400.0 );
		vec2 front = place.xz + way * reach;
		open = overWall( climb * reach, wallAt( front + way * 7.0 ) );
		if ( groundAmount.w > 0.0 && open < 1.0 ) {
			// (a rough film shows the light of each column run together, still water more of the windows)
			vec2 room = vec2( dot( front, vec2( surfaceAside.y, - surfaceAside.x ) ) / 3.4, climb * reach / 3.6 ), cell = floor( room ), at = abs( room - cell - 0.5 );
			float many = roomHash( vec2( cell.x, 7.0 ) ), lit = 0.5 * many * many * ( 1.0 - smoothstep( 0.05, 0.5, at.x ) );
			if ( surfacePool > 0.2 ) lit = mix( lit, 0.6 * step( 0.66, roomHash( cell ) ) * ( 1.0 - smoothstep( 0.1, 0.5, at.x ) ) * ( 1.0 - smoothstep( 0.05, 0.5, at.y ) ), smoothstep( 0.2, 1.0, surfacePool ) );
			// (inside a junction the street's direction swings round, and the columns would bend with it)
			wall += vec3( 0.72, 0.54, 0.3 ) * groundAmount.w * groundAmount.w * mix( 0.05, 1.0, smoothstep( 2.0, 12.0, surfaceStreet.y ) ) * mix( lit, 0.11, smoothstep( 70.0, 200.0, reach ) );
		}
	}
	if ( open > 0.0 ) {
		float far = clamp( 17.0 / max( climb, 0.02 ), 30.0, 420.0 );
		open *= overWall( climb * far, wallAt( place.xz + way * far ) );
	}
	return mix( wall, sky, open );
}
vec3 skyMirror( vec3 color, vec3 place ) {
	if ( surfaceMirror.y * surfacePanes + surfaceWet > 0.0 ) {
		vec3 toward = isOrthographic ? vec3( - viewMatrix[ 0 ].z, - viewMatrix[ 1 ].z, - viewMatrix[ 2 ].z ) : normalize( place - cameraPosition );
		vec3 ray = reflect( toward, surfaceNormal );
		// (off the back of a wave, or a wall, it goes down: what is mirrored there is as good as the horizon)
		ray.y = surfaceWater > 0.0 ? abs( ray.y ) : max( ray.y, 0.0 );
		vec3 sky = hazeSky( ray, hazeHorizon, hazeAway, hazeZenith, hazeGlow, hazeSun );
		float facing = 1.0 - max( dot( - toward, surfaceNormal ), 0.0 ), glancing = facing * facing;
		// (rough water mirrors more of it than still water does, seen from above)
		float amount = surfaceMirror.x + surfaceMirror.y * glancing * facing * mix( glancing, sqrt( facing ), surfaceWater );
		if ( surfaceMirror.x > 0.1 ) {
			// Glass: whatever is across the street stands in the lower panes, and
			// those that look at a low sun flash with it
			sky *= 0.45 + 0.55 * smoothstep( 0.0, 1.0, ( place.y - streetFrame.z ) * 0.055 + ray.y * 1.4 );
			float round = max( dot( ray, hazeSun ), 0.0 );
			round *= round; round *= round;
			amount = ( amount + 0.5 * round * round ) * surfacePanes;
		}
		if ( surfaceWater > 0.0 && mirroredAt.w > 0.0 ) sky = mirroredInWater( sky, toward, surfaceNormal, distance( place, cameraPosition ) );
		if ( surfaceWet > 0.0 ) {
			// A film of water takes some of it, a puddle all it can
			amount = max( amount, max( surfaceWet * surfaceGloss * ( 0.07 + 0.78 * glancing * sqrt( glancing ) ), surfacePool * ( 0.16 + 0.84 * glancing ) ) );
			// (too little to see on a roof, from above or under snow: its walls are not looked up)
			if ( amount > 0.06 ) {
				sky = streetMirror( place, ray, sky );
				if ( mirroredAt.z > 0.0 && abs( place.y - streetFrame.z ) < 0.4 ) sky = mirroredInStreet( sky, 1.0 - 0.3 * surfacePool );
			}
		}
		color = mix( color, sky, ( amount + 0.22 * surfaceRing ) * ( 1.0 - surfaceSnowed ) );
	}
	return color;
}`;
