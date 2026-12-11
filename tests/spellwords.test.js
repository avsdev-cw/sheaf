import assert from 'node:assert/strict';
import test from 'node:test';

import { findWords } from '../ui/js/spellwords.js';

/** Just the words, for short assertions. */
function words(text) {
  return findWords(text).map((entry) => entry.word);
}

test('finds plain words with their offsets', () => {
  const found = findWords('Hello, brave world');

  assert.deepEqual(found, [
    { word: 'Hello', start: 0, end: 5 },
    { word: 'brave', start: 7, end: 12 },
    { word: 'world', start: 13, end: 18 },
  ]);
});

test('keeps apostrophes inside words but not around them', () => {
  assert.deepEqual(words("don't 'quoted' it’s"), [
    "don't",
    'quoted',
    'it’s',
  ]);
});

test('splits on hyphens and punctuation', () => {
  assert.deepEqual(words('well-known (really)'), ['well', 'known', 'really']);
});

test('skips numbers, identifiers, acronyms and camelCase', () => {
  assert.deepEqual(words('3rd h2o snake_case NASA camelCase fine'), ['fine']);
});

test('still checks a capitalised or single-letter word', () => {
  assert.deepEqual(words('A Quick Test'), ['A', 'Quick', 'Test']);
});

test('skips inline code', () => {
  assert.deepEqual(words('use `wrongg` here and ``also wrongg`` too'), [
    'use',
    'here',
    'and',
    'too',
  ]);
});

test('skips fenced code blocks and checks the text around them', () => {
  const text = ['before', '```js', 'const wrongg = 1;', '```', 'after'].join(
    '\n',
  );

  assert.deepEqual(words(text), ['before', 'after']);
});

test('a tilde fence is closed only by a tilde fence', () => {
  const text = ['~~~', '```', 'wrongg', '~~~', 'after'].join('\n');

  assert.deepEqual(words(text), ['after']);
});

test('skips front matter at the top of the file only', () => {
  const text = ['---', 'title: wrongg', '---', 'body text'].join('\n');

  assert.deepEqual(words(text), ['body', 'text']);
  assert.deepEqual(words('intro\n---\nmore\n---\nend'), [
    'intro',
    'more',
    'end',
  ]);
});

test('skips link addresses but checks the link text', () => {
  const text = 'see [the guide](https://example.com/wrongg "Titel") now';

  assert.deepEqual(words(text), ['see', 'the', 'guide', 'now']);
});

test('skips bare addresses, emails and html', () => {
  const text = 'visit https://a.b/wrongg or www.wrongg.com mail me@wrongg.org <b>bold</b>';

  assert.deepEqual(words(text), ['visit', 'or', 'mail', 'bold']);
});

test('skips reference definitions, footnote ids and emoji shortcodes', () => {
  const text = ['[wrongg]: https://x.y/ "Titel"', 'note[^wrongg] :smile: ok'].join('\n');

  assert.deepEqual(words(text), ['note', 'ok']);
});

test('skips escapes and character references', () => {
  assert.deepEqual(words('a \\wrongg &amp; b'), ['a', 'wrongg', 'b']);
});

test('skips an indented code block but not a nested list', () => {
  const text = ['para', '', '    wrongg code', '', '- item', '', '    - nested'].join('\n');

  assert.deepEqual(words(text), ['para', 'item', 'nested']);
});

test('offsets still match the original text after blanking', () => {
  const text = 'a `code` word';

  for (const { word, start, end } of findWords(text)) {
    assert.equal(text.slice(start, end), word);
  }
});

test('works with accented letters, other scripts and astral characters', () => {
  const text = '\u{1F600} café город x';

  for (const { word, start, end } of findWords(text)) {
    assert.equal(text.slice(start, end), word);
  }

  assert.deepEqual(words(text), ['café', 'город', 'x']);
});
