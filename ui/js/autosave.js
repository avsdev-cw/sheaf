// autosave.js: keeps a copy of every document that has unsaved changes, so
// that crash recovery (see recovery.js) has something to offer.

import { recoveryRemove, recoveryWrite } from './platform.js';
import { entryName, makeSnapshot } from './recovery.js';

/** How long after a change the copy is written (at most this often). */
export const AUTOSAVE_DELAY_MS = 2000;

/**
 * Keeps each document's copy up to date. `schedule(tab)` is called whenever
 * a document changes; `flushNow(tab)` after it is saved, reloaded or closed.
 */
export function createAutosaver() {
  const timers = new Map();
  const hasCopy = new Set();

  /** Brings the copy in line with the document. True if that worked. */
  async function write(tab) {
    const name = entryName(tab);

    try {
      if (tab.isDirty) {
        await recoveryWrite(name, makeSnapshot(tab));
        hasCopy.add(name);
      } else if (hasCopy.has(name)) {
        await recoveryRemove(name);
        hasCopy.delete(name);
      }

      return true;
    } catch (err) {
      // Recovery is a safety net: it must never get in the way of editing.
      console.warn('Could not keep a recovery copy:', err);

      return false;
    }
  }

  return {
    /** Writes a copy soon (without postponing one already planned). */
    schedule(tab) {
      if (timers.has(tab.id)) {
        return;
      }

      timers.set(tab.id, setTimeout(() => {
        timers.delete(tab.id);
        write(tab);
      }, AUTOSAVE_DELAY_MS));
    },

    /** Brings the copy in line with the document now. True if it worked. */
    async flushNow(tab) {
      clearTimeout(timers.get(tab.id));
      timers.delete(tab.id);

      return write(tab);
    },

    /** The document is closed: its copy is not needed. */
    async forget(tab) {
      clearTimeout(timers.get(tab.id));
      timers.delete(tab.id);

      if (hasCopy.delete(entryName(tab))) {
        await recoveryRemove(entryName(tab));
      }
    },
  };
}
