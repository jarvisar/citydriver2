import test from 'node:test';
import assert from 'node:assert/strict';
import { StickLook, flyingStick, lookStick, roundStick } from '../src/stick-look.js';

test('the right stick has a round dead zone, a fine middle and all its speed at the rim', () => {
  for (const angle of [0, .3, Math.PI / 4, 1.2, 2.4]) { const o = lookStick(Math.cos(angle) * .13, Math.sin(angle) * .13); assert.deepEqual([o.x, o.y], [0, 0]); }
  const at = push => lookStick(push, 0).x;
  assert.ok(at(.5) > .2 && at(.5) < .3, 'half way is a quarter of the speed'); assert.equal(at(.96), 1); assert.equal(at(1), 1);
  for (let push = .15; push < .94; push += .05) assert.ok(at(push + .05) > at(push));
  const diagonal = lookStick(.25, .25); assert.ok(diagonal.x > 0 && Math.abs(diagonal.x - diagonal.y) < 1e-12, 'a small diagonal is a diagonal');
  // (the left stick keeps its angle too, for walking)
  const walk = roundStick(-.25, -.5); assert.ok(Math.abs(walk.x / walk.y - .5) < 1e-12 && Math.hypot(walk.x, walk.y) > .45); assert.equal(roundStick(.08, .08).x, 0);
  assert.equal(lookStick(.9, .1).y, 0, 'a sweep keeps level'); assert.equal(lookStick(.1, -.9).x, 0);
});

test('a turn builds up in a moment, whatever the frame rate, and stops at once', () => {
  const turned = [30, 60, 144].map(fps => {
    const stick = new StickLook(); let yaw = 0, first = 0;
    for (let i = 0; i < fps; i++) { stick.update(1, 0, 1 / fps, y => { yaw += y; first ||= y * fps; }); }
    assert.ok(first < 2.6, 'not at full speed in its first frame'); let after = 0; stick.update(0, 0, 1 / fps, y => { after += y; });
    assert.equal(after, 0); assert.equal(stick.held, false);
    return yaw;
  });
  assert.ok(Math.max(...turned) - Math.min(...turned) < .08 && turned[1] > 3 && turned[1] < 3.5, turned.join());
});

test('the left stick flies too: back lifts a plane, forward tips a helicopter on, and steering across does neither', () => {
  const none = { climb: 0, descend: 0, forward: 0, brake: 0, left: 0, right: 0 };
  assert.ok(flyingStick(none, -1, true).climb === 1 && flyingStick(none, 1, true).descend === 1);
  assert.ok(flyingStick(none, 1).forward === 1 && flyingStick(none, -1).brake === 1);
  assert.equal(flyingStick(none, .25, true), none); assert.equal(flyingStick({ ...none, right: 1 }, -.5, true).climb, 0);
  assert.equal(flyingStick({ ...none, climb: 1 }, -.5, true).climb, 1, 'the shoulder button still climbs');
});
