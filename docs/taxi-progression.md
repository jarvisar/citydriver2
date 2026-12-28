# Taxi Progression and Balance

Taxi runs work like Crazy Taxi: a shift clock that fares add time to. The numbers are tuned for this game and aren't copied from Crazy Taxi.

## Fares

- A shift starts with its first fare. Taxi shift on the menus puts you in your cab where you are, with passengers waiting in rings around it, and the clock starts once someone is aboard. The task card says so at first, and again whenever the cab stands still. The pause menu has Free drive in place of Taxi shift, to go back to your own car. A cab the fleet owns has fares around it in free drive too, so stopping in a ring there starts a shift on the spot. So does a cab taken from the traffic, which comes by now and then. While you work as a cab, standing by or on a shift, the other cabs stay off the road. Test driving a cab you don't own shows none. End shift in the pause menu ends a shift early, with its results. Picking another mode there during a shift asks first, since that drops the shift without recording it.
- Passengers waiting for a ride are never navigation targets. Stop in any pickup ring to pick them up. The route only shows up after they get in. Dropping them off, missing the fare or ending the shift clears the navigation.
- Driving up to a ring shows where the passenger is going, who they are, the trip length and the fare.
- Boarding and drop-off need the cab to be stopped for 0.45 seconds.
- The drop-off zone is a stretch of the street in front of the destination, and the cab can stop anywhere within 8 m of it. A building's zone covers the middle half of its front. A park or square has no single door, so its zone runs along its side of the street, up to 40 m either way from the gate. Zones stop well short of junctions and never go onto a bridge. Fares are still measured to the entrance, so a long zone can save a few seconds.
- The timer pill shows the rating the rider would give now and how many seconds are left before it drops. In the last rating it counts down to the rider giving up.
- A drift tips each time its sparks change color: Drift ($2) at blue, Super drift ($4) at orange and Ultra drift ($7) at pink. It only counts while heading toward the drop-off.
- Coming into a pickup ring or drop-off zone at 12 m/s (27 mph) or more and drifting or handbraking to a stop in it is a Crazy stop, worth $5.
- A jump with a passenger aboard is a Crazy jump, as in Crazy Taxi: $3, or $6 for every second in the air if that's more, plus $6 for each full spin. It only counts while heading toward the drop-off. Spinning out on landing loses the combo, and a hard landing upsets a nervous rider. Going in the river puts the cab back at the start of its run up and costs 5 seconds, the same as a reset.
- A crash resets the stunt combo but keeps the tips already earned, and stunts don't score again for 0.8 seconds. Only a real hit counts as a crash, a bit like BallisticNG: nosing into a wall, a tree or the back of a car, or getting T-boned. Scraping along a wall or trading paint with traffic isn't a crash, but a drift that touches anything stops tipping.

## The Shift Clock

A shift starts at 100 seconds, from the first pickup, and holds at most 120. Boarding adds 8 seconds, plus 2 for each extra rider. Finishing a fare adds a rating bonus (Speedy +10, Normal +6, Slow +1), a second for every 30 m of its route, and up to 5 seconds for a Speedy streak. Riders who get out before the last stop of a group add 2 seconds for Speedy and 1 for Normal.

Time rewards shrink by 8% for every minute of the shift, down to 10%, so every shift ends. After about 11 minutes a fare adds only a few seconds.

Short fares keep the clock going. Long fares and groups pay more money per minute but cost time. A bot that drives the street routes at a steady pace and takes the nearest fare gets these shift lengths:

| Route pace | Shift |
| --- | --- |
| 13 m/s | about 3.5 minutes |
| 16 m/s | about 4.5 minutes |
| 19 m/s | about 5 minutes |
| 22 m/s | about 8 minutes |
| 25 m/s | about 9 minutes |
| 28 m/s | about 10 minutes |
| 32 m/s | about 11 minutes |

If time runs out with riders aboard, the shift carries on until they have all got out or given up. Their fares still pay, but no more time is added. If time runs out with nobody aboard, the shift ends.

Group fares add their route time at the last stop. A group pays 20% more per meter than a single fare for each rider after the first (60% more for four), plus a group bonus, and stunt tips are multiplied by the number of riders. It pays nothing if a rider's clock runs out.

## Special Riders

Some single riders want something from the ride. Their ring badge has an icon, and the task card says what they want.

| Icon | Rider | Rule |
| --- | --- | --- |
| Bolt | In a hurry | 30% less time, and a Speedy arrival pays the fare twice instead of the usual early bonus |
| Star | Thrill seeker | Stunts tip double |
| Heart | Nervous | Pays half the fare again if the cab doesn't crash |

About two in five single riders are special. A rider in a hurry is satisfied by a Speedy arrival, a thrill seeker by at least one stunt tip, and a nervous rider by a ride with no crash.

## Hints

The first shifts show short hints in the task card: how to pick a fare, how to read the timer, how groups pay and how tips work. Each hint shows once and is saved under `citydriver-taxi-hints`.

## Group Routes

A group's stops are picked one at a time from the places near the previous stop. Candidates are ranked by distance plus penalties, in meters:

- 320 for a stop on the same street as the previous one
- 140 for a stop straight ahead
- 200 for a type of place the group is already visiting

The nearest stop still wins if it's the only option. Over about 200 sampled group fares, the penalties cut groups with every stop on one street from 15% to 4%, routes that go straight the whole way from 21% to 11%, and groups repeating a destination type from 16% to 6%.

## Shift Goals

Every shift picks three goals from a list of twelve: fares, riders, groups, Speedy arrivals, Speedy streak, combo, tips, near misses, Crazy stops, long rides, a full cab and satisfied special riders. The goals are seeded by the shift number, so a shift left before its end leaves the same goals for the next one.

Goal targets come in three tiers by driver rank. Rookie and Cabbie get tier one, Regular and Pro get tier two, and Veteran and above get tier three. The third goal is always one tier harder than the other two.

Completing a goal adds its bonus ($150 to $600) to the fleet balance. Bonuses don't count toward the run score, so licenses are still based on fare money only, but they do count toward the driver rank. Goals are shown in the pause menu under Shift goals, under the street map (not on touch screens or in small windows), as a popup when completed, and on the results screen.

## Career, Ranks and Records

The career saves lifetime shifts, fares, riders, groups, earnings, tips and goal bonuses under `citydriver-taxi-career`. Career earnings set the driver rank. Fares and goal bonuses count as they are paid, and so does money made anywhere else: free drive's stunt chains, the share of a demolition run's damage that's paid out, and new places and jump stars. The pause menu's header shows the rank, and the garage's livery row and the shift's results show how far it is to the next one. A promotion is judged from the start of the shift or run, and the results of either name it with the livery it unlocks.

| Rank | Career earnings |
| --- | ---: |
| Rookie | $0 |
| Cabbie | $2,000 |
| Regular | $6,000 |
| Pro | $15,000 |
| Veteran | $35,000 |
| Ace | $75,000 |
| City Legend | $150,000 |

Each rank unlocks a cab livery in the garage.

Records are kept for most fares in a shift, best combo, longest Speedy streak, most tips in a shift and longest shift. On the results screen, a tile turns gold when that shift beat the record. The first shift sets the records without marking them. The best cash score is saved separately with the license under `citydriver-taxi-best`.

## Tests

`npm test` covers the shift clock, overtime, special riders, drop-off zones, goal selection, goal completion, career totals, records, promotions, livery unlocks and group route penalties. `npm run test:fleet` tests the results screen, the garage's cabs and goal bonuses in the browser.
