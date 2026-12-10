import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CR,
  CRLF,
  LF,
  applyLineEnding,
  countLineEndings,
  describeCounts,
  detectLineEnding,
  isLineEnding,
  lineEndingFromName,
  lineEndingLabel,
  normalizeLineEndings,
} from '../ui/js/lineending.js';

test('counts each style separately', () => {
  assert.deepEqual(countLineEndings('a\nb\r\nc\rd\n'), {
    lf: 2,
    crlf: 1,
    cr: 1,
  });
});

test('detects a single style', () => {
  assert.deepEqual(detectLineEnding('a\nb\n').ending, LF);
  assert.deepEqual(detectLineEnding('a\r\nb\r\n').ending, CRLF);
  assert.deepEqual(detectLineEnding('a\rb\r').ending, CR);
  assert.equal(detectLineEnding('a\r\nb\r\n').isMixed, false);
});

test('a file with no line breaks gets the fallback', () => {
  assert.equal(detectLineEnding('one line').ending, LF);
  assert.equal(detectLineEnding('one line', CRLF).ending, CRLF);
  assert.equal(detectLineEnding('').isMixed, false);
});

test('the most common style wins and mixed files are flagged', () => {
  const result = detectLineEnding('a\r\nb\r\nc\nd\r\n');

  assert.equal(result.ending, CRLF);
  assert.equal(result.isMixed, true);
  assert.deepEqual(result.counts, { lf: 1, crlf: 3, cr: 0 });
});

test('a tie keeps the first style, so the answer is stable', () => {
  assert.equal(detectLineEnding('a\nb\r\n').ending, LF);
});

test('normalising turns every style into LF', () => {
  assert.equal(normalizeLineEndings('a\r\nb\rc\nd'), 'a\nb\nc\nd');
});

test('applying a style puts it back', () => {
  assert.equal(applyLineEnding('a\nb\n', CRLF), 'a\r\nb\r\n');
  assert.equal(applyLineEnding('a\nb\n', CR), 'a\rb\r');
  assert.equal(applyLineEnding('a\nb\n', LF), 'a\nb\n');
});

test('a file with one style survives a normalise and apply round trip', () => {
  for (const ending of [LF, CRLF, CR]) {
    const original = ['# Title', '', 'text', ''].join(ending);
    const { ending: detected } = detectLineEnding(original);
    const editorText = normalizeLineEndings(original);

    assert.equal(applyLineEnding(editorText, detected), original);
  }
});

test('labels and names', () => {
  assert.equal(lineEndingLabel(CRLF), 'CRLF');
  assert.equal(lineEndingLabel('nonsense'), 'LF');
  assert.equal(lineEndingFromName('crlf'), CRLF);
  assert.equal(lineEndingFromName('CR'), CR);
  assert.equal(lineEndingFromName('what'), LF);
  assert.equal(isLineEnding('\r\n'), true);
  assert.equal(isLineEnding('x'), false);
});

test('describes counts for a tooltip', () => {
  assert.equal(describeCounts({ lf: 2, crlf: 0, cr: 1 }), '2 LF, 1 CR');
});
