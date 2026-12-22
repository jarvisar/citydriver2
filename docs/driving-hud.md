# Driving HUD

The clock and earnings are at the top left. Camera, reset and pause buttons are at the top right. The task card is two lines: the stage, the rating timer and the money, then the destination with one extra after it. A green 3D arrow above the distance points to the destination from the current camera.

`src/hud.css` has the whole layout: what each panel is, then where it goes on a desktop, in a small window and on a touch screen.

## Layout

- With a mouse and keyboard, the drive keys are at the bottom left, the street map at the bottom right and the task card at the top center.
- On touch screens and in small windows, the street map is a square at the top left with the clock and money stacked beside it. It's always on, and tapping it opens the city map. The task card goes under them on an upright phone, and between the clock and the buttons on its side.
- On touch screens nothing sits in the lower left. That side is for the steering thumb, and a map there used to swallow touches meant for the stick. The stick rests in that corner, faint, and jumps to wherever the thumb lands. Until the car first drives off, a caption over it says what it does. Touches go through the caption.
- Boost and Drift are round buttons on the arc the right thumb swings through, with Boost higher and further right. A thumb between them presses both and can slide from one to the other. Dragging off both turns the camera, and the button stays held.
- Get out sits above Boost, clear of the two buttons that are held. On foot next to a car it turns into a wider, lit Get in button with the car's name. During a run the speed takes that spot.
- In the helicopter and the plane, Climb takes the upper button and Descend the lower one.
- The ring around Boost shows how much is left in a run. The ring around Drift takes the sparks' color and fills toward the next stage, then runs down with the boost. On a desktop both are bars inside the buttons.
- On phones the top right only has round view and pause buttons. Reset appears under them once the car has been still for 3 seconds, when it might be stuck, so it never moves the other two. It puts the car back on the road (in a run that costs 5 seconds). The camera buttons (zoom out, recenter, zoom in) only show on tablets.
- Swap sides and Button size (Controls in the pause menu) mirror the touch layout and scale the buttons.
- In free drive the district card (district and fleet balance, with the heading on larger screens) only shows for a few seconds when a drive starts, when you drive into another district and when the balance changes. The new name has to hold for a second and a half first, and a district shown in the last 30 seconds isn't shown again, because along the water the name flips between Harbor or Riverfront and the district behind it.
- The street map can be turned off with N, its arrow button on a desktop, or Street map under Settings in the pause menu. The choice is saved.
- Free drive uses the same task card, but only while it has something to say: a stunt chain (its multiplier, the pot and the last stunt, with the wait for the next one draining along the top), a fare by your cab (as a shift's pickup preview, with no clock) or a one-off tip. Otherwise the view stays clear. Free drive's toasts go on the card's second line while it's up, as a run's do.
- The extra on the task card's second line depends on the state: the riders, band and distance of a nearby fare (or a special rider's rule), the next stop of a group, the special rule during a fare, and in demolition the contract's progress or how many more hits the next multiplier needs. Hints, arrival prompts and toasts take its place while they show, and an arrival prompt keeps its words even if the destination has to be cut short. Keep hints under about 35 characters so they fit on a phone.
- Players choose a fare by stopping at any passenger ring. Driving up to a ring at under 15 m/s previews the fare in the task card. Any faster and the card would change with every ring on the street. Until the passenger has boarded, there is no route or arrow.
- The timer pill shows the current rating and the seconds until it drops, for example `Speedy 12s`. It is separate from the shift clock, which reads LAST RIDE once time has run out with riders aboard.
- The distance counts down to the near end of the drop-off zone and says Here anywhere inside it. The map shows the zone as a gold band along the street.
- Brake and boarding prompts show on arrival, with a progress bar while stopping. Screen reader announcements are made when the state changes, not on every countdown tick.
- Boarding doesn't show an extra "drive to drop-off" message.
- With a mouse and keyboard, Boost shows a hold hint and Drift a hold-and-steer hint (tap-and-steer with Tap to drift on).

On phones the task card uses 12px for the first line, 16px for the destination and 12px for the extra. Touch targets are at least 44px, and Boost and Drift are 84px (76px on the smallest phones and 100px on tablets) before Button size scales them.

Buttons that a touch presses on release go through `pressOnRelease` in `touch-stick.js`, menus included. A browser makes no click for a tap while another finger is on the screen, so with `click` alone, Resume and Next shift did nothing until the steering thumb lifted.

## Pause Menu

The bar at the top has Resume and four tabs. LB and RB switch tabs on a controller, and the arrow keys do on a keyboard.

- **Drive:** the garage and city map tiles, the other modes and this drive's options. In a run the goals or contracts and End shift or End run come first. Picking another mode in a run asks first, since it drops the run without recording it.
- **Places:** the places and jumps found so far.
- **Controls:** what each key, button or touch does on the device in use, and the options for them.
- **Settings:** display, camera, graphics and sound. Settings on the main menu opens this tab alone.

The garage tile shows the current car, the next one to buy and how far off it is. It used to be a plain row among the switches, where most players missed it.

Use the shared [UI theme](ui-style.md). Keep the safe-area spacing, controller support and reduced-motion support, and keep the HUD hidden behind dialogs.

## Compass

The compass is a single low-poly mesh with baked face colors and no textures or shadows. Its canvas is at most 104 × 104 pixels and only redraws when the bearing changes. It clears when the fare ends and works in the chase, first-person and overhead cameras.

## Tests

With the dev server running:

```sh
node scripts/hud-test.mjs
```

The HUD test runs at 320×568, 390×844, 568×320, 667×375, 844×390, 768×1024 and 1440×960. It checks for overlap, screen bounds, touch target sizes, a clear steering side, each button size and swapped sides, the street map on and off, pickups and drop-offs, urgent deadlines, no navigation before boarding, empty boost, large earnings, safe areas, pause and free drive. Screenshots and reports go to `.artifacts/hud/`.

`npm run test:touch-controls` and `npm run test:touch-camera` drive the game with real browser touches: the stick, changing thumbs, taps with a thumb still down, sliding between buttons, looking and pinching. They start their own server.

These tests emulate touch in the browser, so the game still needs testing on real phones.
