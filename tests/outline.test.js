import assert from 'node:assert/strict';
import test from 'node:test';

import { currentHeading, extractHeadings } from '../ui/js/outline.js';

test('extractHeadings finds levels, text and lines', () => {
  const text = '# One\n\ntext\n\n## Two ##\n### **Three** and `code`\n';

  assert.deepEqual(extractHeadings(text), [
    { level: 1, text: 'One', line: 1 },
    { level: 2, text: 'Two', line: 5 },
    { level: 3, text: 'Three and code', line: 6 },
  ]);
});

test('extractHeadings ignores code fences and front matter', () => {
  const text = [
    '---', 'title: x', '# not a heading', '---',
    '# Real',
    '```', '# in code', '```',
    '~~~', '## also code', '~~~',
    '## After',
  ].join('\n');

  assert.deepEqual(
    extractHeadings(text).map((heading) => heading.text),
    ['Real', 'After'],
  );
});

test('extractHeadings reads underlined (setext) headings', () => {
  const text = 'Title\n=====\n\nSub\n---\n\n- item\n---\n';
  const headings = extractHeadings(text);

  assert.deepEqual(headings, [
    { level: 1, text: 'Title', line: 1 },
    { level: 2, text: 'Sub', line: 4 },
  ]);
});

test('extractHeadings needs a space after the hashes', () => {
  assert.deepEqual(extractHeadings('#tag\n####### seven\n'), []);
});

test('currentHeading is the last heading at or above the line', () => {
  const headings = [{ line: 3 }, { line: 10 }, { line: 20 }];

  assert.equal(currentHeading(headings, 1), -1);
  assert.equal(currentHeading(headings, 3), 0);
  assert.equal(currentHeading(headings, 19), 1);
  assert.equal(currentHeading(headings, 99), 2);
});
