# Audio

Sound is off at first. Turn it on from the pause menu. The game remembers the setting for next time. The title screen is always silent. Sound starts when you start a taxi run or free drive.

The Audio settings panel has volume sliders for master, engine, tires and wind, environment, traffic and game cues. There are three presets: Balanced, Scenic and Night drive. The Soften loud sounds switch adds compression. Settings are saved locally.

All sounds are generated with the Web Audio API. There are no audio files.

- The engine follows the car's speed and load through an automatic gearbox. Each car has its own engine sound. Sporty cars crackle when you lift off the throttle.
- The helicopter has no gears. Its turbine follows the rotor as it speeds up, and the blades beat about 17 times a second.
- The plane has no gears either. Its engine follows the throttle rather than the speed, and the propeller beats up to 38 times a second.
- Boost, crashes, curbs and bridge joints each have their own sound.
- In the fire engine and the ambulance, holding Boost sounds the siren: a rising and falling wail for the fire engine and a two-tone siren for the ambulance.
- A drift crackles and chimes each time its sparks change color, a step higher each time. Letting go fires the drift boost with a rush of air and a thump, bigger for each color.
- On foot, footsteps click on pavements, sound duller on the road and knock on bridge decks. They splash on wet streets and crunch in snow, and a landing thuds harder the further you fell. Pigeons flutter when they take off.
- Traffic is panned in stereo. Cars idle quietly and get louder as they pull away. A driver you hit or hold up will sound the horn.
- The city sounds different from place to place. Downtown is busier. Parks have birds by day and crickets at night. The harbor has gulls and lapping water.
- Rain, storms, fog, and snow change the sound. Wind rises with the weather, a foghorn sounds from the harbor in fog, and thunder follows its lightning sooner and louder the closer the strike.
- Birds are loudest around sunrise, and crickets come out after dark. In first person view the cabin muffles the outside.
- Taxi runs have short cues for pickups, drop-offs, fares and the last ten seconds of the shift. Finding a landmark also plays a cue.

Audio fades out and suspends when the game is paused or loses focus.

The code is in [src/audio.js](../src/audio.js) and [src/audio/](../src/audio/). Tests run with `npm test`.
