import test from 'node:test';
import assert from 'node:assert/strict';

import { MAXIMUM_DELAY_MS, delayAfter } from '../ui/js/pacing.js';

const OPTIONS = { minimum: 120, factor: 4 };

test('cheap work keeps the minimum delay', () => {
  assert.equal(delayAfter(5, OPTIONS), 120);
  assert.equal(delayAfter(30, OPTIONS), 120);
});

test('the delay grows with the cost of the last run', () => {
  assert.equal(delayAfter(100, OPTIONS), 400);
  assert.equal(delayAfter(500, OPTIONS), 2000);
});

test('the delay never passes the maximum', () => {
  assert.equal(delayAfter(60000, OPTIONS), MAXIMUM_DELAY_MS);
  assert.equal(delayAfter(900, { ...OPTIONS, maximum: 1000 }), 1000);
});

test('an unknown cost gives the minimum', () => {
  assert.equal(delayAfter(undefined, OPTIONS), 120);
  assert.equal(delayAfter(NaN, OPTIONS), 120);
  assert.equal(delayAfter(-3, OPTIONS), 120);
  assert.equal(delayAfter(0, OPTIONS), 120);
});
