import assert from 'node:assert/strict';
import test from 'node:test';

import { addRecent, removeRecent } from '../ui/js/recent.js';

test('addRecent puts the newest file first', () => {
  assert.deepEqual(addRecent(['/a', '/b'], '/c'), ['/c', '/a', '/b']);
});

test('addRecent moves a known file to the front without duplicating it', () => {
  assert.deepEqual(addRecent(['/a', '/b', '/c'], '/c'), ['/c', '/a', '/b']);
});

test('addRecent keeps at most the limit, dropping the oldest', () => {
  const list = ['/1', '/2', '/3'];

  assert.deepEqual(addRecent(list, '/4', 3), ['/4', '/1', '/2']);
});

test('addRecent ignores an unsaved document (empty path)', () => {
  assert.deepEqual(addRecent(['/a'], ''), ['/a']);
});

test('removeRecent drops one path', () => {
  assert.deepEqual(removeRecent(['/a', '/b'], '/a'), ['/b']);
});
