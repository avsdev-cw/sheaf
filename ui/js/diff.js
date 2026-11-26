// diff.js: a line diff (Myers' algorithm) for the version control margin.
//
// `diffLines(baseText, currentText)` compares a file's committed text with
// what is in the editor and reports, for every current line, whether it was
// added or modified, and where lines were deleted.

// ---------- Edit script ----------

// Give up on very different inputs rather than freezing the editor.
const MAX_EDIT_DISTANCE = 2000;

/**
 * Walks the saved snapshots of the search backwards to recover the edit
 * script. Returns an array of '=' (same), '-' (deleted) and '+' (inserted).
 */
function backtrack(trace, baseLength, currentLength, distance) {
  const operations = [];
  let x = baseLength;
  let y = currentLength;

  for (let step = distance; step > 0; step--) {
    const snapshot = trace[step];
    const diagonal = x - y;
    const valueAt = (offset) => snapshot[offset + step + 1];

    const cameFromAbove =
      diagonal === -step ||
      (diagonal !== step && valueAt(diagonal - 1) < valueAt(diagonal + 1));
    const previousDiagonal = cameFromAbove ? diagonal + 1 : diagonal - 1;
    const previousX = valueAt(previousDiagonal);
    const previousY = previousX - previousDiagonal;

    // Undo the diagonal run of equal lines that followed the edit.
    const editX = cameFromAbove ? previousX : previousX + 1;
    const editY = editX - diagonal;

    while (x > editX && y > editY) {
      operations.push('=');
      x--;
      y--;
    }

    operations.push(cameFromAbove ? '+' : '-');
    x = previousX;
    y = previousY;
  }

  while (x > 0 && y > 0) {
    operations.push('=');
    x--;
    y--;
  }

  return operations.reverse();
}

/** Returns the edit script from `base` to `current`, or null if too costly. */
function editScript(base, current) {
  const baseLength = base.length;
  const currentLength = current.length;
  const maxDistance = baseLength + currentLength;
  // One extra slot on each side keeps the snapshot slices below in range.
  const offset = maxDistance + 1;
  const furthest = new Int32Array(2 * maxDistance + 3);
  const trace = [];

  for (let distance = 0; distance <= maxDistance; distance++) {
    if (distance > MAX_EDIT_DISTANCE) {
      return null;
    }

    trace.push(furthest.slice(offset - distance - 1, offset + distance + 2));

    for (let diagonal = -distance; diagonal <= distance; diagonal += 2) {
      const canMoveDown =
        diagonal === -distance ||
        (diagonal !== distance &&
          furthest[offset + diagonal - 1] < furthest[offset + diagonal + 1]);

      let x = canMoveDown
        ? furthest[offset + diagonal + 1]
        : furthest[offset + diagonal - 1] + 1;
      let y = x - diagonal;

      while (x < baseLength && y < currentLength && base[x] === current[y]) {
        x++;
        y++;
      }

      furthest[offset + diagonal] = x;

      if (x >= baseLength && y >= currentLength) {
        return backtrack(trace, baseLength, currentLength, distance);
      }
    }
  }

  return null;
}

// ---------- Public API ----------

/**
 * Compares two texts line by line.
 *
 * Returns `{ statuses, deletions }`:
 *   statuses   one entry per current line: '' (unchanged), 'added' or
 *              'modified'
 *   deletions  a Set of current line indexes that have deleted lines directly
 *              above them (the index `current.length` means "after the last
 *              line")
 */
export function diffLines(baseText, currentText) {
  const base = baseText.split('\n');
  const current = currentText.split('\n');
  const statuses = new Array(current.length).fill('');
  const deletions = new Set();

  // Trim the common start and end: most edits touch a small region.
  let prefix = 0;
  while (
    prefix < base.length &&
    prefix < current.length &&
    base[prefix] === current[prefix]
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < base.length - prefix &&
    suffix < current.length - prefix &&
    base[base.length - 1 - suffix] === current[current.length - 1 - suffix]
  ) {
    suffix++;
  }

  const baseMiddle = base.slice(prefix, base.length - suffix);
  const currentMiddle = current.slice(prefix, current.length - suffix);

  let operations = editScript(baseMiddle, currentMiddle);
  if (operations === null) {
    // Too different to diff cheaply: treat the whole middle as replaced.
    operations = [
      ...baseMiddle.map(() => '-'),
      ...currentMiddle.map(() => '+'),
    ];
  }

  let currentIndex = prefix;
  let step = 0;

  while (step < operations.length) {
    if (operations[step] === '=') {
      currentIndex++;
      step++;
      continue;
    }

    // A run of changes: some deletions and some insertions together.
    let deleted = 0;
    let inserted = 0;

    while (step < operations.length && operations[step] !== '=') {
      if (operations[step] === '-') {
        deleted++;
      } else {
        inserted++;
      }
      step++;
    }

    for (let offset = 0; offset < inserted; offset++) {
      statuses[currentIndex + offset] = offset < deleted ? 'modified' : 'added';
    }

    if (inserted === 0) {
      deletions.add(currentIndex);
    }

    currentIndex += inserted;
  }

  return { statuses, deletions };
}

/** Counts added, modified and deleted lines, for the status bar. */
export function summariseDiff({ statuses, deletions }) {
  return {
    added: statuses.filter((status) => status === 'added').length,
    modified: statuses.filter((status) => status === 'modified').length,
    deleted: deletions.size,
  };
}
