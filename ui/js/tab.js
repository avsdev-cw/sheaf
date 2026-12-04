// tab.js: one open document.

import { Editor } from './editor.js';
import {
  LF,
  applyLineEnding,
  detectLineEnding,
  normalizeLineEndings,
} from './lineending.js';
import { fileName } from './platform.js';

let nextTabId = 1;
let untitledCount = 0;

/** An open document: its editor, its file and what is known about the disk. */
export class Tab {
  /**
   * `path` is '' for a new, unsaved document. `modified` is the file's
   * modified time (ms) when it was last read or written.
   */
  constructor({ path = '', text = '', modified = 0, flavor }) {
    this.id = nextTabId++;
    this.path = path;
    this.flavor = flavor;
    this.modified = modified;
    this.#readLineEnding(text);
    this.savedText = normalizeLineEndings(text);
    this.untitledNumber = path === '' ? ++untitledCount : 0;

    // A name for a document with no file, e.g. "notes (recovered)".
    this.label = '';

    // '', 'changed' (disk differs) or 'deleted'; see app.js.
    this.externalState = '';
    this.diskModified = 0;
    this.wasDirty = false;

    this.editor = new Editor();
    this.editor.setText(this.savedText);
  }

  get name() {
    if (this.path === '') {
      return this.label || `Untitled ${this.untitledNumber}`;
    }

    return fileName(this.path);
  }

  get isDirty() {
    return this.editor.value !== this.savedText;
  }

  /** Notes which line ending `text` (as read from disk) uses. */
  #readLineEnding(text) {
    const { ending, isMixed, counts } = detectLineEnding(text, LF);

    this.lineEnding = ending;
    this.lineEndingMixed = isMixed;
    this.lineEndingCounts = counts;
  }

  /** The text to write to disk, with the file's original line endings. */
  textForDisk() {
    return applyLineEnding(this.editor.value, this.lineEnding);
  }

  /** Records that the editor's text is now what is on disk at `path`. */
  markSaved(path, modified) {
    this.path = path;
    this.modified = modified;
    this.savedText = this.editor.value;
    this.externalState = '';
  }

  /** Replaces the text with what is on disk (undo can bring edits back). */
  loadFromDisk(text, modified) {
    this.#readLineEnding(text);
    this.savedText = normalizeLineEndings(text);
    this.modified = modified;
    this.externalState = '';
    this.editor.replaceAllUndoable(this.savedText);
  }
}
