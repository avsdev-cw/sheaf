import assert from 'node:assert/strict';
import test from 'node:test';

import { diffLines, summariseDiff } from '../ui/js/diff.js';

const cases = [
  {
    name: 'identical text',
    base: 'a\nb\nc',
    current: 'a\nb\nc',
    statuses: ['', '', ''],
    deletions: [],
  },
  {
    name: 'a line added in the middle',
    base: 'a\nc',
    current: 'a\nb\nc',
    statuses: ['', 'added', ''],
    deletions: [],
  },
  {
    name: 'a line modified',
    base: 'a\nb\nc',
    current: 'a\nB\nc',
    statuses: ['', 'modified', ''],
    deletions: [],
  },
  {
    name: 'a line deleted',
    base: 'a\nb\nc',
    current: 'a\nc',
    statuses: ['', ''],
    deletions: [1],
  },
  {
    name: 'lines deleted at the end',
    base: 'a\nb\nc',
    current: 'a',
    statuses: [''],
    deletions: [1],
  },
  {
    name: 'two lines replaced by three',
    base: 'a\nx\ny\nd',
    current: 'a\n1\n2\n3\nd',
    statuses: ['', 'modified', 'modified', 'added', ''],
    deletions: [],
  },
  {
    name: 'empty base (new file)',
    base: '',
    current: 'a\nb',
    statuses: ['modified', 'added'],
    deletions: [],
  },
  {
    name: 'separate changes',
    base: 'a\nb\nc\nd\ne\nf',
    current: 'a\nB\nc\nd\ne\nF\ng',
    statuses: ['', 'modified', '', '', '', 'modified', 'added'],
    deletions: [],
  },
];

for (const { name, base, current, statuses, deletions } of cases) {
  test(`diffLines: ${name}`, () => {
    const result = diffLines(base, current);

    assert.deepEqual(result.statuses, statuses);
    assert.deepEqual([...result.deletions], deletions);
  });
}

test('diffLines: handles large unrelated texts without hanging', () => {
  const base = Array.from({ length: 3000 }, (item, idx) => `old ${idx}`).join('\n');
  const current = Array.from({ length: 3000 }, (item, idx) => `new ${idx}`).join('\n');

  const result = diffLines(base, current);

  assert.equal(result.statuses.length, 3000);
});

test('summariseDiff counts each kind of change', () => {
  const result = diffLines('a\nb\nc\nd', 'a\nB\nc\nnew\nd');

  assert.deepEqual(summariseDiff(result), { added: 1, modified: 1, deleted: 0 });
});
