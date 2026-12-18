import assert from 'node:assert/strict';
import test from 'node:test';

import { render } from '../ui/js/markdown.js';
import { isAllowedClass } from '../ui/js/sanitize.js';

const RICH_DOCUMENT = `---
title: x
---

[TOC]

# Heading

## Sub heading

> [!NOTE]
> A note.

> [!WARNING]
> A warning.

- [x] done
- [ ] todo

\`\`\`js
const x = 1; // comment
\`\`\`

Text with a note.[^1]

[^1]: The note.
`;

test('every class the renderer writes is allowed', () => {
  const html = render(RICH_DOCUMENT, 'extended');
  const names = new Set();

  for (const match of html.matchAll(/class="([^"]*)"/g)) {
    for (const name of match[1].split(/\s+/)) {
      names.add(name);
    }
  }

  assert.ok(names.size >= 8, [...names].join(' '));

  for (const name of names) {
    assert.ok(isAllowedClass(name), `${name} should be allowed`);
  }
});

test('classes that style the application are not allowed', () => {
  for (const name of ['modal', 'modal-backdrop', 'button', 'is-primary',
    'sidebar', 'tab', 'toast', 'toc-l9', 'language-', 'tok-K']) {
    assert.equal(isAllowedClass(name), false, name);
  }
});
