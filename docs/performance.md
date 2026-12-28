# Performance

The city is drawn in three tiers of 160 m blocks. Detailed blocks surround the car: 25 on High and Balanced (5x5), and 9 on Smooth and Basic (3x3). A ring of simpler skyline blocks surrounds those, and past the ring the far city is drawn as merged 480 m tiles out to the view distance. See [View Distance](#view-distance).

## Graphics Presets

| Preset | Maximum pixel ratio | Maximum framebuffer pixels |
| --- | ---: | ---: |
| High | 2 | 3,840,000 (8,294,400 with a dedicated graphics card) |
| Balanced | 1.5 | 2,073,600 |
| Smooth | 1.25 | 1,280,000 |
| Basic | 1 | 640,000 |

With a dedicated graphics card, High draws every pixel of a 4K display. Setting the density slider manually overrides these limits and is saved locally. VR uses its own framebuffer.

### Auto

Auto picks a starting point for the device and gives some of it up only if frames come too slowly.

| Device | Starts with |
| --- | --- |
| Dedicated graphics card | High at full resolution, with soft shading and all effects |
| Other computers | High, or Balanced and lower for built-in graphics, few cores, little memory, or a 4K display |
| Phones and tablets | Balanced, or lower on small Android devices |

Dedicated cards are NVIDIA RTX and GTX 960 or newer, AMD Radeon RX, Pro and VII, Intel Arc A and B, and Apple's Pro, Max and Ultra chips. A 4K display does not lower the start for RTX cards, Radeon RX 6600 and newer, and Apple's Max and Ultra chips. Safari on an iPhone or iPad does not say how fast the device is, so those start at Balanced.

When frames are slow for about 3 seconds, Auto gives up one thing at a time and keeps it only if it helped:

1. Resolution, to three quarters on each side (four fifths on a phone).
2. Soft shading and part of the effects, where the device had them by default.
3. The quality level, one step at a time.

Auto never raises quality while driving. A display that shows 60 frames a second hides how much room is left, so a phone that climbed on that evidence stuttered and dropped back on every visit. Something given up is tried again when a menu opens, 2 minutes later at the earliest, and the wait doubles each time it fails. The next visit starts from the top again unless the same device has failed twice.

A chosen preset does not change. Only soft shading and effects that were never chosen can still be given up.

Soft shading is ambient occlusion. Turning it on or off in the Graphics settings is saved and always wins over the default. Add `?ao=0` to the URL to start without it. It loads behind the loading screen when it's on, and frees its GPU resources when turned off. The offline cache includes it.

Soft shading reads the depth of the picture already drawn, copied out of the canvas. It used to draw the detailed blocks a second time for it, which took about 125 draw calls and 690,000 triangles downtown and about a fifth of the CPU time of drawing a frame. It still does so in a browser that refuses the copy.

The ground's weather has a full and a plain version. The plain one leaves out puddles, patchy snow, cloud shadows, and reflections of buildings. It costs about a third less on a weak graphics chip. Dedicated graphics cards use the full version, and so does any device that starts on High. Headset browsers never do. It is chosen once as the page loads, because a different shader would have to be compiled again for every material.

## View Distance

The whole island can be seen from the street and from the air. Haze thickens with distance and takes the color of the sky behind it, so the city fades into the sky instead of ending at a wall of fog. The sea runs to the horizon.

The view distance is how far the city is drawn. The haze closes just before it, so a shorter distance looks like a hazier day.

| Preset | Detailed blocks | Skyline ring | View distance |
| --- | --- | --- | ---: |
| High | 5x5 | 2 blocks | Whole city (6 km) |
| Balanced | 5x5 | 1 block | 4 km |
| Smooth | 3x3 | 1 block | 2 km |
| Basic | 3x3 | 1 block | 1 km |

In the air the skyline ring is at least 2 blocks deep on every preset but Basic, because the change from skyline blocks to the far city fills much more of the view from up there. That is about 30 more draw calls on a phone, and none on the ground.

Phones, tablets and standalone headsets have 3x3 detailed blocks below High. Without a choice, phones and tablets draw no further than 3 km and standalone headsets no further than 1.5 km.

View distance in the Display settings has Auto, 500 m, 1 km, 2 km, 4 km and Whole city. A choice is saved and wins over these defaults on every device.

The weather sets how far the haze lets the player see. The distance is where the haze reaches 95%.

| Weather | Visibility |
| --- | ---: |
| Clear | 9.5 km |
| Cloudy | 8.5 km |
| Overcast | 6.5 km |
| Sun showers | 5.2 km |
| Fog | 2.4 km |
| Rain | 2.2 km |
| Snow | 1.5 km |
| Thunderstorm | 1.4 km |

The hour of the day does not change these.

The haze is thinner higher up, so towers stand out of it and the view from the air is clearer.

### Tiers

- A detailed block is 15 to 26 draw calls and 80,000 to 125,000 triangles: buildings with all their trim, street furniture, parked cars and residents.
- A skyline block is about 5 draw calls and 16,000 triangles: walls, roofs, broad trim, windows and trees. A block with moored boats draws them in one more.
- A far tile is one draw call for nine blocks: walls and roofs without thin trim, the ground and roads as one layer, trees as 8-triangle shapes, and the moored boats' hulls and decks. Its shader draws the windows as a filtered grid matched to each wall's real windows, so far buildings keep their look without window geometry and never shimmer. Roads and quay walls laid every couple of meters are joined into longer pieces wherever they run straight to within 15 cm. The whole island is 580,000 to 655,000 triangles in 48 to 64 tiles, and 22 to 25 MB. A tile is drawn from one side, so the backs of its buildings are never shaded, and only its blocks in view are drawn.

Far tiles are made from the skyline blocks, so they always match them. The loading screen builds only the skyline blocks near the car. The rest, and the far tiles made from them, build in the background within the frame budget, nearest first, in steps under 2 ms, and one tile a frame is shown. Until a tile is built, only its streets are drawn. While driving this gets up to 3 ms of a frame. Behind the title and any menu it gets up to 9 ms, if the frame has it to spare, and it goes on while the game is paused: the rest of the city is there after about a second in a menu. Without one, the far city is complete 6 to 8 seconds after loading on a desktop, and 30 to 40 seconds after on a phone four times slower.

Skyline blocks are kept only near their ring once the far city covers them. One the ring is coming to is built again within the frame budget. This keeps 60 MB of their 119 MB on High and 28 MB on Basic.

The fog used to hide everything past 205 m (310 m on High), so most detailed blocks were built and never seen. High had 7x7 of them. With the long view they would all draw, about twice the draw calls, so High has 5x5, which still shows street detail further than the fog did.

### Cost

The main pass of a frame, as the mean of seven street and air views on seed 4817 on a clear day, with no traffic:

| Preset | View distance | Draw calls | Triangles |
| --- | ---: | ---: | ---: |
| High | 6 km | 185 | 889,000 |
| Balanced | 4 km | 161 | 810,000 |
| Smooth | 2 km | 102 | 509,000 |
| Basic | 1 km | 94 | 427,000 |
| Balanced on a phone | 3 km | 81 | 354,000 |

Soft shading adds 7 draw calls and no triangles. [Cached shadows](#cached-shadows) come on top.

A shorter view distance leaves out far tiles and, at 500 m, part of the skyline ring:

| Preset | 500 m | 1 km | 2 km | 4 km | Whole city |
| --- | ---: | ---: | ---: | ---: | ---: |
| High | 140 | 173 | 181 | 185 | 185 |
| Balanced | 138 | 149 | 157 | 161 | 161 |
| Smooth, Basic | 89 | 94 | 102 | 106 | 106 |

No real phone or headset GPU has been measured.

### Depth

Far off, the depth buffer can't separate surfaces a few centimeters apart, and the one drawn later wins. So layers draw in order: land, then roads and paths, then lot paving, and a building's trim and windows after its walls. A far tile draws its ground the same way, bottom to top.

The cameras also keep their near plane at 0.5 m when nothing is close, which makes depth five times finer than the old 0.1 m. High up it goes out to 3 m, since layers seen from above are only their own thickness apart. It drops to 0.1 m beside walls, under bridges and on foot in first person. A headset stays at 0.2 m or less.

### Sky

The sky is drawn after the city, so only the pixels still showing sky are shaded: a gradient dome, clouds in three layers, an overcast deck in bad weather, high streaks, and the stars at night. It takes up to seven draw calls and under 30,000 triangles. The clouds' movement is worked out in the vertex shaders from the weather's clock.

The dome draws the sun and the moon in the pixels within a few degrees of them, so they slide off the edge of the view. Drawn as point sprites they vanished whole when their middle left it. Stars are sized by the height of the view, up to twice their size at 720 pixels.

The overcast deck is a grid of faces that follows the camera a cell at a time. It only moves to places where every face keeps its diagonal, and its corners are jittered by less than a quarter of a cell, so no face flips or turns over as it moves.

Where the sky shows, nothing has been drawn and the depth buffer is still clear, so the clouds use all of it there. A mask marks those pixels in the stencil buffer, the clouds draw only on them at depths of their own, and a last pass clears the depth again for the rain and lamp halos drawn afterward. Clouds that cross each other then meet along a clean line. Without a stencil buffer the clouds share the far end of the city's depth range, where a depth step is several meters of cloud and crossing clouds flicker.

## Shadows

The sun's shadow map covers less ground on the lower presets, so it stays sharp and draws fewer objects.

| Preset | Shadow map | Shadow distance | Small objects cast shadows |
| --- | ---: | ---: | --- |
| High | 2048 (4096 with a dedicated graphics card) | 100 m (140 m) | Yes |
| Balanced | 1536 | 80 m | Yes |
| Smooth | 1024 | 60 m | No |
| Basic | 512 | 45 m | No |

Small objects are people, short street furniture like bins and signs, and the trim on buildings like window frames and sills. Buildings, trees, cars, street lamps and signal poles always cast shadows. Shadows fade out at the edge of the covered area. In the air they reach further by the camera's height, in steps of 25 m, so the streets below keep theirs.

Phones and tablets leave small objects out below High. Their shadows are a texel or two wide and don't show on a phone screen, and at Balanced they were about three quarters of the shadow pass's triangles.

In VR the shadows cover the area around the headset in every direction. Standalone headsets like the Meta Quest use a 1024 map, 50 m and no small objects. Headsets on a dedicated graphics card use a 2048 map and 90 m.

### Cached Shadows

The city doesn't move, so its shadows are drawn once and kept. Each frame the kept depth is copied back into the shadow map and only what moves is drawn over it: the player's car, traffic, residents, the boats going by and loose pieces.

| Preset | Shadow pass draws a frame, before | After |
| --- | ---: | ---: |
| High | 180 to 260 | 26 to 42 |
| Balanced | 117 to 142 | 25 to 30 |
| Smooth | 70 to 87 | 13 to 17 |
| Basic | 61 to 73 | 12 to 13 |

The kept shadows are drawn again when the view's shadows leave the area the map covers, when a block streams in or out of that area, and when something in it is knocked over. The sun moves with the city's clock, so they are also drawn again each time the shadows have moved a fraction of a texel. Standing still on High that is 7 times a second at noon and 20 with the sun low, in steps too small to see. Driving, the steps are larger and it is 2 to 6 times a second. While the clock is being set, every shadow is drawn each frame. In the few minutes between sunset and moonlight there are no shadows and the pass is skipped. A redraw draws what every frame used to, and the rest of the map's margin fills in 32 objects a frame after it.

The map is a fifth wider each way than the view needs, at the same texel size, so shadows look as they did and still end where they did. Depth is kept in 16 bits, a step of about a centimeter, and the map's unused color target is one byte a texel. The map and the kept copy together take 30 MB at High, 17 MB at Balanced, 8 MB at Smooth, and 2 MB at Basic. With a dedicated graphics card at High the map is 4916 wide and takes 121 MB.

This relies on the shadow pass of three.js r186. With any other version, or if the depth copy fails, every caster is drawn each frame as before.

## Rendering

- The island-wide ground, roads and quay walls are split into 480 m tiles so the parts off screen can be culled.
- A whole block is hidden when the box round it is outside the camera's view, and so is any mesh of a block in view whose own box is outside it. What the sun's shadow area still needs is shown again for the shadow pass alone. Skyline blocks that are out of range or under a detailed block are removed from the scene.
- Detailed blocks instance their scenery (trees, lamps, benches, bins, signals, stops and small roof parts). Small batches of up to 32 instances that share a material merge into one mesh, up to 42,000 vertices per block. `blockBatches()` lists a block's batches.
- The streets, a block's walls and roofs, and the far tiles keep a corner that triangles share once, with normals and colors in 16 bits. That is a third to a half of the memory they took, and half the corners to shade.
- A building's lit rooms are drawn with its other windows. A mark in a pane's color tells the glass shader to show it as a plain light.
- Parked cars share the traffic cars' bodies and ten-sided tires, at 620-736 triangles each. Pedestrians, signal lights, boats and water stay instanced because they change after building.
- Residents, bus and taxi passengers and the walking player share one 620-triangle, 693-vertex model. Outfits, hair and hats, faces and bags are morph targets of it, mixed per person, with one instanced draw per resident chunk (and one for everyone at the bus stops) and no textures. Each vertex reads only its own part's shape, and shadows use the same shortcut. A head turning to watch a passing car costs one number per resident each frame. The walking player's own copy can also squash its body and move and tilt its head, through three uniforms only its material and shadow read.
- Pigeons are three instanced draws (bodies, and each side's wings) for every bird near the player, with no shadows. Where each bird is comes from the clock and when its flock was last scared, so nothing is stepped. All of it, with the on-foot checks, costs a few tens of microseconds a frame.
- Static matrices are cached. Off-screen objects skip updates until they're visible again, except traffic signals. Collision checks skip blocks that are too far away before checking individual colliders.
- Perspective cameras stop drawing one meter past the point where the haze closes. In VR the headset's eyes use the same far plane, in steps of 50 m.
- Blocks and the static streets never move once placed, so the per-frame matrix update skips them. Before this it walked 1,400 to 2,500 objects every frame, most of them skyline blocks hidden by fog.
- Static street tiles are hidden where a far tile draws their ground, so distant roads cost no extra draw calls and their lane paint can't shimmer.
- Each block's residents are animated while the loops they walk, plus 40 m, are in view, and drawn while a sphere round where they are now is.
- Window panes don't cast shadows, and in skyline blocks only buildings do.
- Loading compiles every shader before the first frame, including stand-ins for things that aren't on screen yet, like fare markers. Compiling a shader mid-drive stalls a phone for 50-200 ms.
- Stand-ins also draw into a tiny corner of the canvas behind loading, with and without fog. Linking alone leaves some GPU setup until the first draw, which used to hitch on the first drift, boost or debris burst.
- Loading also uploads every texture, so the 4096 px sign atlas doesn't upload in the first frame that shows a sign.
- Each shadow caster has its own depth material, so the shadow pass never has to build a new shader.
- Each traffic car is one draw, shadow included. Its paint, trim and lamps share one material that paints only the parts marked as paint and lights the lamps from shared uniforms. The player's road cars, taxis and special vehicles draw their body the same way, and road cars and the classic car draw each wheel (tire and hub) in one draw. That took traffic from four draws a car to one and a taxi from 15 to 8.
- Rain, snow, splashes, and road spray are instanced and move in the vertex shader. The CPU only adds up how far each has fallen and blown. At most 4,800 raindrops or 6,600 snowflakes are drawn on High, and 1,400 or 1,900 on Basic.
- Snow, wet streets, cloud shadows, lamp light, and reflections of the sky are part of the city's own materials. Uniforms turn them on and off, so a change of weather compiles nothing.
- The HUD and minimap only write to the page when something changed.

## Streaming

The 3x3 blocks around the car are needed for collision, so they're built straight away after a jump (the start, a reset or a new route) or when the car gets within 80 m of a block. Everything else is built in the background in the time a frame has left, and blocks aren't added to the scene until they're finished. At 60 fps that is 3 ms a frame. A shorter frame gets what the rest of its work leaves, and never less than the same share of its time (0.75 ms at 240 Hz), so a fast display builds as much per second without spending most of each frame on it.

Blocks the car leaves are kept in a spare cache, up to 2 × (2r + 1) blocks for a detail radius r. Spare frame time is used to build the next ring of blocks ahead of the car, so crossing into a new block usually doesn't need to build anything.

A block's buffers are sent to the graphics card in the first frame it is in the scene, wherever the camera points: a megabyte or two for a detailed block, and behind the loading screen for the first of them. One detailed block, skyline block or far tile is shown for the first time a frame: detailed blocks first, then the nearest skyline block, then a far tile. A detailed block built ahead waits its turn with its skyline block still standing, and a skyline block waiting its turn is drawn by the far city. A block close enough for its colliders to reach the car is never held back, and takes that frame's turn. Left until the camera first saw them, every block behind the car was sent in the frame the camera turned round, up to 21 MB at once with the long view.

A reset or a car swap builds the detailed blocks round the new spot at once and leaves the skyline blocks to the frame budget.

A build step can't be interrupted, so each one has to stay well under the budget. Lots are planned one per step, the lawn fringe stops every 3,000 or so point checks, and the square furniture templates (market stalls, cafes, flower beds, sculptures) are built when the game loads instead of the first time a square streams in. On a desktop no step now takes much over 1 ms. The worst used to be 35 ms, 150 ms or more on a phone.

## Frame Pacing

The simulation runs in fixed 1/120 s steps and the display interpolates between them, so motion stays smooth at any frame rate.

A browser shows each frame for a whole number of the display's refreshes. The only frame rates a display shows evenly are its own rate divided by a whole number: 240, 120, 80 and 60 on a 240 Hz display. Any other rate is a mix of shorter and longer frames, which looks like stutter (144 on a 240 Hz display alternates one and two refreshes). So the game draws every refresh, every second, every third and so on, and never a rate in between. Apple's display link, Android's frame pacing library and Unity on phones work the same way.

The display's rate is measured from the browser's frame times, as the mean gap over half a second with late frames left out. One gap is not enough: browsers round those times to 0.1 ms, so at 240 Hz the gaps read 4.1 and 4.2 ms. A faster rate is taken at once. A slower one (another monitor, a battery saver) is taken only after a second in which the game drew nothing, such as the pause menu: a game that can't keep up with its display has the same frame times as a slower display.

The Frame rate slider in the Display settings offers Auto and the rates the current display shows evenly: 30, 60, 80, 120 and 240 on a 240 Hz display, 36, 48, 72 and 144 on 144 Hz, 30 and 60 on 60 Hz. The choice is saved as frames per second. On another display it becomes the nearest even rate at or below it, so a saved 144 is 120 on a 240 Hz display. The top stop always draws every refresh.

On Auto:

- A computer with a dedicated graphics card draws every refresh while frames keep up. When too many miss their refresh and the game already runs closer to the next even rate down, it first tries a lower resolution, once. If that is not enough, the resolution comes back and the game draws every second refresh, then every third, and no slower than about 55 fps. So 70 fps on a 120 Hz display becomes an even 60, and 100 fps stays 100. Under 55, the quality level drops instead.
- How many frames may be late depends on the display, since a late frame is one refresh longer: 4 ms at 240 Hz, which is hard to see, and 8 ms at 120 Hz, which shows as judder. About a quarter of the frames may be late at 240 Hz, 9% at 144 Hz and 6% at 120 Hz.
- The faster rate is tried again once the page's own work per frame would fit it. If the try fails, the wait before the next doubles, from 15 seconds up to 4 minutes. A change of quality level, view distance or resolution allows a new try at once.
- Everything else (phones, tablets, built-in graphics) gets an even share of a fast display near 60: 60 fps on a 120 Hz display and 72 on 144 Hz. Without it the quality controller, which aims for 60, would settle on a level running somewhere between 60 and 120, which looks like stutter and heats the phone. A 90 Hz display is left alone, since half of it is 45.

The quality controller measures against the frame rate in use when it's under 60, so a steady 30 isn't treated as slow. Near 60 it also counts late frames: more than 6% of them is slow, since 57 fps on a 60 Hz display is three visible hitches a second.

## VR

Each frame is drawn once for each eye, since three.js's WebGL renderer has no multiview. Draw calls cost the most there, so the headset has its own quality handling:

- The eyes stop drawing where the haze closes, like the screen's camera does. A standalone headset has 3x3 detailed blocks and a 1.5 km view distance unless the player chooses another.
- Whole blocks outside the headset's view and the sun's shadow area are hidden, and residents are only animated in blocks the last frame could see.
- Quality steps through its own ladder. A rung is a graphics level (in VR that sets how much of the city is built and the shadows) and a viewport scale, the share of each eye's framebuffer that is drawn. Standalone headsets use Balanced at full scale, Balanced at .85, Basic at .85 and Basic at .7, and start on the second rung. Headsets on a dedicated graphics card start at High and step down through Balanced, Smooth and Basic. Two slow 1.5 s windows step down a rung, four fast ones step back up, and a rung that proved too slow isn't tried again. A chosen graphics level stays fixed and only the scale changes.
- The framebuffer is still 1.5 times the default and foveation stays off. .7 of each side is about the headset's own resolution.
- The headset's refresh rate is its own setting, Refresh rate in the headset's pause menu. On Auto it asks for 90 Hz, and if even the lowest rung can't hold 90 it drops to 72 and climbs the ladder again there. A rate the player picks is kept.
- The page's street map and fare arrow aren't drawn while the headset is on.

Nothing here has been measured on a real headset yet. The numbers come from Meta's IWER emulator on a desktop, which shows draw calls and CPU time but not the Quest's GPU. Viewport scaling needs Quest Browser 36 or newer and does nothing in the emulator.

## Night Lighting

Street lamps, lit shop windows, traffic signals, and car lights are painted from above into a small texture each frame, and every lit surface reads that texture once. So a hundred lamps cost what one does, and they light walls, trees, cars, and people as well as the ground. None of them is a real light, and none casts a shadow. Headlights stop at the car or the building in front of them.

The texture covers 168 m around the player at 384 pixels a side on High and 144 on Basic. It holds up to 112 lamps, 72 shop windows, 24 signals, and 30 cars in one draw. A second texture holds every lamp and shop in the city, for the streets further off. It is painted again only when some of them come on or go out.

Three more instanced draws add the lamp lenses, the glow around each light, and in wet weather their reflections in the street. All of it is skipped in daylight.

Further off, every street lamp and lit window in the city is a point of light: about 7,200 lamps, 18,000 to 20,000 windows, 500 lit signs, and 100 boats, drawn as one draw call per 960 m tile in view and none by day. A point is never smaller than two pixels, so distant lights don't flicker, and the haze dims them. Lamps fade in between 105 and 145 m as their own glow fades out. Windows take over from their panes at the edge of the skyline ring, and signs at the edge of the detailed blocks. While the far city is still being built, a block's lights come on only once the block is drawn. A lamp that is knocked down goes dark.

Run `npm run test:night-lighting` to check the cameras, switching between day and night, shader errors and draw counts. `npm run review:lighting` takes night and storm screenshots in three districts.

## Effects

The Effects setting adds reflections of the city and light in the air (see [Time and Weather](weather.md#effects)). Neither draws the city again. Once a frame is drawn, its color and depth are copied out of the canvas, and everything is worked out from the copy:

- **Reflections.** Each point of a small copy of the last frame is put back where it stood in the city, turned over in the plane of the street or the water, and drawn as a dot. The ground's own shader reads the result where it is wet. That is one draw for the street and one for the water, each only when there is any in view.
- **Light in the air.** Each line of sight is followed in 16 steps through the map of the street lamps (see [Night Lighting](#night-lighting)) and the sun's shadow map. A pattern of 4 x 4 starting points and a blur of the same size keep it smooth without noise. It is drawn only in rain, snow, and mist.

Full works on 540 rows of pixels at most, and Light on 270 rows with 10 steps. The programs are compiled behind the loading screen on every device, so the setting can change at any time without a hitch.

GPU time added at 3840x2160 on an RTX 4080 SUPER, where a frame takes 2.4 to 3.5 ms, and frame time added on a software renderer standing in for a weak graphics chip:

| | Full, RTX | Light, software renderer |
| --- | ---: | ---: |
| Dry, no water in view | 0 | 0 |
| Dry, water in view | 0.2 ms | 1% |
| Rain at night | 0.5 ms | 7 to 9% |
| Fog | 0.5 ms | 4% |

The copy takes 66 MB at 3840x2160 and is freed when neither the effects nor soft shading are on.

## Weather Cost

Frame times before the day and night cycle and after it, on seed 4817. Rain at night did not exist before, so it is compared with a dry night.

| | High, before | After | Phone at Balanced |
| --- | ---: | ---: | ---: |
| Clear day | 0.73 ms | 0.78 ms | 13% more |
| Clear night | 0.76 ms | 0.78 ms | 17% more |
| Rain at night | 0.73 ms | 0.91 ms | 44% more |
| Snow by day | 0.70 ms | 0.84 ms | 26% more |

The High times are an RTX 4080 SUPER's at 2560x1440, the mean of three street views. The phone column is a software renderer standing in for a weak graphics chip, at a phone's screen size. No real phone has been measured. Loading takes about 0.4 seconds longer on a desktop, most of it compiling shaders.

## Tests

```sh
npm run stats:world
npm run test:rendering
npm run test:smoke
```

`stats:world` builds the city in Node and prints how long that takes and how much each preset has to draw. The rendering test checks the changes made to three.js and N8AO: shader reuse, soft shading, and losing and restoring the graphics context. The smoke test uses seed 4817 at 1280x800 and reports a rough frame rate after a short drive. Screenshots go to `.artifacts/smoke/`.

Timings are only useful for comparing builds on the same machine. They don't predict frame rates on phones.
