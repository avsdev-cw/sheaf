// tab.js: one open document.

import { Editor } from './editor.js';
import { fileName } from './platform.js';

let nextTabId = 1;
let untitledCount = 0;

/** Converts any line endings to "\n", which is what the editor works with. */
function normalizeLineEndings(text) {
  return text.replace(/\r\n?/g, '\n');
}

/** Returns "\r\n" if the text mostly uses Windows line endings, else "\n". */
function detectLineEnding(text) {
  const windows = (text.match(/\r\n/g) || []).length;
  const unix = (text.match(/(?<!\r)\n/g) || []).length;

  return windows > unix ? '\r\n' : '\n';
}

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
    this.lineEnding = detectLineEnding(text);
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

  /** The text to write to disk, with the file's original line endings. */
  textForDisk() {
    const text = this.editor.value;

    return this.lineEnding === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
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
    this.lineEnding = detectLineEnding(text);
    this.savedText = normalizeLineEndings(text);
    this.modified = modified;
    this.externalState = '';
    this.editor.replaceAllUndoable(this.savedText);
  }
}
