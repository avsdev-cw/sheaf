import assert from 'node:assert/strict';
import test from 'node:test';

import { applyFormat, setTaskState, wrapTypedKey } from '../ui/js/format.js';

/** Applies a command and returns the resulting text with `[` `]` marking the selection. */
function run(command, before) {
  const start = before.indexOf('[');
  const end = before.indexOf(']') - 1;
  const text = before.replace('[', '').replace(']', '');

  const edit = applyFormat(command, text, start, end);
  const after = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);

  return (
    `${after.slice(0, edit.selectStart)}[` +
    `${after.slice(edit.selectStart, edit.selectEnd)}]` +
    `${after.slice(edit.selectEnd)}`
  );
}

const cases = [
  // Inline wrapping
  ['bold wraps a selection', 'bold', 'a [word] b', 'a **[word]** b'],
  ['bold wraps the word at the caret', 'bold', 'a wo[]rd b', 'a **[word]** b'],
  ['bold inserts a placeholder', 'bold', 'a [] b', 'a **[bold text]** b'],
  ['bold removes surrounding markers', 'bold', 'a **[word]** b', 'a [word] b'],
  ['bold removes markers inside the selection', 'bold', 'a [**word**] b', 'a [word] b'],
  ['italic wraps a selection', 'italic', 'a [word] b', 'a *[word]* b'],
  ['italic does not unwrap bold', 'italic', 'a **[word]** b', 'a ***[word]*** b'],
  ['strike wraps a selection', 'strike', '[gone]', '~~[gone]~~'],
  ['code wraps a selection', 'code', 'run [ls]', 'run `[ls]`'],

  // Links
  ['link around a selection', 'link', 'see [docs] here', 'see [docs]([url]) here'],
  ['link from a selected URL', 'link', '[https://a.b]', '[[]](https://a.b)'],
  ['image around a selection', 'image', '[logo]', '![logo]([url])'],

  // Lines
  ['heading 1 on a line', 'h1', 'ti[]tle', '[# title]'],
  ['heading 2 replaces heading 1', 'h2', '[# title]', '[## title]'],
  ['heading toggles off', 'h2', '[## title]', '[title]'],
  ['bullet list over two lines', 'bullet', '[a\nb]', '[- a\n- b]'],
  ['bullet list toggles off', 'bullet', '[- a\n- b]', '[a\nb]'],
  ['numbered list', 'numbered', '[a\nb\nc]', '[1. a\n2. b\n3. c]'],
  ['numbered replaces bullets', 'numbered', '[- a\n- b]', '[1. a\n2. b]'],
  ['task list', 'task', '[a\nb]', '[- [ ] a\n- [ ] b]'],
  ['quote', 'quote', '[a\n\nb]', '[> a\n\n> b]'],
  ['quote toggles off', 'quote', '[> a\n> b]', '[a\nb]'],

  // Blocks
  ['rule after the current line', 'rule', 'a[]\nb', 'a\n\n---\n[]\nb'],
];

for (const [name, command, before, after] of cases) {
  test(`format: ${name}`, () => {
    assert.equal(run(command, before), after);
  });
}

test('format: code block around a selection', () => {
  assert.equal(run('codeblock', '[x = 1]'), '```\n[x = 1]\n```\n');
});

test('format: empty code block puts the caret inside the fence', () => {
  assert.equal(run('codeblock', '[]'), '```\n[]\n```\n');
});

test('format: table inserts a template and selects the first heading', () => {
  const result = run('table', '[]');

  assert.match(result, /^\| \[Column 1\] \| Column 2 \| Column 3 \|\n\| --- \| --- \| --- \|\n/);
});

test('format: unknown command returns null', () => {
  assert.equal(applyFormat('nope', 'text', 0, 0), null);
});

// ---------- Task boxes ----------

const taskCases = [
  ['tick', '- [ ] a', 0, true, '- [x] a'],
  ['untick', '- [x] a', 0, false, '- [ ] a'],
  ['untick a capital X', '* [X] a', 0, false, '* [ ] a'],
  ['later line', 'intro\n\n- [ ] a\n- [ ] b', 3, true, 'intro\n\n- [ ] a\n- [x] b'],
  ['nested and numbered', '1. [ ] a\n   - [ ] b', 1, true, '1. [ ] a\n   - [x] b'],
  ['in a quote', '> - [ ] a', 0, true, '> - [x] a'],
];

for (const [name, text, line, isChecked, expected] of taskCases) {
  test(`setTaskState: ${name}`, () => {
    const edit = setTaskState(text, line, isChecked);
    const result = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);

    assert.equal(result, expected);
  });
}

test('setTaskState refuses a line without a task box', () => {
  assert.equal(setTaskState('- plain\n[ ] not a list', 0, true), null);
  assert.equal(setTaskState('- plain\n[ ] not a list', 1, true), null);
  assert.equal(setTaskState('- [ ] a', 5, true), null);
});

test('format: list and quote buttons work on a blank line', () => {
  const bullet = applyFormat('bullet', '', 0, 0);
  assert.equal(bullet.insert, '- ');
  assert.equal(bullet.selectStart, 2);

  const numbered = applyFormat('numbered', 'a\n\n', 2, 2);
  assert.equal(numbered.insert, '1. ');

  const quote = applyFormat('quote', 'a\n\nb', 2, 2);
  assert.equal(quote.insert, '> ');
  assert.equal(quote.selectEnd, 4);
});

test('format: a second click on a bare marker removes it', () => {
  const edit = applyFormat('bullet', '- ', 2, 2);

  assert.equal(edit.insert, '');
});

test('format: typing a marker over a selection wraps it', () => {
  const star = wrapTypedKey('say hello now', 4, 9, '*');
  assert.equal(star.insert, '*hello*');
  assert.equal(star.selectStart, 5);
  assert.equal(star.selectEnd, 10);

  const bracket = wrapTypedKey('abc', 0, 3, '(');
  assert.equal(bracket.insert, '(abc)');
});

test('format: typing over nothing, or a plain letter, does not wrap', () => {
  assert.equal(wrapTypedKey('abc', 1, 1, '*'), null);
  assert.equal(wrapTypedKey('abc', 0, 3, 'x'), null);
  assert.equal(wrapTypedKey('abc', 0, 3, 'constructor'), null);
});
