import test from 'node:test';
import assert from 'node:assert/strict';
import { readHintFlags, ToldHints } from '../src/hud-dom.js';

test('malformed hint saves can still record the next hint without interrupting play', () => {
  for (const saved of ['true', 'false', '42', '"shown"', '[]', 'null', '{broken']) {
    const flags = readHintFlags('hints', { getItem: () => saved });
    flags.stages = true;
    assert.deepEqual(flags, { stages: true }, saved);
  }
});

test('hint flags preserve earlier hints and tolerate missing or unavailable storage', () => {
  const flags = readHintFlags('hints', { getItem: key => key === 'hints' ? '{"roll":true}' : null });
  flags.loop = true;
  assert.deepEqual(flags, { roll: true, loop: true });
  assert.deepEqual(readHintFlags('hints'), {});
  assert.deepEqual(readHintFlags('hints', { getItem() { throw new Error('Storage unavailable'); } }), {});
});

test('what has been told once is remembered in the formats saved so far', () => {
  const kept = { flight: '{"roll":true}', jetpack: 'shown', mouse: 'known' };
  const storage = { getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } };
  const flight = new ToldHints('flight', storage);
  assert.equal(flight.has('roll'), true); assert.equal(flight.has('loop'), false);
  flight.tell('loop');
  assert.equal(kept.flight, '{"roll":true,"loop":true}');
  assert.equal(new ToldHints('jetpack', storage, 'shown').has(), true);
  assert.equal(new ToldHints('mouse', storage, 'known').has(), true);
  const siren = new ToldHints('siren', storage, 'shown');
  assert.equal(siren.has(), false);
  siren.tell();
  assert.equal(siren.has(), true); assert.equal(kept.siren, 'shown');
  // (with nowhere to keep it, told for the visit)
  const visit = new ToldHints('air', { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Blocked'); } });
  visit.tell('spin');
  assert.equal(visit.has('spin'), true);
});
