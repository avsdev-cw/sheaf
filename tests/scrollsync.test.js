import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cleanAnchors,
  easeToEnd,
  lineToTop,
  scrollRatio,
  topToLine,
} from '../ui/js/scrollsync.js';

const ANCHORS = [
  { line: 0, top: 0 },
  { line: 10, top: 100 },
  { line: 12, top: 400 },
  { line: 30, top: 500 },
];

test('lineToTop interpolates between anchors', () => {
  assert.equal(lineToTop(ANCHORS, 5), 50);
  assert.equal(lineToTop(ANCHORS, 11), 250);
  assert.equal(lineToTop(ANCHORS, 30), 500);
});

test('topToLine is the inverse of lineToTop', () => {
  for (const line of [0, 3.5, 10, 11, 12, 20, 29.5]) {
    const top = lineToTop(ANCHORS, line);

    assert.ok(Math.abs(topToLine(ANCHORS, top) - line) < 1e-9, `line ${line}`);
  }
});

test('positions outside the anchors are clamped', () => {
  assert.equal(topToLine(ANCHORS, -50), 0);
  assert.equal(topToLine(ANCHORS, 900), 30);
  assert.equal(lineToTop(ANCHORS, -3), 0);
  assert.equal(lineToTop(ANCHORS, 99), 500);
});

test('an empty anchor list maps to the top', () => {
  assert.equal(topToLine([], 40), 0);
  assert.equal(lineToTop([], 40), 0);
});

test('cleanAnchors drops out-of-order anchors and pins the first to 0', () => {
  const messy = [
    { line: 0, top: 24 },
    { line: 0, top: 24 },
    { line: 5, top: 60 },
    { line: 4, top: 90 },
    { line: 8, top: 50 },
    { line: 9, top: 120 },
  ];

  assert.deepEqual(cleanAnchors(messy), [
    { line: 0, top: 0 },
    { line: 5, top: 60 },
    { line: 9, top: 120 },
  ]);
});

test('easeToEnd leaves the middle alone and reaches the end together', () => {
  assert.equal(easeToEnd(300, 0.5, 1000), 300);
  assert.equal(easeToEnd(300, 0.8, 1000), 300);
  assert.equal(easeToEnd(300, 1, 1000), 1000);

  const near = easeToEnd(300, 0.9, 1000);

  assert.ok(near > 300 && near < 1000);
});

test('scrollRatio handles panes that do not scroll', () => {
  assert.equal(scrollRatio(0, 0), 0);
  assert.equal(scrollRatio(50, 200), 0.25);
  assert.equal(scrollRatio(300, 200), 1);
});
