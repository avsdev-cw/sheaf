import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildHtmlDocument,
  escapeHtml,
  stripSourceMarks,
  usedVariables,
} from '../ui/js/htmlexport.js';

test('escapeHtml escapes markup characters', () => {
  assert.equal(escapeHtml('<a href="x">&</a>'),
    '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
});

test('usedVariables lists each variable once, sorted', () => {
  const css = 'a { color: var(--fg); } b { border: 1px solid var( --border ); }'
    + ' c { background: var(--fg, red); }';

  assert.deepEqual(usedVariables(css), ['--border', '--fg']);
});

test('buildHtmlDocument makes a standalone page', () => {
  const html = buildHtmlDocument({
    title: 'A <b> title',
    body: '<h1>Hi</h1>',
    css: '.markdown-body { color: var(--fg); }',
    variables: { '--fg': '#111111', '--bg': '#ffffff' },
  });

  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('<title>A &lt;b&gt; title</title>'));
  assert.ok(html.includes('--fg: #111111;'));
  assert.ok(html.includes('<h1>Hi</h1>'));
  assert.ok(html.includes('.markdown-body { color: var(--fg); }'));
});

test('stripSourceMarks removes the preview-only line attributes', () => {
  const html = '<li data-line="4"><input type="checkbox" data-task-line="4"> a';

  assert.equal(
    stripSourceMarks(html),
    '<li><input type="checkbox"> a',
  );
});
