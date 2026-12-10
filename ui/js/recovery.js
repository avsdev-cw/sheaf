// recovery.js: crash recovery on the JavaScript side.
//
// While a document has unsaved changes, a copy of it is kept on disk (the
// Rust side owns the folder; see recovery.rs). If the program dies, the next
// start finds the copies and offers the documents back.
//
// This file only handles the snapshots themselves, so it can be tested on
// its own. `autosave.js` does the timing and talks to the platform.

import { isLineEnding, LF } from './lineending.js';
import { toEncoding } from './encodings.js';

const SNAPSHOT_VERSION = 1;

// ---------- Snapshots ----------

/**
 * The text kept for a document. `tab` supplies `path`, `modified`, `flavor`,
 * `lineEnding`, `encoding`, `name` and the editor's text.
 */
export function makeSnapshot(tab) {
  return JSON.stringify({
    version: SNAPSHOT_VERSION,
    path: tab.path,
    name: tab.name,
    modified: tab.modified,
    flavor: tab.flavor,
    lineEnding: tab.lineEnding,
    encoding: tab.encoding,
    text: tab.editor.value,
  });
}

/** Reads a snapshot back. Returns null for anything that is not one. */
export function parseSnapshot(json) {
  let data;

  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }

  const isValid =
    data !== null &&
    typeof data === 'object' &&
    data.version === SNAPSHOT_VERSION &&
    typeof data.text === 'string' &&
    typeof data.path === 'string' &&
    typeof data.name === 'string';

  if (!isValid) {
    return null;
  }

  return {
    path: data.path,
    name: data.name,
    modified: Number(data.modified) || 0,
    flavor: typeof data.flavor === 'string' ? data.flavor : '',
    lineEnding: isLineEnding(data.lineEnding) ? data.lineEnding : LF,
    encoding: toEncoding(data.encoding),
    text: data.text,
  };
}

/**
 * Decides where a recovered document goes, given what is on disk now
 * (`disk` is `{ modified }`, or null if the file is gone):
 *
 * - `'untitled'`: it never had a file.
 * - `'restore'`: the file is as it was, so put the text back in it.
 * - `'conflict'`: the file changed since, so keep the copy apart.
 * - `'missing'`: the file is gone, so keep the copy apart.
 */
export function planRecovery(snapshot, disk) {
  if (snapshot.path === '') {
    return 'untitled';
  }

  if (disk === null) {
    return 'missing';
  }

  return disk.modified === snapshot.modified ? 'restore' : 'conflict';
}

/** The name given to a recovered copy that is kept apart from its file. */
export function recoveredLabel(snapshot) {
  const base = snapshot.name.replace(/\.[^.]+$/, '');

  return `${base} (recovered)`;
}

/** The name a document's copy is stored under. */
export function entryName(tab) {
  return `tab-${tab.id}`;
}
