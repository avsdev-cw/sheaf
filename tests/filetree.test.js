import assert from 'node:assert/strict';
import test from 'node:test';

import {
  baseName,
  canMoveInto,
  hasTextExtension,
  isInside,
  isShown,
  joinPath,
  parentPath,
  renamedPath,
  sortEntries,
  validateName,
} from '../ui/js/filetree.js';

// ---------- Paths ----------

const pathCases = [
  ['baseName', baseName, ['/a/b/notes.md'], 'notes.md'],
  ['baseName of a Windows path', baseName, ['C:\\a\\notes.md'], 'notes.md'],
  ['parentPath', parentPath, ['/a/b/notes.md'], '/a/b'],
  ['parentPath of a top-level item', parentPath, ['/notes.md'], '/'],
  ['parentPath of a Windows path', parentPath, ['C:\\a\\b.md'], 'C:\\a'],
  ['joinPath', joinPath, ['/a/b', 'c.md'], '/a/b/c.md'],
  ['joinPath with a trailing slash', joinPath, ['/a/b/', 'c.md'], '/a/b/c.md'],
  ['joinPath keeps backslashes', joinPath, ['C:\\a', 'c.md'], 'C:\\a\\c.md'],
  ['joinPath at the root', joinPath, ['/', 'c.md'], '/c.md'],
];

for (const [name, run, args, expected] of pathCases) {
  test(`paths: ${name}`, () => {
    assert.equal(run(...args), expected);
  });
}

test('isInside is true only for real descendants', () => {
  assert.equal(isInside('/a/b/c.md', '/a/b'), true);
  assert.equal(isInside('/a/b/c.md', '/a/b/'), true);
  assert.equal(isInside('/a/b', '/a/b'), false);
  assert.equal(isInside('/a/bc/d.md', '/a/b'), false);
  assert.equal(isInside('C:\\a\\b\\c.md', 'C:\\a\\b'), true);
});

const renameCases = [
  ['the item itself', '/a/x.md', '/a/x.md', '/a/y.md', '/a/y.md'],
  ['something inside a renamed folder', '/a/d/x.md', '/a/d', '/a/e', '/a/e/x.md'],
  ['a sibling with the same prefix', '/a/dd/x.md', '/a/d', '/a/e', '/a/dd/x.md'],
  ['an unrelated path', '/z/x.md', '/a/d', '/a/e', '/z/x.md'],
];

for (const [name, path, from, to, expected] of renameCases) {
  test(`renamedPath: ${name}`, () => {
    assert.equal(renamedPath(path, from, to), expected);
  });
}

const moveCases = [
  ['into another folder', '/a/x.md', '/b', true],
  ['into its own folder', '/a/x.md', '/a', false],
  ['a folder into itself', '/a/d', '/a/d', false],
  ['a folder into its own subfolder', '/a/d', '/a/d/sub', false],
  ['a folder into a similarly named sibling', '/a/d', '/a/dd', true],
];

for (const [name, path, folder, expected] of moveCases) {
  test(`canMoveInto: ${name}`, () => {
    assert.equal(canMoveInto(path, folder), expected);
  });
}

// ---------- Listing ----------

test('sortEntries puts folders first and ignores case and numbers', () => {
  const sorted = sortEntries([
    { name: 'b.md', isDir: false },
    { name: 'Zeta', isDir: true },
    { name: 'a10.md', isDir: false },
    { name: 'a2.md', isDir: false },
    { name: 'alpha', isDir: true },
  ]);

  assert.deepEqual(
    sorted.map((entry) => entry.name),
    ['alpha', 'Zeta', 'a2.md', 'a10.md', 'b.md'],
  );
});

const shownCases = [
  ['a Markdown file', { name: 'a.md', isDir: false }, false, true],
  ['an upper-case extension', { name: 'A.MD', isDir: false }, false, true],
  ['a text file', { name: 'n.txt', isDir: false }, false, true],
  ['an image', { name: 'p.png', isDir: false }, false, false],
  ['an image with show all', { name: 'p.png', isDir: false }, true, true],
  ['a hidden file', { name: '.env.md', isDir: false }, false, false],
  ['a folder', { name: 'docs', isDir: true }, false, true],
  ['a hidden folder', { name: '.git', isDir: true }, false, false],
  ['a build folder', { name: 'node_modules', isDir: true }, false, false],
  ['a build folder with show all', { name: 'node_modules', isDir: true }, true, true],
  ['a file with no extension', { name: 'README', isDir: false }, false, false],
];

for (const [name, entry, showAll, expected] of shownCases) {
  test(`isShown: ${name}`, () => {
    assert.equal(isShown(entry, showAll), expected);
  });
}

test('hasTextExtension', () => {
  assert.equal(hasTextExtension('a.md'), true);
  assert.equal(hasTextExtension('a.MARKDOWN'), true);
  assert.equal(hasTextExtension('a'), false);
  assert.equal(hasTextExtension('a.png'), false);
});

// ---------- Names ----------

const nameCases = [
  ['a plain name', 'notes.md', true],
  ['spaces inside', 'my notes.md', true],
  ['unicode', 'résumé.md', true],
  ['empty', '', false],
  ['only spaces', '   ', false],
  ['dot dot', '..', false],
  ['a slash', 'a/b.md', false],
  ['a backslash', 'a\\b.md', false],
  ['a colon', 'a:b.md', false],
  ['a question mark', 'what?.md', false],
  ['a trailing dot', 'a.', false],
  ['a trailing space', 'a ', false],
  ['a control character', 'a\u0007b', false],
  ['too long', 'x'.repeat(300), false],
];

for (const [name, value, isValid] of nameCases) {
  test(`validateName: ${name}`, () => {
    assert.equal(validateName(value) === '', isValid);
  });
}
