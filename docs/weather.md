# Time and Weather

The city has a clock and a sky. Any weather can happen at any hour, and the light is worked out from both.

## Time

A day lasts 24 minutes of driving. It runs slower around sunrise and sunset and faster at noon and at night. The clock stops when the game is paused.

| Hours | Part of the day | Minutes of driving |
| --- | --- | ---: |
| 4:45 AM to 7:45 AM | Dawn and sunrise | 3.8 |
| 7:45 AM to 4:30 PM | Day | 8.4 |
| 4:30 PM to 7 PM | Golden hour and sunset | 3.8 |
| 7 PM to 8:15 PM | Dusk | 1.8 |
| 8:15 PM to 4:45 AM | Night | 6.3 |

Each visit starts at 5:54 PM, a little under two minutes before sunset. If the clock is stopped, it starts at the hour it was stopped at.

The sun rises in the east, is highest in the south, and sets in the west. The moon rises before dusk, stays up all night, and has a different phase each night. The stars turn around the pole star. Clock towers around the city show the time.

## Weather

| Weather | Notes |
| --- | --- |
| Clear | A few clouds, with their shadows drifting over the streets |
| Cloudy | Broken cloud with the sun coming and going |
| Overcast | A closed sky and soft shadows |
| Fog | Mist lying in the streets, with towers standing above it |
| Sun showers | Rain with the sun out, and a rainbow when the sun is low enough |
| Rain | Wet streets, puddles, and car lights on |
| Thunderstorm | Heavy rain and lightning, with street lamps on by day |
| Snow | Snow settles on lawns, roofs, and pavements, then on the roads |

Weather comes in spells. A front brings cloud, then rain, sometimes thunder, and showers as it clears. Fog forms before dawn and burns off after sunrise. Thunderstorms are most likely late in the day. Each change takes about 40 seconds and happens in order: the clouds build, the light fades, and then the rain starts. Streets stay wet for a minute or two after rain, and snow takes a few minutes to melt.

## Settings

The Time and Weather panel is on the Drive page of the pause menu.

- **Time of day** sets the hour. The city shows behind the menu while the slider moves.
- **Day length** is 24 minutes, 48 minutes, 2 hours, or Stopped.
- **Weather** is Auto or one of the weathers above. On Auto, a line under it says what is coming next.

Weather and Day length are saved, and so is Time of day while Day length is Stopped. Otherwise each visit starts at 5:54 PM.

Puddles, patchy snow, cloud shadows, and reflections of buildings require High or Balanced graphics, or High on a phone or tablet. After changing the graphics level, reload the page to add or remove them. A headset's own browser never shows them.

### Effects

Effects, in the Graphics settings on the Settings page, controls two things:

- **Reflections.** Wet streets mirror the cars, trees, buildings, and signs around them, and the river and the sea mirror the city and its boats. Puddles are sharp, and a film of water is drawn out and soft.
- **Light in the air.** In rain, snow, and mist, street lamps stand over cones of light and headlights throw beams. In a morning mist the sun shines between the buildings, and low banks of mist drift along the streets.

| Setting | Result |
| --- | --- |
| Off | Neither |
| Light | Both, at a quarter of the detail |
| Full | Both |
| Auto | Full with a dedicated graphics card and soft shading, Light on other computers at High, Off on phones and tablets |

Reflections show only what is on the screen. The rest of the street mirrors the sky and a plain housefront, as it does with Effects off. They also require the detailed ground described above. Overhead views and headsets have no effects.

In a headset, the pause menu has Time of day, which steps through eight hours, and Weather.

With reduced motion turned on, lightning does not flash, street lamps come on without a flicker, stars do not twinkle, and mist does not drift.

## Code

| File | Contents |
| --- | --- |
| `src/world/city-time.js` | The clock, and where the sun, moon, and stars are |
| `src/world/city-atmosphere.js` | The colors and strength of the light by the height of the sun |
| `src/world/city-weather.js` | The weathers, the forecast, and the state everything else is drawn from |
| `src/sky-clouds.js` | The sky, clouds, stars, moon, rainbow, and lightning |
| `src/player-fog.js` | Haze and ground mist |
| `src/surface/` | Snow, wet ground, reflections, cloud shadows, and lamp light on the city's materials |
| `src/effects/` | Reflections of the city, and light in rain, snow, and mist |
| `src/night-lighting.js` | Street lamps, shop windows, car lights, and their reflections |
