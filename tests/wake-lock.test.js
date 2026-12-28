import test from 'node:test';
import assert from 'node:assert/strict';
import { WakeLock } from '../src/wake-lock.js';

const settle = () => new Promise(resolve => setTimeout(resolve));
function screen() {
  const locks = [];
  return { locks, held: () => locks.filter(lock => lock.held).length, async request() {
    const lock = Object.assign(new EventTarget(), { held: true, async release() { lock.held = false; lock.dispatchEvent(new Event('release')); } });
    locks.push(lock);
    return lock;
  } };
}

test('the screen stays on for a drive and is let go at a pause', async () => {
  const source = screen(), wake = new WakeLock(source);
  for (let frame = 0; frame < 3; frame++) wake.update(true);
  await settle();
  assert.equal(source.held(), 1); assert.equal(source.locks.length, 1);
  wake.update(false); await settle();
  assert.equal(source.held(), 0);
});

test('a drive paused before the lock arrives does not keep it', async () => {
  const source = screen(), wake = new WakeLock(source);
  wake.update(true); wake.update(false); await settle();
  assert.equal(source.held(), 0);
});

test('a lock the browser took back is asked for by the next drive', async () => {
  const source = screen(), wake = new WakeLock(source);
  wake.update(true); await settle();
  await source.locks[0].release();
  wake.update(false); wake.update(true); await settle();
  assert.equal(source.held(), 1); assert.equal(source.locks.length, 2);
});

test('a browser that has none, or refuses, changes nothing', async () => {
  new WakeLock(undefined).update(true);
  let asked = 0;
  const wake = new WakeLock({ async request() { asked++; throw new Error('low battery'); } });
  for (let frame = 0; frame < 3; frame++) { wake.update(true); await settle(); }
  assert.equal(asked, 1);
});
