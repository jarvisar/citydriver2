# Handling

The driving uses arcade grip handling. The handling comes from a speed-dependent turning radius, separate headings for where the car points and where it travels, and a limited slip angle. Drifting works separately, loosely based on Mario Kart's inside drift (see [Drifting](#drifting)). There's no tire simulation, and the suspension is just a spring on the body for landings (see [Jumps and Landings](#jumps-and-landings)).

## Steering

- Steering reaches 90% in about 38 ms and returns to center in about 26 ms. Countersteering switches direction on the next simulation tick. If two keyboard directions are held, the newest press wins.
- The controller deadzone is 12%, and the rest of the stick range is remapped so small movements are precise. Full lock is tight enough for slow city junctions, and the turning circle widens at higher speed.
- Launch torque is up to 22% stronger on tarmac, fading out by 12 m/s. Top speeds, grip and off-road speed for each car are in `src/cars.js`.
- Brake takes priority over throttle. After stopping, holding brake waits 0.5 seconds before reversing, so the cab stays still for pickups and drop-offs. Release and press brake again to reverse straight away.
- The tires give a little at the limit of a hard corner, and the car slides for a moment after a drift ends or a crooked landing. The slide angle is limited to 0.55 radians (about 32°), and normal steering gets grip back quickly.
- Below 8 m/s, holding Drift is the handbrake. It stops the car and holds it, even with throttle or boost held.

Keyboard, controller, VR and the chase-view touch stick all use the same steering. Touch boost reaches the same top speed as the keyboard. The overhead view's touch controls stay relative to the screen.

The chase-view stick takes its gas from how far it's pushed, not how far up. It gives full gas from 60% of the way out, up to 45° off straight up. From there the gas eases off to a fifth at straight sideways, so the harder the turn, the slower and tighter the car takes it. Full lock comes at 64°. The brake only starts at 126°, so a thumb that dips a little in a corner doesn't brake. Before this, full lock meant no gas at all, and a thumb 10° below sideways put the car in reverse.

Letting go stops the car even while Boost is held. It rolls on for 0.2 seconds first, so setting your thumb down again costs about 2 m/s at 25 m/s instead of half the speed, and then takes about a second to stop. Pulling the stick down stops it in a shorter distance. The base of the stick stays where the thumb came down. A thumb tends to creep up the screen past the rim, where the same sideways movement would steer about a third less if only its angle counted. So the push's height is first cut off at the rim's, which keeps the steering as strong from there. Walking and the overhead views use the thumb's real direction.

## Camera

The same camera code runs in every car, the helicopter, the plane, on foot, and under the jetpack and parachute. Where the player looks is kept in one place ([src/camera-gaze.js](../src/camera-gaze.js)) and shared by the third- and first-person views.

- The third-person camera follows small turns quickly and swings round for U-turns. During a slide it looks partly along the direction of travel so the exit stays in view. It never turns round on its own in reverse. Hold C, or R3 on a controller, to look behind.
- Mouse, stick, and touch input turns the view directly, with no smoothing. In third person it can look about 50° up and nearly straight down.
- While moving, the view comes back ahead 0.9 seconds after the stick is let go, 1.2 seconds after a finger lifts, and 1.8 seconds after the mouse stops. It waits 1.8 times as long in the air. It eases in and out, takes about two seconds, and doesn't happen when parked or on foot.
- The right stick has a round 14% dead zone and a curve, so half a push turns the view at a quarter of full speed. Full speed is 200° a second across and 126° up and down.
- Beside a wall, the camera swings up to 20° round the car to keep its distance. With a wall right behind the car it rises and looks down over it. It only moves in at once when it would otherwise be inside a building.
- On foot, the camera follows slowly when walking across the view (40° a second at most), and not for half a second after the player turns it.
- High up, the view tilts down about 12° more and keeps the horizon in the picture.

## Drifting

I wanted drifting to work like the inside drift in Mario Kart Wii and Mario Kart 8, where you commit to a drift, hold it through the corner and get a boost on the way out. It isn't a copy of either. The code is in [src/drift.js](../src/drift.js).

- Hold Drift and steer either way above 8 m/s (18 mph). The car hops a little when the button goes down, and the steering at that moment or any time after picks the direction. Holding it without steering does nothing else, so you can press it early.
- Once it's drifting the car goes round its own arc until you let go. Steering into the drift tightens it and steering out of it widens it, but centering or countersteering doesn't end it. Braking tightens it more.
- The nose only points 6 to 16° into the corner, so the car follows the inside line instead of swinging its tail out.
- A drift gets less than half the engine's pull and scrubs off a little speed, so holding one down a straight doesn't pay. At city speeds it isn't tighter than full lock. In the Taxi at 20 m/s it turns on about a 15 m radius, or 10 m steered in, against 9 m for full lock. From about 23 m/s a drift steered in is tighter than the tires can manage. Grippier cars drift tighter and loose ground widens it.
- Sparks at the back wheels show the charge. They turn blue after 0.42 seconds, orange after 0.945 and pink after 1.61, steered more than halfway into the drift. Steering less than that charges at 40% of the speed.
- Letting go fires a turbo. Blue lasts 0.55 seconds, orange 1.05 and pink 1.7. Each one kicks the speed up straight away and then pushes on past the car's usual top speed, by up to 15%, 21% or 27%. A small turbo never cuts a bigger one short.
- Dropping below 5.5 m/s or crashing loses the charge, and a crash ends a turbo too. The next drift needs a fresh press.
- In the air the drift waits for the landing. Letting go in the air fires the turbo when the wheels touch down.
- Pressing Drift within 0.35 seconds of leaving a ramp, without steering, is a trick. Landing it gives a blue turbo. A spin landed gives an orange one, and two or more full turns a pink one. Spinning out on landing gets nothing.
- Tap to drift in the pause menu makes the button a toggle, for anyone who finds holding it tiring. The first tap holds it down and the next lets go.
- There's no drifting with the overhead views' touch stick, since it points the car straight at where the thumb is.

Sparks, smoke and tire marks come off the back wheels while drifting. A turbo shoots flames out the back in its color and widens the chase camera's view for a moment, unless reduced motion is on. Each new color has a crackle and a chime, and controllers and phones buzz with it if Vibration is on.

## Turning Radius

Side streets are 12 m wide, avenues 17 m and boulevards 23 m. The full-lock radius blends the car's low-speed lock with a grip limit of `speed² / cornering`, where `cornering` is `32 × grip` m/s² (`turningRadius` in `src/handling.js`). The blend follows whichever limit is tighter without a sudden change between them. Loose ground reduces grip, and braking into a corner gives a little extra.

Each car has its own low-speed radius as well as its grip: 3.2 m for the Micro, 3.6 m for the Formula cars and 5.4 m for the truck. The Formula cars have the most grip (2.25 for the Formula and 2.2 for the Formula Taxi, compared to the Taxi's 1.4). Cars only drift when you hold Drift.

Full-lock radius in meters on tarmac, from `node scripts/handling-sweep.mjs`:

| Car | 10 m/s (22 mph) | 15 m/s (34 mph) | 20 m/s (45 mph) |
| --- | ---: | ---: | ---: |
| Default wagon | 4.80 | 7.33 | 12.56 |
| Taxi | 4.03 | 5.44 | 9.01 |
| GT Taxi | 3.81 | 4.98 | 8.16 |
| Formula Taxi | 3.62 | 4.06 | 5.90 |
| Formula | 3.62 | 4.03 | 5.79 |
| Micro | 3.46 | 5.73 | 9.95 |
| Truck | 5.77 | 9.29 | 16.08 |

A Formula at 50 m/s still needs about 35 m to turn, so slow down before sharp junctions. The game doesn't steer toward roads or brake for corners.

## Jumps and Landings

Cars go up and down with what they drive over and can leave the ground off ramps, mounds and crests. It's still arcade physics, not a vehicle simulation. The code is in [src/car-air.js](../src/car-air.js).

- The four wheels and the middle of the car each check what's under them: the street, or the top of a ramp, a mound, a roof or another car. The car sits on the highest of those it can reach, pitched and rolled to match.
- A wheel climbs up to 0.45 m, like a curb or the foot of a ramp. Anything taller is a wall.
- Curbs never lift a car off its tires. A drop of up to 0.3 m is followed straight away and the body settles after it.
- The car leaves the ground wherever the ground falls away faster than it can fall, like a ramp's lip or a crest taken fast. It also counts as off the ground once both front wheels are over an edge, so it can't keep steering on its back wheels.
- Gravity is 17 m/s² on the way up and 26 m/s² on the way down, so a car hangs for a moment at the top of a jump and comes down with weight. A car keeps nearly all its speed in the air.
- A car leaves a ramp's lip with the lip's slope whatever its wheelbase, so a truck or a bus gets the same throw as a small car, and every vehicle flies further the faster it goes. A ramp throws a car upward at up to 12 m/s, and past that at 30% of the extra, so a boosted car flies further without going much higher.
- In the air the nose follows the arc: up as the car climbs, over at the top and down as it falls. Over the last meter and a half it comes most of the way round to the ground under it, so the front wheels touch first and the back follows. The body squats, bounces once and settles, and dust comes up from under the wheels. Going slowly over an edge, it tips over it instead.
- Steering in the air turns the nose up to about 24° off the way the car is flying, and it straightens up when you let go. Press and hold Drift in the air and steer to spin it. Holding it from before the jump doesn't spin. Let go and it carries on round to the next full turn. Tricks and spins landed cleanly fire a turbo (see [Drifting](#drifting)).
- Landing more than about 30° off the way it's going spins the car out. A bit off, it slides for a moment while the tires grip again. A landing costs no speed. Coming down faster than 17 m/s, a drop of 5 m or more onto the flat, is a hard landing and shakes the camera a little.
- The chase camera opens its lens by 5% and drops back by 14% while the car is in the air, unless reduced motion is on.
- A car can come down on another car's bonnet or roof and drive off it. The car underneath gets knocked about and its driver stops for a moment.
- A car that falls in the river sinks and is put back at the start of its run-up.

## Helicopter

The helicopter in the garage flies with the driving controls. Forward and brake fly it forward and back, steering turns it, and Climb and Descend move it up and down. It holds its height when nothing is pressed and slows to a hover on its own. Pressing forward on the ground lifts it off to a low hover.

- It reaches 47 m/s (105 mph), climbs at 8 m/s and descends at 9 m/s. It turns at about 110° a second while hovering and banks into turns at speed.
- It slows down as it gets close to the ground, so landings are gentle. It can land on streets and roofs. Over the water it hovers just above the surface.
- It bumps into buildings below their roofs and flies over them above. It meets street furniture like a car does until it is above it. More than 2.5 m up, it passes over traffic and people.
- It flies up to 120 m above the streets. The camera tilts down a little the higher it goes.
- Low over the river it fits under the bridges. The piers are solid. A deck a little too low to pass under ducks it down.
- Close to the ground its downwash kicks up dust, or spray off the water.
- Pressing E sets it down where it is and lets you out. Over the water it heads for the nearest street first, and under a bridge it flies out from under the deck before that. Left with nobody in it, it does the same and its rotor winds down.
- Autodrive only works in cars. Changing to a car in the air puts the car in the nearest lane.

The flight code is in [src/helicopter.js](../src/helicopter.js).

## Plane

The plane uses the same controls. On the ground it taxis like a slow car on its nose wheel and brakes with S, then backs up at 4 m/s. Holding W, it lifts off by itself at 25 m/s. Holding Space as well, it lifts off at 19 m/s and climbs.

- In the air it cruises at 34 m/s and holds its height when nothing is pressed. W takes it up to 66 m/s and S down to 17 m/s. Climbs and dives change its speed a little.
- Steering banks it up to about 57° and turns it at about 55° a second at cruising speed, tighter when slow.
- If it slows right down in the air, the nose drops until it has flying speed again.
- It never flies into the ground. Near the floor it can only sink at 1.1 m/s plus 0.75 m/s for every meter of height, so a dive flattens out and holding Shift lands it softly. A landing faster than 4.5 m/s, or with the wings banked over 0.6 rad, bounces.
- It can land on streets, parks and flat roofs, and says so after a gentle landing or one on a roof. Over the water it skims 1.1 m above it and can't land.
- Its wings hit buildings as well as its body. It glances off anything it flies into instead of stopping dead in the air.
- A double tap of a steering direction does a barrel roll that steps it about 5 m to that side. A double tap of climb loops the loop, about 44 m high, if it's flying faster than 24 m/s with 5 m of room below. A press held longer than 0.28 s isn't a tap.
- Pressing E makes it glide down at 3.2 m/s and land, heading for the nearest street first if it's over the water. Left with nobody in it after a jump, it circles down near where you left it and lands.

The flight code is in [src/plane.js](../src/plane.js), and the model in [src/plane-model.js](../src/plane-model.js).

## Input Timing

The simulation runs at a fixed 120 Hz. Input is read every tick, and controllers are polled before each frame's simulation. Rendering interpolates between ticks, which adds 8.33 ms. Device, rendering and display delays come on top of that.

## References

- [KidsCanCode: Car steering](https://kidscancode.org/godot_recipes/3.x/2d/car_steering/index.html)
- [Livio De La Cruz: Implementing Racing Games](https://www.gamedeveloper.com/design/implementing-racing-games-an-intro-to-different-approaches-and-their-game-design-trade-offs)
- [Glenn Fiedler: Fix Your Timestep](https://gafferongames.com/post/fix_your_timestep/)
- [MDN: Using the Gamepad API](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad_API/Using_the_Gamepad_API)
- [Three Fields Entertainment on Dangerous Driving](https://www.unrealengine.com/developer-interviews/three-fields-entertainment-explains-how-they-evolved-burnout-arcade-racing-formula-dangerous-driving)
- [Rob Baker on GRIP's handling](https://blog.playstation.com/archive/2018/08/01/defy-gravity-and-blast-along-ceilings-at-700mph-in-arcade-racer-grip-combat-racing-out-on-ps4-6th-november/)

## Tests

`npm test` covers steering, slides, braking, reversing, collisions, the camera, sound, touch, controllers and different refresh rates for every car. Steering and drift paths are identical from 30 to 240 Hz. The corner tests drive all 22 cars through three street widths, four approach directions, both turn directions and two speeds, for 1,056 corners in total.

`node scripts/handling-sweep.mjs` prints each car's turning radius at different speeds and saves a report to `.artifacts/handling/`.
