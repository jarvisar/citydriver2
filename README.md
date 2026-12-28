# City Driver 2

Taxi driving game built with [Three.js](https://threejs.org/). Uses a port of [MapGenerator](https://github.com/ProbableTrain/MapGenerator) to generate a new island city every time the game loads.

Visit the [GitHub Pages site](https://citydriver.jarvisar.com/) to access the latest deployment. Desktop builds for Windows, Linux and macOS are available under [Releases](https://github.com/jarvisar/citydriver2/releases).

This is the sequel to [City Driver](https://github.com/jarvisar/citydriver). The endless grid from the first game is replaced by a generated city. The driving, cars, garage, weather, audio and taxi mode carry over from City Driver.

![Flying a helicopter over downtown before sunset](docs/images/downtown.png)

## Features

- Island city with a harbor, a river, parks, boulevards and a ring road, with a different coastline in every city
- Seven districts, each with its own streets, roofs and yards: Downtown, Midtown, Old town, Garden quarter, Warehouse district, Market district and Civic quarter
- Buildings shaped to fit their lots
- Traffic that follows signals, stop signs and give-way signs
- Traffic that changes lanes on the boulevards and avenues and drives around crashed and stopped cars
- A bus that comes by now and then and stops at the bus shelters to let people on and off
- Mario Kart style drifting with a turbo that charges in three stages
- Ramps to jump rows of parked cars, and an unfinished bridge to jump the river
- Landmarks and shops that passengers can ask to go to, from City Hall and the station to a windmill, a gasholder and an old town gate to drive through
- Taxi mode with group fares, shift goals, driver ranks and cabs to buy
- Start a shift from any street in your cab
- One balance for every mode, spent on the garage's cars, specials and aircraft, with a test drive of each
- Demolition mode with a truck, damage chains, contracts, ratings and high scores
- Get out and walk around in free drive, chase pigeons and borrow cars from traffic
- A day and night cycle with sunrises, sunsets, moonlit nights, and streets that light up at dusk
- Changing weather: cloud, fog, rain, thunderstorms, and snow that settles and melts
- Keyboard, controller and touch screen support
- VR headsets such as Meta Quest, through WebXR
- Can be installed and played offline

## How to Play

Choose Taxi shift to drive your cab into the city. Passengers wait in rings all around it, and the shift starts when you stop in one to pick them up. Then follow the blue arrows on the road and stop in the yellow drop-off zone before the fare clock runs out. The arrows can be turned off with Route guide in the pause menu's settings. Buildings have a short zone outside the entrance. Parks and squares let passengers out anywhere along their side of the street. Some passengers are in a hurry, want stunts or are nervous. An icon on their ring shows which. Drifts, jumps and near misses earn tips. If time runs out with passengers aboard, the shift ends after the last one gets out. End shift in the pause menu ends it early. Earnings go into one balance that buys faster cabs and everything else in the garage. See [progression and balance](docs/taxi-progression.md) and [taxi fleet](docs/taxi-fleet.md) for more details.

Demolition puts you in the orange demolition truck with one minute to cause as much property damage as possible. The clock starts with the first thing you hit. Lamp posts, benches, signs, trees, bus shelters and cars all have a price, and cars in traffic are worth the most. Hits in quick succession build a chain. Every fourth hit raises the chain's multiplier, up to ×5, and the chain's damage is added to the total when it ends. Each run has three contracts, like felling five trees, and each one finished adds 10 seconds to the clock. Wrecking a moving car adds 3. A jump doesn't break the chain, and landing on a car does a lot of damage. If time runs out mid-chain, the chain keeps going until it ends. Pedestrians dive out of the way if you give them the chance. Running one over costs a $10,000 fine and the chain in progress. Each run gets a rating, and the best five runs are kept as high scores. See [demolition](docs/demolition.md) for the prices, contracts and ratings.

Free drive has no timer. You start with the Surf Wagon for free drive and the Taxi for shifts, and the garage sells everything else: more cabs, ordinary cars, specials like the monster truck, the city bus, a fire engine and an ambulance, a helicopter and a plane for seeing the city from the air, and a jetpack for getting about on foot. Pick a car you don't own to buy it or test drive it for two minutes. The first test drive of each one is free. Weather settings and the places you've found are in the pause menu. Driving past a landmark or dropping a passenger at one marks it as found, and found places show up on the city map. Most of what stands in their grounds can be knocked over like street furniture, and their steps, platforms and stands can be climbed on foot. Press forward on the main menu to enter free drive.

The modes all happen in the same city. In a cab you own, passengers wait around you in free drive too, so stopping in a ring starts a shift wherever you are. Cabs and the demolition truck also come by in the traffic now and then, and the street map shows where they are. Get out and take one to start its job on the spot: a cab has passengers waiting around it, and the truck's run starts with the first thing it hits. While you work as a cab the other cabs stay off the road, and the same goes for the truck. In a shift or a run, press E twice to end it and get out. When a shift or a demolition run ends, Free drive carries on from the same spot in your own car. In free drive, drifts, jumps, near misses, smashes and flying stunts chain together like demolition hits, and when the chain runs out it's paid into your fleet balance. Crashing or running someone over loses it. New places and jump stars pay too, and so does demolition, so everything counts toward the next car and the next driver rank. See [money and the garage](docs/economy.md) for what each mode pays and what things cost.

R puts the car back on the road. New city is in the pause menu, and it has to be pressed twice since the places you've found and your jump stars are only kept for the current city.

Hold Space and steer to drift. The car hops and then slides round the corner until you let go. Steer into the corner to tighten the drift or away from it to widen it, and brake to tighten it more. Keep drifting and the sparks at the back wheels turn blue, then orange, then pink. Let go for a turbo, a burst of speed that is bigger for each color. Steering hard into the drift charges it faster. Crashing or slowing right down loses the charge. Below about 18 mph (29 km/h), Space is a handbrake.

There are jumps around the city. Loading ramps stand in parking spaces across the city, each behind a line of traffic cones and in front of a row of parked cars to clear, with a long clear curb to land along. Parks have dirt mounds. An unfinished bridge crosses the river in two halves with a 100 ft (30 m) gap between them, and can be jumped from either bank. Most cars clear it at full speed, and every car clears it with Boost. Fall short and you're put back at the start of the run up. In a run that also costs 5 seconds. In the air, steer to turn the nose. Press Space just as you leave a ramp to do a trick, or press and hold Space and steer to spin. Land a trick or a spin and you get a turbo like a drift's. Land roughly straight or the car spins out. You can also land on other cars. The ramps and the river jump get up to three stars for distance, and the pause menu lists them with your best for the current city. They're marked on both maps.

In free drive, press E to get out of the car and walk around. Press E near your car, a car in traffic or a car parked along the street to get in. A marker shows which car. If it's a short walk away you walk over to it on your own, and a car in traffic stops to wait for you. Moving the stick or pressing a movement key cancels it. A car taken from traffic drives off on its own when you get out. A parked car stays where you leave it and goes back to its space once you are far away. Your own car stays where you left it and is marked on both maps. Each fire station has an engine parked out front and each hospital an ambulance, which can be taken the same way. In either, hold Boost to sound the siren, and traffic ahead pulls over to let you by. Picking a car in the garage puts you in it. If the car is still going fast, press E a second time to jump out while it slows down.

The helicopter and the plane land by themselves when you press E, and you get out once they're down. Any flying control takes over again. Press E a second time while you're still up high to jump out, and the empty helicopter or plane lands on its own nearby. If you get out on a roof you can walk around up there and step off the edge.

The plane needs a run up. Hold W and it takes off at about 55 mph (90 km/h), or sooner if you hold Space. Once it's up it cruises by itself and holds its height. W and S speed it up and slow it down, A and D bank it into a turn, and Space and Shift pull up and dive. Near the ground it levels out on its own, so holding Shift sets it down on a street, a park or a big flat roof. Neither aircraft can land on the water, but both can fly low along the river and under the bridges. Double-tap A or D in the plane to barrel roll, and Space to loop the loop. Landmarks you fly close to count as found, the same as on foot.

Tap Space to hop, and press it again in the air to flip. Once you have the jetpack from the garage, hold Space to fly with it, and let go to drop. Hold Shift to fly faster. Up high, tap Space to open your parachute and tap it again to put it away. Steer the parachute with the movement keys. On foot, landmarks count as found from anywhere near them, including inside parks and squares. Pigeons gather around some of the benches and scatter if you run at them or drive past fast. The parks have beach balls on the lawns and the sports clubs have a basketball on each court. Walk into one to dribble it, or hit it with a car to send it flying.

In first-person view on foot, A and D step sideways, like the left stick on a controller. With Mouse look turned off, they turn you instead until you click the view.

Every visit generates a new city. Add `?seed=4817` to the URL to load the same city again.

## Controls

The controller layout is the one most driving games use (Need for Speed Heat, Burnout Paradise, GTA V): the triggers drive, A boosts, X drifts and Y gets in and out. The shoulder buttons do what Space and Shift do on a keyboard, so LB drifts, climbs and jumps, and RB boosts, descends and sprints.

| Action | Keyboard | Controller |
| --- | --- | --- |
| Accelerate | W / Up | RT / R2 |
| Brake / reverse | S / Down | LT / L2 |
| Steer | A D / Left Right | Left stick |
| Boost (and the siren in the fire engine and the ambulance) | Shift | A / Cross, or RB / R1 |
| Drift (hold and steer), handbrake when slow | Space | X / Square, or LB / L1 |
| Trick / spin (in the air) | Space as you take off / hold Space and steer | X / Square as you take off / hold X / Square and steer |
| Climb / descend (helicopter, plane) | Space / Shift | LB / L1 and RB / R1. In the plane also the left stick, back to climb |
| Barrel roll / loop (plane) | Double-tap A or D / double-tap Space | Flick the left stick twice / double-tap LB / L1 |
| Camera view | V | B / Circle |
| Look around | Mouse | Right stick |
| Look behind | Hold C | Hold R3 / right stick click |
| Recenter camera | Q | Click R3 |
| Camera distance | Mouse wheel or [ / ] | D-pad left / right |
| Pause | P / Escape (Escape also frees the mouse) | Start / Menu |
| Reset car (−5 seconds in a run) | R | D-pad Down |
| Garage (cars, cabs and liveries) | G | Main menu or pause menu |
| Autodrive (free drive) | H | D-pad Up |
| Get out / get in (free drive), end a shift or run (press twice) | E, then E again to jump out | Y / Triangle, then again to jump out |
| Walk (on foot) | W A S D / arrows | Left stick |
| Sprint (on foot) | Shift | RT / R2 or RB / R1 |
| Jump / jetpack (hold) / parachute (tap up high) (on foot) | Space | A / Cross or LB / L1 |
| Fullscreen | F, or Fullscreen in the pause menu | Fullscreen in the pause menu |
| Soft shading | O, or Graphics in the pause menu | Graphics in the pause menu |
| Sound | Settings in the pause menu | Settings in the pause menu |
| City map | M, or City map on the street map | View / Share |
| Street map (show / hide) | N, its arrow button, or Settings in the pause menu | Settings in the pause menu |
| Pause menu tabs | Left / Right arrow | LB / L1 and RB / R1 |
| Menus | Tab, Enter | D-pad or left stick to choose, A / Cross to select, B / Circle to go back |

On touch screens, drag on the left side to drive and use Boost and Drift at the bottom right with the other thumb. Pushing the stick any way but down gives gas, and the car slows a little into a hard turn. Pull it down to brake and reverse. Let go to stop. The stick appears where your thumb lands on that side and stays there until you lift it.

Hold Drift while steering to drift. The ring around it takes the spark color and fills toward the next one. Press and hold Drift in the air and steer to spin. One thumb can hold Boost and Drift together from between them, or slide from one to the other. In a run, the ring around Boost shows how much is left.

Drag on the right side to look around, or pinch there to zoom. A drag that starts on Boost or Drift and leaves the buttons also looks around while the button stays held. In the overhead view, drag anywhere to drive and pinch to zoom. In the helicopter and the plane, hold Climb or Descend. On foot, drag the stick the way to walk, hold Sprint to run, and tap Jump to hop or hold it to fly. Get out and Get in are above Boost.

Tap the street map to open the city map. Controls in the pause menu has Swap sides, which puts the stick on the right and the buttons on the left, and three button sizes.

### Camera

V or B / Circle cycles through the third-person, first-person, and overhead views. Third and first person keep looking the same way when you switch between them.

The mouse looks around as soon as a drive starts. Escape pauses and frees the pointer, and Resume takes it again. The view comes back ahead on its own a moment after you stop looking around, but only while the car is moving. On foot it stays where you leave it.

Zoom all the way in to enter first person, and zoom out to return to third person. In the overhead view, zooming changes the height.

Camera, under Settings in the pause menu, has these settings. Driving and walking each keep their own view and distance, and mouse, touch, and controller each keep their own look settings.

- **Auto-center:** turn it off to keep the view where you point it, even while driving.
- **Sensitivity**, **Invert horizontal look**, and **Invert vertical look**.
- **Mouse look:** turn it off to keep the pointer free until you click the view.

On tablets, the camera buttons under the pause button zoom and recenter the view. Phones leave them out to keep the screen clear. On phones the Reset button appears after the car has been stopped for three seconds, in free drive or a run. Reset car is in the pause menu too. F3 toggles the FPS counter.

Speeds and distances are in miles and feet. Units, under Settings in the pause menu, changes them to kilometers and meters.

Controls in the pause menu lists the controls for the keyboard, controller or touch screen in use. If holding Drift gets tiring, turn on Tap to drift there. Then one tap starts holding the button and the next one lets go. Controllers, VR controllers and Android phones vibrate for drift sparks, turbos, crashes and hard landings. Vibration, in the same place, turns it off.

### VR

In a headset's browser, such as the Meta Quest Browser, select `Enter VR` on the main menu or the pause menu. VR starts on a menu with the car standing still. Menus open in front of the player and the HUD sits below the car. Point at a menu with either controller and pull the trigger, or use a thumbstick and A.

| Action | Quest controllers |
| --- | --- |
| Accelerate | Right trigger |
| Brake / reverse | Left trigger |
| Steer | Left thumbstick |
| Boost | Right grip |
| Drift (hold and steer), handbrake when slow | Left grip |
| Trick / spin (in the air) | Left grip as you take off / hold left grip and steer |
| Climb / descend (helicopter, plane) | Right thumbstick, or left and right grip |
| Get out / get in (free drive) | Y |
| Walk (on foot) | Left thumbstick |
| Jump / jetpack (hold) / sprint (on foot) | Left grip / right grip or right trigger |
| Look around | Right thumbstick (left and right) |
| Camera | A |
| Pause | B or left thumbstick click, and Y in a run |
| Reset car | X |
| Recenter view | Right thumbstick click |
| Menus | Point and pull the trigger, or a thumbstick to choose and A / X to select. B / Y to go back |

The pause menu has a comfort vignette that darkens the edges of the view in sharp turns. It is on by default. VR needs an HTTPS page. See [VR](docs/vr.md) for more details.

## Local Installation

Requires [Node.js](https://nodejs.org/) 22.12 or newer.

To install and run this app on a local machine, follow these steps:

1. Clone the repository:

   `git clone https://github.com/jarvisar/citydriver2.git`

2. Navigate to the project directory:

   `cd citydriver2`

3. Install the dependencies:

   `npm install`

4. Start the dev server:

   `npm run dev`

5. Open `http://localhost:5173` in a web browser.

Run `npm run build` for a production build. See [ELECTRON.md](ELECTRON.md) for the desktop app and [PWA.md](PWA.md) for offline installation.

## Tests

```sh
npm test
npm run test:browser
```

`npm test` runs the unit tests for the city generator, navigation, handling, audio, garage, taxi and demolition rules. It builds the city for seed 4817. Set `TEST_WORLD_SEED` to test a different city.

`npm run test:browser` runs the browser checks in turn: loading, menus, the HUD, cameras, touch controls, rendering, VR, and offline play. Pass names to run only some of them, for example `npm run test:browser -- hud fleet`. Each also has its own command in `package.json`. They start their own dev server and use Playwright's headless Chromium, which `npx playwright install chromium` downloads. Set `TEST_URL` to use a server that is already running, or `CHROME_PATH` to use another browser.

The `review:` commands in `package.json` take screenshots for checking the game by eye, and save them in `.artifacts/`.

To draw a city as an SVG map, run `npm run city:svg -- 4817 city.svg`.

To try VR without a headset, add `?xr` to the dev server's URL. This emulates a Meta Quest 3 in the browser. `npm run review:vr` enters VR this way, steps through every headset menu and saves screenshots to `.artifacts/vr-review`.

## Deployment

Pushes to `main` are tested and deployed to GitHub Pages at `citydriver.jarvisar.com` by GitHub Actions, served from the root. A fork served from `<user>.github.io/citydriver2/` needs `--base=/citydriver2/` added to the build step in `main.yml`. When setting up a fork, open the repository's Pages settings and set `Source` to `GitHub Actions`.

## Documentation

- [City generation](docs/city-generation.md)
- [Map generator changes](src/mapgen/README.md)
- [Handling](docs/handling.md)
- [Taxi progression](docs/taxi-progression.md)
- [Taxi fleet](docs/taxi-fleet.md)
- [Money and the garage](docs/economy.md)
- [Demolition](docs/demolition.md)
- [Driving HUD](docs/driving-hud.md)
- [UI styles](docs/ui-style.md)
- [VR](docs/vr.md)
- [Time and weather](docs/weather.md)
- [Audio](docs/audio.md)
- [Performance](docs/performance.md)

## Screenshots

| Taxi shift | River |
| --- | --- |
| ![A taxi with a passenger aboard, following the blue arrows on the road](public/screenshots/desktop.jpg) | ![Driving along the river toward a bridge before sunset](docs/images/street.png) |

| Park | Rain at night |
| --- | --- |
| ![A helicopter over a park with a pond](docs/images/park.png) | ![A wet street at night, with lit lamps and shop windows](docs/images/night.png) |

## License

The map generator in `src/mapgen/` is a port of MapGenerator by ProbableTrain and is licensed under the GNU Lesser General Public License v3.0. See `src/mapgen/COPYING.LESSER`.

The Oswald font in `src/fonts/` is by The Oswald Project Authors and is licensed under the SIL Open Font License 1.1. See `src/fonts/OFL.txt`.
