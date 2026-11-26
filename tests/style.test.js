import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

// Mechanical checks for CODE_CONVENTIONS.md. Everything else is for review.

const MAX_LINE_LENGTH = 100;
const LONG_LINE_MARKER = 'long-line-ok';
const SOURCE_DIRECTORIES = ['ui/js', 'tests'];

const THIS_FILE = 'style.test.js';

function sourceFiles() {
  const files = [];

  for (const directory of SOURCE_DIRECTORIES) {
    for (const name of readdirSync(directory)) {
      if (name.endsWith('.js') && name !== THIS_FILE) {
        files.push(join(directory, name));
      }
    }
  }

  return files;
}

/** Finds lines in all source files for which `isProblem(line)` is true. */
function findProblems(isProblem) {
  const problems = [];

  for (const file of sourceFiles()) {
    const lines = readFileSync(file, 'utf8').split('\n');

    lines.forEach((line, idx) => {
      if (isProblem(line)) {
        problems.push(`${file}:${idx + 1}: ${line.trim().slice(0, 60)}`);
      }
    });
  }

  return problems;
}

test('no line is longer than 100 characters', () => {
  const problems = findProblems(
    (line) => line.length > MAX_LINE_LENGTH && !line.includes(LONG_LINE_MARKER),
  );

  assert.deepEqual(problems, []);
});

test('no tabs and no trailing whitespace', () => {
  const problems = findProblems((line) => /\t|[ ]+$/.test(line));

  assert.deepEqual(problems, []);
});

test('no var declarations and no loose equality', () => {
  const problems = findProblems((line) => {
    const code = line.replace(/(['"`]).*?\1/g, '""').replace(/\/\/.*$/, '');

    return /^\s*var\s+\w+\s*[=;,]/.test(code) || /[^=!<>]==[^=]|!=[^=]/.test(code);
  });

  assert.deepEqual(problems, []);
});
