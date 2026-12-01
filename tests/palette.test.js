import assert from 'node:assert/strict';
import test from 'node:test';

import {
  filterCommands,
  parseLineQuery,
  scoreMatch,
} from '../ui/js/palette.js';

const COMMANDS = [
  { label: 'Save as…' },
  { label: 'Save' },
  { label: 'Export to PDF…' },
  { label: 'Word wrap' },
];

test('scoreMatch needs the letters in order', () => {
  assert.notEqual(scoreMatch('Export to PDF', 'epdf'), null);
  assert.equal(scoreMatch('Export to PDF', 'pdfe'), null);
});

test('filterCommands ranks word starts and shorter labels first', () => {
  const labels = filterCommands(COMMANDS, 'save').map((c) => c.label);

  assert.deepEqual(labels, ['Save', 'Save as…']);
});

test('filterCommands matches across words', () => {
  const labels = filterCommands(COMMANDS, 'ww').map((c) => c.label);

  assert.deepEqual(labels, ['Word wrap']);
});

test('filterCommands returns everything for an empty query', () => {
  assert.equal(filterCommands(COMMANDS, '  ').length, COMMANDS.length);
});

test('parseLineQuery reads ":42" and tells commands apart', () => {
  assert.equal(parseLineQuery(':42'), 42);
  assert.equal(parseLineQuery(': 7'), 7);
  assert.equal(parseLineQuery(':'), 0);
  assert.equal(parseLineQuery('save'), null);
  assert.equal(parseLineQuery(':4x'), null);
});
