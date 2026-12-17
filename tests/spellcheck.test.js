import assert from 'node:assert/strict';
import test from 'node:test';

import { MAX_MISSPELLINGS, findMisspellings } from '../ui/js/spellcheck.js';

const KNOWN = new Set(['a', 'quick', 'brown', 'fox']);
const dictionary = { check: (word) => KNOWN.has(word.toLowerCase()) };

test('reports the unknown words with their offsets', () => {
  const found = findMisspellings('A quikc brown foxx', dictionary);

  assert.deepEqual(found, [
    { word: 'quikc', start: 2, end: 7 },
    { word: 'foxx', start: 14, end: 18 },
  ]);
});

test('reports nothing for correct text', () => {
  assert.deepEqual(findMisspellings('a quick brown fox', dictionary), []);
});

test('leaves out code, links and the words that are ignored', () => {
  const text = '`wrongg` [fox](http://x.y/wrongg) Sheaf wrongg';
  const ignored = new Set(['sheaf']);

  assert.deepEqual(
    findMisspellings(text, dictionary, ignored).map((entry) => entry.word),
    ['wrongg'],
  );
});

test('looks each different word up only once', () => {
  let calls = 0;
  const counting = {
    check: () => {
      calls++;

      return false;
    },
  };

  findMisspellings('zzz zzz zzz yyy', counting);

  assert.equal(calls, 2);
});

test('stops at the limit', () => {
  const text = 'zz '.repeat(MAX_MISSPELLINGS + 50);
  const found = findMisspellings(text, { check: () => false });

  assert.equal(found.length, MAX_MISSPELLINGS);
});
