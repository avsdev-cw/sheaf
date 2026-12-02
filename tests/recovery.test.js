import assert from 'node:assert/strict';
import test from 'node:test';

import {
  makeSnapshot,
  parseSnapshot,
  planRecovery,
  recoveredLabel,
} from '../ui/js/recovery.js';

const TAB = {
  path: '/notes/a.md',
  name: 'a.md',
  modified: 1234,
  flavor: 'gfm',
  lineEnding: '\r\n',
  editor: { value: 'unsaved "text"\nline two' },
};

test('a snapshot survives the round trip', () => {
  const snapshot = parseSnapshot(makeSnapshot(TAB));

  assert.deepEqual(snapshot, {
    path: '/notes/a.md',
    name: 'a.md',
    modified: 1234,
    flavor: 'gfm',
    lineEnding: '\r\n',
    text: 'unsaved "text"\nline two',
  });
});

test('parseSnapshot refuses anything that is not a snapshot', () => {
  assert.equal(parseSnapshot('not json'), null);
  assert.equal(parseSnapshot('null'), null);
  assert.equal(parseSnapshot('{"version":99,"text":"x"}'), null);
  assert.equal(
    parseSnapshot('{"version":1,"text":5,"path":"","name":""}'),
    null,
  );
});

test('planRecovery puts text back only into an unchanged file', () => {
  const snapshot = parseSnapshot(makeSnapshot(TAB));
  const untitled = { ...snapshot, path: '' };

  assert.equal(planRecovery(untitled, null), 'untitled');
  assert.equal(planRecovery(snapshot, { modified: 1234 }), 'restore');
  assert.equal(planRecovery(snapshot, { modified: 5678 }), 'conflict');
  assert.equal(planRecovery(snapshot, null), 'missing');
});

test('recoveredLabel drops the extension and says so', () => {
  assert.equal(recoveredLabel({ name: 'plan.md' }), 'plan (recovered)');
  assert.equal(recoveredLabel({ name: 'Untitled 2' }), 'Untitled 2 (recovered)');
});
