// tab.js: one open document.

import { Editor } from './editor.js';
import {
  LF,
  applyLineEnding,
  detectLineEnding,
  normalizeLineEndings,
} from './lineending.js';
import { UTF8 } from './encodings.js';
import { fileName } from './platform.js';

let nextTabId = 1;
let untitledCount = 0;

/** An open document: its editor, its file and what is known about the disk. */
export class Tab {
  /**
   * `path` is '' for a new, unsaved document. `modified` is the file's
   * modified time (ms) when it was last read or written. `encoding` is the
   * file's encoding, and `lineEnding` the style given to a document that has
   * no line breaks to learn it from.
   */
  constructor({
    path = '',
    text = '',
    modified = 0,
    flavor,
    encoding = UTF8,
    lineEnding = LF,
  }) {
    this.id = nextTabId++;
    this.path = path;
    this.flavor = flavor;
    this.modified = modified;
    this.defaultLineEnding = lineEnding;
    this.#readLineEnding(text);
    this.encoding = encoding;
    this.savedEncoding = encoding;
    this.savedText = normalizeLineEndings(text);
    this.untitledNumber = path === '' ? ++untitledCount : 0;

    // A temporary tab, opened by a single click and replaced by the next.
    this.isPreview = false;
    this.allowRemote = false;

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

  /**
   * True when the document differs from the file. Changing the line ending
   * or the encoding counts, even though the text is the same.
   */
  get isDirty() {
    return (
      this.editor.value !== this.savedText ||
      this.lineEnding !== this.savedLineEnding ||
      this.lineEndingMixed !== this.savedLineEndingMixed ||
      this.encoding !== this.savedEncoding
    );
  }

  /** Chooses the line ending to write; this also settles a mixed file. */
  setLineEnding(ending) {
    this.lineEnding = ending;
    this.lineEndingMixed = false;
  }

  /** Chooses the encoding to write. */
  setEncoding(encoding) {
    this.encoding = encoding;
  }

  /** Notes which line ending `text` (as read from disk) uses. */
  #readLineEnding(text) {
    const { ending, isMixed, counts } = detectLineEnding(
      text,
      this.defaultLineEnding,
    );

    this.lineEnding = ending;
    this.lineEndingMixed = isMixed;
    this.lineEndingCounts = counts;
    this.savedLineEnding = ending;
    this.savedLineEndingMixed = isMixed;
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
    this.savedLineEnding = this.lineEnding;
    this.savedLineEndingMixed = false;
    this.lineEndingMixed = false;
    this.savedEncoding = this.encoding;
    this.externalState = '';
  }

  /**
   * Replaces the text with what is on disk (undo can bring edits back).
   * `encoding` is the one the file was read with.
   */
  loadFromDisk(text, modified, encoding = this.encoding) {
    this.#readLineEnding(text);
    this.encoding = encoding;
    this.savedEncoding = encoding;
    this.savedText = normalizeLineEndings(text);
    this.modified = modified;
    this.externalState = '';
    this.editor.replaceAllUndoable(this.savedText);
  }
}
