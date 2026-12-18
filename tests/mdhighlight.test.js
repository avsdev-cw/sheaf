import assert from 'node:assert/strict';
import test from 'node:test';

import { highlightMarkdown } from '../ui/js/mdhighlight.js';

/** Strips tags and decodes entities, giving the text the editor would show. */
function visibleText(html) {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

const SAMPLE = [
  '---',
  'title: A "quoted" <title>',
  '---',
  '# Heading *with* `code` ##',
  'Setext',
  '======',
  '> quote **bold** and _it_',
  '> > nested [link](http://x.y "t") ![img](a.png)',
  '- item ~~gone~~ ==hi== ++new++',
  '  1. [ ] task <b>html</b> &amp; text',
  '| a | b |',
  '|:--|--:|',
  '| `x|y` | [^1] |',
  '[^1]: A note',
  '[ref]: http://example.com "Title"',
  '*[HTML]: Hyper Text',
  'Term',
  ':   Definition',
  '```js',
  'const x = "a" + 1; // done',
  '```',
  '~~~',
  'unterminated fence <>&',
  '',
  'tabs\tand   spaces   ',
  '\\*escaped\\* https://example.com/a?b=c&d=e',
].join('\n');

test('highlighting never changes the text of any line', () => {
  const lines = SAMPLE.split('\n');
  const result = highlightMarkdown(SAMPLE);

  assert.equal(result.length, lines.length);

  result.forEach((row, idx) => {
    assert.equal(visibleText(row.html), lines[idx], `line ${idx + 1}`);
  });
});

test('highlighting preserves text for odd and hostile input', () => {
  const inputs = [
    '*'.repeat(500),
    '[[[[[[[[(((((',
    '`'.repeat(99),
    '**a *b** c*',
    '_ _ _',
    '<<<>>>&&&',
    '| | | |',
    '#'.repeat(10),
    '> '.repeat(50),
  ];

  for (const input of inputs) {
    const [row] = highlightMarkdown(input);

    assert.equal(visibleText(row.html), input);
  }
});

const classCases = [
  ['heading', '## Title', 'line-heading line-h2'],
  ['rule', '---', 'line-rule'],
  ['quote', '> text', 'line-quote'],
  ['table row', '| a | b |', 'line-table'],
  ['plain text', 'just words', ''],
];

for (const [name, line, expected] of classCases) {
  test(`row class: ${name}`, () => {
    assert.equal(highlightMarkdown(line)[0].className, expected);
  });
}

test('lines inside a fence are marked as code and highlighted', () => {
  const rows = highlightMarkdown('```js\nconst x = 1;\n```\nafter');

  assert.deepEqual(
    rows.map((row) => row.className),
    ['line-code', 'line-code', 'line-code', ''],
  );
  assert.match(rows[1].html, /<span class="tok-k">const<\/span>/);
});

test('front matter is only recognised at the top of the document', () => {
  const top = highlightMarkdown('---\na: 1\n---\n# h');
  const lower = highlightMarkdown('text\n---\na: 1\n---');

  assert.equal(top[1].className, 'line-meta');
  assert.notEqual(lower[2].className, 'line-meta');
});

// ---------- Remembered lines ----------

test('highlighting the same text twice gives the same result', () => {
  const text = '# Title\n\nSome *text* with `code`.\n\n```js\nconst a = 1;\n```\n';

  assert.deepEqual(highlightMarkdown(text), highlightMarkdown(text));
});

test('an edited line is highlighted afresh and the others are kept', () => {
  const before = highlightMarkdown('# Title\n\nplain line\n\nlast');
  const after = highlightMarkdown('# Title\n\n**bold** line\n\nlast');

  assert.deepEqual(after[0], before[0]);
  assert.deepEqual(after[4], before[4]);
  assert.notDeepEqual(after[2], before[2]);
  assert.match(after[2].html, /bold/);
});

test('a line looks different inside a code fence than outside', () => {
  const outside = highlightMarkdown('# not a heading in code');
  const inside = highlightMarkdown('```\n# not a heading in code\n```');

  assert.equal(outside[0].className, 'line-heading line-h1');
  assert.equal(inside[1].className, 'line-code');
});

test('the same code line in two languages is kept apart', () => {
  const js = highlightMarkdown('```js\nconst a = 1;\n```');
  const plain = highlightMarkdown('```\nconst a = 1;\n```');

  assert.notEqual(js[1].html, plain[1].html);
});
