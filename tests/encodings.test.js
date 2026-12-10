import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ENCODINGS,
  encodingLabel,
  isEncoding,
  toEncoding,
  unmappableCharacter,
} from '../ui/js/encodings.js';

test('knows the supported encodings', () => {
  assert.equal(isEncoding('utf-8'), true);
  assert.equal(isEncoding('windows-1252'), true);
  assert.equal(isEncoding('shift-jis'), false);
  assert.equal(ENCODINGS.length, 6);
});

test('falls back to UTF-8 for anything unknown', () => {
  assert.equal(toEncoding('iso-8859-1'), 'iso-8859-1');
  assert.equal(toEncoding('klingon'), 'utf-8');
  assert.equal(toEncoding(undefined), 'utf-8');
});

test('has a label for every encoding', () => {
  for (const { id, label } of ENCODINGS) {
    assert.equal(encodingLabel(id), label);
  }

  assert.equal(encodingLabel('nonsense'), 'UTF-8');
});

test('recognises an unmappable character error', () => {
  assert.equal(unmappableCharacter('unmappable:€'), '€');
  assert.equal(unmappableCharacter('unmappable:😀 more'), '😀');
  assert.equal(unmappableCharacter(new Error('unmappable:€')), '€');
  assert.equal(unmappableCharacter('cannot write /x: denied'), null);
});
