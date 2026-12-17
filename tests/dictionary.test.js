import assert from 'node:assert/strict';
import test from 'node:test';

import { Dictionary } from '../ui/js/dictionary.js';

const AFF = `SET UTF-8
TRY esianrtolcdugmphbyfvkwz'
ICONV 1
ICONV ’ '
NOSUGGEST !
ONLYINCOMPOUND c

REP 2
REP ph f
REP alot a_lot

PFX U Y 1
PFX U   0     un         .

SFX D Y 2
SFX D   0     d          e
SFX D   0     ed         [^e]

SFX S Y 4
SFX S   y     ies        [^aeiou]y
SFX S   0     s          [aeiou]y
SFX S   0     es         [sxzh]
SFX S   0     s          [^sxzhy]
`;

const DIC = `14
cat/S
love/UDS
walk/UDS
carry/S
box/S
London
colour
the
a
lot
rude/!
phone
3rd/c
don't
`;

const dictionary = new Dictionary(AFF, DIC);

test('knows the words in the dictionary', () => {
  for (const word of ['cat', 'the', 'colour', 'London', "don't"]) {
    assert.equal(dictionary.check(word), true, word);
  }
});

test('expands suffixes by their conditions', () => {
  for (const word of ['cats', 'loved', 'walked', 'walks', 'boxes', 'carries']) {
    assert.equal(dictionary.check(word), true, word);
  }

  for (const word of ['carrys', 'loveed', 'catses']) {
    assert.equal(dictionary.check(word), false, word);
  }
});

test('expands prefixes, alone and with a suffix', () => {
  assert.equal(dictionary.check('unwalk'), true);
  assert.equal(dictionary.check('unwalked'), true);
  assert.equal(dictionary.check('unloved'), true);
  assert.equal(dictionary.check('uncat'), false);
});

test('rejects unknown words', () => {
  assert.equal(dictionary.check('color'), false);
  assert.equal(dictionary.check('teh'), false);
});

test('handles capital letters', () => {
  assert.equal(dictionary.check('Colour'), true);
  assert.equal(dictionary.check('COLOUR'), true);
  assert.equal(dictionary.check('LONDON'), true);
  assert.equal(dictionary.check('london'), false);
  assert.equal(dictionary.check('cOLOUR'), false);
});

test('treats a curly apostrophe like a straight one', () => {
  assert.equal(dictionary.check('don’t'), true);
});

test('leaves out words that only work inside compounds', () => {
  assert.equal(dictionary.check('3rd'), false);
});

test('a word added to the session list is accepted in any case', () => {
  assert.equal(dictionary.check('Sheaf'), false);

  dictionary.addWord('Sheaf');

  assert.equal(dictionary.check('Sheaf'), true);
  assert.equal(dictionary.check('sheaf'), true);
  assert.equal(dictionary.check('SHEAF'), true);
});

test('suggests words one edit away', () => {
  assert.ok(dictionary.suggest('colur').includes('colour'));
  assert.ok(dictionary.suggest('cta').includes('cat'));
  assert.equal(dictionary.suggest('teh')[0], 'the');
});

test('suggests from the replacement table, including two words', () => {
  assert.ok(dictionary.suggest('fone').includes('phone'));
  assert.ok(dictionary.suggest('alot').includes('a lot'));
});

test('suggestions follow the capitals of the word', () => {
  assert.equal(dictionary.suggest('Teh')[0], 'The');
  assert.equal(dictionary.suggest('TEH')[0], 'THE');
  assert.ok(dictionary.suggest('londn').includes('London'));
});

test('never suggests words marked as unsuitable', () => {
  assert.ok(dictionary.check('rude'));
  assert.equal(dictionary.suggest('rud').includes('rude'), false);
});

test('gives no more suggestions than asked for', () => {
  assert.ok(dictionary.suggest('ca', 2).length <= 2);
});

test('reads the bundled-style files with comments and blank lines', () => {
  const small = new Dictionary('# comment\nSET UTF-8\n', '2\n\nfine # note\nok\n');

  assert.equal(small.check('fine'), true);
  assert.equal(small.check('ok'), true);
});

test('refuses a dictionary with a flag format it cannot read', () => {
  assert.throws(() => new Dictionary('FLAG long\n', '0\n'), /unsupported/);
});
