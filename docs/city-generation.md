# City Generation

A new city is generated every time the game loads, using the seed in the URL (`?seed=4817`). The street layout comes from a JavaScript port of [MapGenerator](https://github.com/ProbableTrain/MapGenerator) in `src/mapgen/` (see its [README](../src/mapgen/README.md) for what changed from the original). `src/world/` turns that layout into the world the car drives in.

Everything is measured in meters, with x pointing east and y pointing north. Generating a city takes one to two seconds on a desktop. The city is an island of about 6.8 km², with a promenade and quay wall running around the outside of its ring road.

MapGenerator's output is a rough street network with loose ends wherever a streamline stopped. The rest of the game (curbs, lots, junction markings, traffic) needs a closed network with no dead ends, so the network is cleaned up first and everything else is built from it.

## Pipeline (`src/mapgen/`)

1. Island (`island.js`). The ring road is the island's outline, and every city has its own (`islandRing`). A few irregular masses of land are joined, up to two bays are cut out of the shore, more than half the islands get one long straight quay, and the result is bent slightly and rounded. Bends in the ring road have a radius of at least 150 m, and no neck of land is narrower than a few blocks. An outline that comes out close to a box or an oval, or with more than three bays, is drawn again. All islands have the same area (`island.land`, a share of the nominal 3200 × 2400 m), so only the box around them changes. The outline has its own random numbers.

2. Tensor field (`street-field.js`). Two to five grids at random angles, spread over the land (`layGrids`). Each city also draws how sharply one grid gives way to the next, so in some cities the streets curve from one to the other and in others they meet at an angle.

   The middle of town is placed once the land and the river are known (`chooseCentre`): near the middle of the land and clear of the water. Each city has its own preferences: how far its downtown stands back from the water, whether it would rather front the water, and how far from the middle of the land it may settle. It is never on the shore or at the island's edge. About half the cities have an older core there on a grid turned from the rest, one in five has a circus off to one side with streets running out from it, and the others have neither (`layCentre`).

   The city has seven districts (`districts.js`), laid out in two passes on a 16 m grid. The first pass plans them before any streets are traced (`planDistricts`). The city draws how much land each district wants (`DISTRICT_SHARES` in `src/world/city.js`) and picks a place for its heart. The heart of Downtown is a little to one side of the middle of town, and Midtown's is beside it. The old town and civic quarter like to be near Downtown, the warehouses near the water, and the garden quarter further out (`DISTRICT_PREFER`). Each district is on one bank of the river, so the ones that fit a bank's size share it.

   The second pass settles them once the main and major roads are traced (`settleDistricts`). Those roads, the river, the big park, and the shore cut the land into 25 to 50 superblocks, and each district is given a few whole ones. Downtown grows first from the middle of town, then the others grow from their hearts, and then the superblocks along the borders change hands wherever that suits better. What counts is how near a superblock is to a district's heart, how much land the district still wants, and how long the borders are. Downtown stays compact, and Midtown keeps some border with it. Every district is one connected piece, except that a small pocket cut off by the river joins a district across the water.

   So the borders run along avenues, the river, and the park, and the shapes come from each city's own streets. A superblock too big for one district is cut along a side street, and every block is entirely in one district (`claim`). Districts use their own random numbers, so their draws don't change the streets.

   The old town gets MapGenerator's rotational noise (30° over about 300 m), fading out at its border (`districtNoise`), so its streets wind while the rest of the city keeps its grids. Its avenues wind where it is planned to be, and its side streets where it ends up. Near the ring road, the field turns to run along the ring or meet it square (`alignWith`). Without this, a grid at an angle to the edge meets the ring in a row of sharp corners.

3. River. Traced from shore to shore through the grids with rotational noise, before the streets. It is one smoothed center line (`water.riverCentre`), and its channel, bank roads and water are all offsets of that line, so the river is the same width all the way along. A river that meets the shore at a slant, runs along it, doubles back on itself, or cuts off less than 8% of the island is rejected and generated again (`suits`).

4. Roads. Main, major and minor roads are streamlines of the field, spaced by `dsep` and `dtest` as in MapGenerator. The first main road runs through the middle of town, and half the cities have a second one across it. In a city with a circus the two cross in the middle of it. Up to three in ten also get an avenue cut straight across the grids from there to the shore (`grandAvenue`), if there is a good line for one. Side streets treat the ring road as an existing streamline, so there's no strip too thin to build on beside it. Every bend is rounded into an arc (`filletPolyline`, up to 80 m for main roads and 35 m for minor ones). A streamline that loops back on itself is closed with a straight line before rounding (`closeLoop`).

5. Cleanup (`road-network.js`). Streets are clipped to the ring road, which closes off the outer blocks. Small loops in the middle of a radial pattern become circuses: round streets at least 40 m across with a garden in the middle (`circuses`). Then:

   - `cleanNetwork` trims overshoots, removes stretches that run too close alongside another road, cuts back ends that join at a shallow angle, and joins or removes dead ends.
   - `spreadJunctions` fixes streets that stop on the same road a few meters apart.
   - `pruneNetwork` removes dead-end chains and small disconnected pieces.
   - `joinCorners` joins or rounds two roads that meet end to end at an angle, and `easeKinks` smooths sharp kinks between junctions.
   - `infillStreets` (`infill.js`) adds a street through any block that is much wider than the normal spacing.
   - `mendEnds` reconnects the rare end those steps leave a few meters short of the street it met. It only runs when the finished graph has a loose end.

   The result is one connected network.

6. Street profiles (`road-hierarchy.js`). Every road gets a profile. The longest avenues through the middle of town become boulevards until the city has 2.7 km of them. The ring road is a parkway. About one side street in ten becomes a collector, picked from the longest side streets that are far from any avenue. The other side streets depend on their district. The rank decides who gives way at junctions, and the road markings follow the profile.

   | Profile | Rank | Where | Width | Lanes |
   | --- | ---: | --- | ---: | --- |
   | Boulevard | 4 | main roads, promoted avenues | 23 m | two each way, planted median with trees and lamps |
   | Parkway | 4 | ring road | 21 m | two each way, grass median |
   | Avenue | 3 | major | 17 m | two each way, double center line |
   | Riverbank | 3 | bank roads | 15 m | one each way, double center line, edge lines |
   | Collector | 2 | long side streets between the avenues | 13.4 m (16.2 m with bays) | one each way, dashed center line |
   | Parking street | 1 | garden quarter, warehouses, Midtown, Downtown | 14.6 m | one each way, parking bays both sides |
   | Side street | 1 | market and civic quarters | 12 m | one each way |
   | Lane | 0 | old town | 9.4 m | one each way |
   | Park walk | | parks | 7.2 m | |

   Width is the carriageway, curb to curb. Pavements are 4.7 m and waterside promenades 6.5 m. Lanes are sized for cars about 1.6 m wide: a little over 4 m where there are two each way. Parking bays are 2.2 by 5.6 m. The network, the shore and the lots are laid out for carriageways half a meter wider each side than the ones drawn (`RESERVE`), which is what the roads were before each gave a meter to its pavements. Changing a carriageway's width therefore moves curbs and paint only, as long as its reserve stays the same.

7. Shore (`shore.js`). The shore is the outer edge of the promenade outside the ring road. Land is everything inside it minus the river's channel. Sharp points of land and tiny slivers of land or water are removed. The sea and river are everything that isn't land. These are polygon booleans in whole millimeters (`booleans.js`, using [Clipper](https://www.angusj.com/delphi/clipper.php)), so land, river and sea fit together exactly.

8. Parks (`park-paths.js`). One big park (around 110,000 m²) is chosen before the minor roads are traced, so they stop at its edge. It is never in the middle of downtown. It gets gates on its streets, a loop walk just inside its edge, and walks from each gate to a round plaza in the middle, or around a pond in a big park. The walks connect to the streets and can be driven on. Seven smaller squares are picked from the finished blocks, spread well apart, and each circus has a garden in the middle.

9. Blocks. The faces of the cleaned-up road graph. Each edge is set back by the width of its road to give the curb line, and by its road's reserve and the rest of the pavement for the inner edge. Sharp corners are cut off as small plazas (`chamferAcute`).

10. Lots (`lots.js`). Each block gets a strip of lots one plot deep around its edge, all facing the street, with a shared yard behind. Corner lots wrap around their corners. Each lot edge is marked `street`, `side` or `rear`. Each district has its own lot sizes (`LOT_STYLES` in `src/world/city.js`): narrow and deep in the old town, wide in the warehouse district and downtown. Blocks too thin for a strip are cut across instead. Where a curb would overlap a carriageway, the carriageway is cut out of the block. Lots that come closer to a road than its pavement are dropped.

## World (`src/world/`)

`city.js` builds the surfaces the game uses once, so the renderer, the tires and the street furniture all agree:

- Land, sea and river from the shore, a 4 m water mask for the tires, and the quay walls between them.
- Curbs: each block's pavement edge, with its corners rounded to 5.5 m.
- Promenades along the waterfront roads and outside the ring road, cut wherever another road crosses. Bare land left over is paved as waterfront, or becomes road if it's next to a road.
- Each big park's curb.
- A spatial index of all of these, so `surfaceAt(s, u)` in `city-route.js` returns `pavement`, `median`, `road` or `water`.
- The districts. The HUD calls the waterfront Harbor or Riverfront, except in Downtown.

`nav-graph.js` turns the road graph into edges between junctions for traffic, autodrive, the taxi and the map route. Junctions less than 5 m apart are merged.

`junction-geometry.js` works out where each road leaves a junction. The crosswalk starts there, the stop line and sign or signal stand behind it, and road markings stop short of it. A street shorter than 24 m between two junctions is treated as part of one bigger junction.

Junction controls follow the street hierarchy (`junctionControls` in `city-junctions.js`). Traffic lights are used where two main roads cross, where a collector crosses a main road, and where two collectors cross in Downtown or Midtown. Approaches 14 m or wider get lights on a mast arm. Otherwise the higher-ranked road has right of way and the others stop or give way. Where only local streets meet, it depends on the district: no markings in the old town, give-way signs in the garden quarter, stop signs in the warehouse district, and all-way stops downtown and in the market and civic quarters. Crosswalks are painted at every signal and stop line (`cityCrosswalks`).

`lane-paths.js` connects lanes through a junction with a circular arc, as wide as the junction allows while keeping clear of the curb. Cars pick their next turn when they enter a street and slow down to take each turn at about 2.8 m/s² of sideways acceleration. Autodrive follows the same curves.

`city-junctions.js` also decides who can go through a junction. Before crossing the stop line, a car claims its path through the junction and holds it until it's through. A claim is refused if it comes within a car's width of someone else's, so cars never cross paths inside a junction. On a green light or a main road, cars can claim about 2.5 seconds early. Give-way signs slow cars to walking pace, stop signs make them stop first, and at an all-way stop the car that has waited longest goes first. Cars give way to anyone with right of way who is less than 4.5 seconds from their line, and nobody enters a junction if the exit is backed up. The player's car always gets the junction it's in or heading into. Traffic and autodrive share the same claims.

`city-medians.js` lays out the raised medians on the boulevards and parkway. `city-parks.js` lays out each park's plaza or pond and gives each square a design: a botanical garden with a glasshouse, a market square with stalls, a clocktower, a sculpture garden, or a fountain with cafe tables. No design is used more than twice. A square too narrow for a circle becomes a linear garden with one walk down the middle. The pieces are in `city-monuments.js`.

`city-streets.js` builds the static layer: roads, markings, medians, parking bays, crosswalks, stop lines, pavements, curbs, parks, squares, promenades, water, quay walls and bridges. Bridges get a raised footway outside each curb, so the road is as wide on a bridge as off it. Blocks too small for any lot become planted islands (`city-islands.js`). `street-furniture.js` places all of the street furniture once, in a list of passes, one kind of object after another: signals, signs, lamps, street trees, bus shelters, bins, parked cars, car parks behind offices and warehouses (`city-yards.js`), railings, benches, and a sign at each destination's entrance. Fire hydrants, utility boxes, post boxes, bike racks and news stands go along the curbs last, so they never move anything else. Each district plants its streets differently, and the parks and garden quarter yards have stands of conifers. The roads get drain gratings along the gutters, manhole covers and the odd patch of mended asphalt. The yards behind the houses are planned one block at a time (`city-yard-plans.js`, `city-yard-models.js`): back gardens divided where the lots meet, a paved court round a planted bed, workshops, allotments, an orchard, a pond, a pitch, or goods stacked behind the warehouses, by district and by the yard's shape. Neighboring yards seldom have the same use, and a big yard is divided in two. Trees are sized to fit between the curb and the buildings and kept clear of lamps, signs and shelters. Props are rotated with the helpers in `city-layout-render.js` (`faceYaw`, `alongYaw`, `itemFrame`).

Surfaces are stacked at different heights so no two different surfaces share a plane and flicker: the bare ground 6 cm below the road, markings 12 and 14 mm above it, pavements 12 cm up, the ground inside blocks and parks a centimeter or two above that, and the yards 6.5 cm above the pavement. A yard's floor is cut into pieces that never overlap. Anything raised has solid sides.

`citydriver-world.js` streams the city in 160 m chunks as the car moves. Each chunk holds the buildings and furniture in it. Chunks outside the detail radius show a simpler distant version. `chunk-batches.js` turns a chunk's items into the few meshes it is drawn with.

## Buildings

Buildings follow their lots (`city-buildings.js`). The footprint is the lot stepped in from each edge: a small gap from the pavement, a party wall or garden gap at the sides depending on the district, and a yard behind. Each wall knows whether it faces the street, a neighbor or the yard. Shopfronts, doors and windows go on the street side, windows go on the yard side if there's room, and party walls are blank.

Odd-shaped lots are built as wings along each street: a fan-shaped lot keeps its front and leaves the rest as yard, a corner lot becomes an L shape, and a corner sharper than 70° gets a flat front instead of a point. In the garden quarter, a house on a wedge-shaped lot is a plain rectangle facing its street. Downtown and Midtown have a skyline of their own (`city-towers.js`). Each city has one to three summits among Downtown's lots, up to 27 stories, and Midtown steps up toward them. A tower stands on a base no more than two stories higher than the base next door, clear of its neighbors, with windows on every side. In the other districts, `city-relief.js` decides how high each lot stands from its position: heights rise and fall slowly across the city, buildings in a row stay within two floors of each other, some rows are built alike, and a few taller buildings stand out. Buildings stay low around a tall landmark. A street's curve is drawn in 2 m pieces, and a building on a bend keeps its windows and shopfront all the way round.

Each district has its own mix of roofs (`city-rooftops.js`, with the shapes in `city-roof-forms.js`). The old town is mostly tiled gables that follow bent street fronts, with some houses turning a stepped gable to the street. The garden quarter has hipped roofs, the civic quarter slate mansards with dormers, the market district a mix of gables and roof terraces, and the warehouse district sawtooth, vaulted, and ridge-lantern sheds with the odd mill chimney. L-shaped corner buildings slope in from every open wall. Buildings built as a group share a kind of roof, and a few street corners have a turret. Flat roofs have one large piece that shows at every distance: a stair head, a lift house, skylights, a water tank, or a planted terrace. Chimney pots, plant, and other small parts are added close up.

Business signs come from one painted sheet (`sign-sheet.webp`, listed in `city-sign-sheet.js`), and each design says what it can be used for. How a sign is put up depends on the building (`city-building-signs.js`). A shop has its name on the fascia, and a squarish sign also hangs from a bracket at the end of the shop. Shop windows get the odd sticker or neon sign, and an empty shop gets a letting board and a poster. A business upstairs has a sign sticking out from the wall between the first-floor windows. An office has its name on the canopy over its door, and a tall one has it again on a frame on the roof. A warehouse has its trade over the loading door, and now and then a tall block of flats has its name on the roof. Signs are dealt around each block for each use, so no two shops on the same block share a name. Landmarks keep their own drawn boards.

A party wall that stands well above the building next door is sometimes painted with an advert from the sign sheet or a low-poly mural. Some of the older brick buildings and lofts have a fire escape down the front. Shop windows show the shop inside by day, and light up at night along with office lobbies.

The yard behind the houses gets a use that suits its size and district (`city-yard-plans.js`): walled gardens, an orchard, allotments, a paved court, a row of workshops, a pond, a playing field, a car park, or stacked goods in the warehouse district. Neighboring yards rarely have the same one.

A lot with no room for a building becomes a garden. Where buildings are set back behind gardens, a path runs from the pavement to each door, and a hedge (a low stone wall in the civic quarter) runs along the pavement.

## Destinations

The places passengers ask for (`city-exploration.js`) are the parks, the squares and almost fifty venues. Every venue type appears somewhere in every city, spread out evenly, and no type is used more than twice. Venues go where their district suits them: a hotel or cinema in Midtown, a depot by the warehouses, an observatory in the garden quarter. The big ones (museum, station, hospital, library, baths, market hall, tram depot, sports club, observatory) get their own block, and City Hall gets the best block closest to downtown. Smaller ones (cinema, jazz club, hotel, fire station, post office, diner) take a lot on an ordinary street.

Each one is a landmark (`city-landmarks.js`), such as a civic hall with a portico and dome, a hotel tower, a vaulted station, a cinema with a lit marquee, a fire station with an engine out front, or a diner with a giant donut. The building faces the busiest street along its block or lot (`landmark-site.js`) and is set back behind a forecourt. Its grounds hold what the place is known for (`landmark-grounds.js`): platforms and a train at a station, a tram on the depot's siding, market stalls, fountains either side of City Hall, a reading garden at the library, pools at the baths. Stations, depots and markets are paved, and so is a venue on a lot in a district without front gardens. The drop-off is in the curbside lane of that street, along the middle half of the building's front.

Fifteen of the types are tall landmarks, there to be seen from far away: a church, a bell tower, a town gate, law courts, a college, an opera house, a power station, a gasholder, a dock clock tower, a water tower, a windmill, a pagoda, a lookout tower, a radio house, and a department store. They are placed after everything else (`tall-sites.js`), at least 460 m apart, in districts that suit them, and preferably at the end of a long street, on a corner, or by the water or a park. Each has three versions (`tall-old.js`, `tall-civic.js`, `tall-works.js`, `tall-gardens.js`, and `tall-modern.js`). A windmill's sails turn, and the time ball on one dock tower rises and drops (`city-movers.js`).

A square gets one of five designs: a botanical garden, a farmers market, a clocktower, a sculpture garden or a fountain square. The garden and the market look for a square in their own districts first. A fountain square is named for what's around it, so a Station Square has a station nearby and an Old Town Square is in the old town. A park's drop-off runs along its side of the street from its gate, and a square's starts at the end of one of its walks.

A place counts as found when you drive past it or drop a passenger there. That means within about 16 m of a venue's lot, or 26 m of a park, a square or a venue with a whole block, since those have streets all the way round.

## Checking a City

- `npm test` checks the road network, street profiles, parks, shore, lots, junctions, furniture, buildings, destinations and traffic. `TEST_WORLD_SEED=42 npm test` runs the tests on a different city.
- `tests/city-geometry.test.js` builds the meshes around the start and a bridge end, and checks for overlapping surfaces and for curbs or walls left standing in the road.
- `npm run city:svg -- <seed> city.svg` draws the city plan as an SVG.
- `npm run review:tour -- <seed>` takes screenshots around the city. `npm run review:city` takes many more, from the same poses each time, for comparing before and after a change.
- `npm run review:signs` saves every sign in the city by type.
- `npm run stats:world -- <seed>` builds the world in Node and reports what it draws.
