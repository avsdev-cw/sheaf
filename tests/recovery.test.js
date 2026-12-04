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
  encoding: 'windows-1252',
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
    encoding: 'windows-1252',
    text: 'unsaved "text"\nline two',
  });
});

test('an old snapshot without an encoding reads as UTF-8', () => {
  const json = '{"version":1,"path":"","name":"x","text":"t","lineEnding":"\\r"}';
  const snapshot = parseSnapshot(json);

  assert.equal(snapshot.encoding, 'utf-8');
  assert.equal(snapshot.lineEnding, '\r');
});

test('an unknown encoding or line ending falls back safely', () => {
  const json =
    '{"version":1,"path":"","name":"x","text":"t",' +
    '"lineEnding":"??","encoding":"klingon"}';
  const snapshot = parseSnapshot(json);

  assert.equal(snapshot.encoding, 'utf-8');
  assert.equal(snapshot.lineEnding, '\n');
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
