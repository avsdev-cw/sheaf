import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_FIND_OPTIONS,
  describeMatches,
  findAll,
  nextMatchIndex,
  replaceAll,
  replacementFor,
} from '../ui/js/find.js';

const plain = DEFAULT_FIND_OPTIONS;
const regex = { ...DEFAULT_FIND_OPTIONS, useRegex: true };

/** The matched strings, which are easier to read in a failure than offsets. */
function found(text, query, options = plain) {
  return findAll(text, query, options).matches.map((m) => text.slice(m.start, m.end));
}

// ---------- findAll ----------

const findCases = [
  ['plain text, case-insensitive', 'Cat cat CAT', 'cat', plain, ['Cat', 'cat', 'CAT']],
  [
    'match case',
    'Cat cat CAT',
    'cat',
    { ...plain, matchCase: true },
    ['cat'],
  ],
  [
    'whole word',
    'cat concat cats cat.',
    'cat',
    { ...plain, wholeWord: true },
    ['cat', 'cat'],
  ],
  ['regex characters are literal in plain mode', 'a.b axb', 'a.b', plain, ['a.b']],
  ['regex mode', 'a.b axb', 'a.b', regex, ['a.b', 'axb']],
  [
    'whole word with unicode letters',
    'über Uber überall',
    'über',
    { ...plain, wholeWord: true },
    ['über'],
  ],
  ['regex across lines (multiline anchors)', 'one\ntwo\nthree', '^t\\w+', regex, ['two', 'three']],
  ['empty query', 'text', '', plain, []],
  ['empty matches are ignored', 'abc', 'x*', regex, []],
];

for (const [name, text, query, options, expected] of findCases) {
  test(`findAll: ${name}`, () => {
    assert.deepEqual(found(text, query, options), expected);
  });
}

test('findAll reports an invalid regular expression', () => {
  const result = findAll('text', '(unclosed', regex);

  assert.deepEqual(result.matches, []);
  assert.notEqual(result.error, '');
});

test('findAll stops at the limit', () => {
  const result = findAll('a'.repeat(50), 'a', plain, 10);

  assert.equal(result.matches.length, 10);
  assert.equal(result.isTruncated, true);
});

// ---------- Replacing ----------

const replaceCases = [
  ['plain', 'a cat, a Cat', 'cat', plain, 'dog', 'a dog, a dog', 2],
  ['plain: $ is literal', 'x', 'x', plain, '$&$1', '$&$1', 1],
  ['regex groups', 'john smith', '(\\w+) (\\w+)', regex, '$2, $1', 'smith, john', 1],
  ['regex: whole match and $$', 'price', 'price', regex, '[$&] $$5', '[price] $5', 1],
  ['regex: named group', 'ab', '(?<first>a)', regex, '<$<first>>', '<a>b', 1],
  ['regex: unknown group is kept', 'a', 'a', regex, '$7', '$7', 1],
  ['no matches', 'abc', 'zzz', plain, 'x', 'abc', 0],
];

for (const [name, text, query, options, template, expected, count] of replaceCases) {
  test(`replaceAll: ${name}`, () => {
    assert.deepEqual(replaceAll(text, query, options, template), {
      text: expected,
      count,
    });
  });
}

test('replacementFor expands groups for one match', () => {
  const text = 'a-1 b-2';
  const [, second] = findAll(text, '(\\w)-(\\d)', regex).matches;

  assert.equal(replacementFor(text, second, '(\\w)-(\\d)', regex, '$2$1'), '2b');
});

// ---------- Moving ----------

const matches = [
  { start: 5, end: 6 },
  { start: 10, end: 11 },
  { start: 20, end: 21 },
];

const moveCases = [
  ['forward from the start', 0, 1, 0],
  ['forward lands on a match at the caret', 10, 1, 1],
  ['forward after the last wraps to the first', 25, 1, 0],
  ['backward from the middle', 15, -1, 1],
  ['backward from the start wraps to the last', 0, -1, 2],
  ['backward does not return the match at the caret', 10, -1, 0],
];

for (const [name, offset, direction, expected] of moveCases) {
  test(`nextMatchIndex: ${name}`, () => {
    assert.equal(nextMatchIndex(matches, offset, direction), expected);
  });
}

test('nextMatchIndex is -1 with no matches', () => {
  assert.equal(nextMatchIndex([], 0, 1), -1);
});

// ---------- Describing ----------

test('describeMatches gives line, column and the line text', () => {
  const text = 'alpha\nbeta gamma\ndelta';
  const result = describeMatches(text, findAll(text, 'a', plain).matches);

  assert.deepEqual(
    result.map((item) => [item.line, item.column, item.lineText]),
    [
      [1, 1, 'alpha'],
      [1, 5, 'alpha'],
      [2, 4, 'beta gamma'],
      [2, 7, 'beta gamma'],
      [2, 10, 'beta gamma'],
      [3, 5, 'delta'],
    ],
  );
});
