// editor.js: the Markdown editor component.
//
// How it works: a real <textarea> sits on top of a layer of highlighted rows,
// with the same font, padding and wrapping. The textarea's text is transparent
// and only its caret and selection are visible, so the user sees the coloured
// rows underneath while the browser provides all of the native editing:
// selection, clipboard, undo, input methods and accessibility.
//
// Line numbers, the git margin and the current-line highlight are drawn by CSS
// on the rows; the rulers are separate absolutely positioned lines.
//
// Events (on the Editor object): 'change' (text edited), 'cursor' (caret or
// selection moved), 'scroll', and 'gitchange' (the diff against HEAD changed).
//
// Search matches are highlighted by wrapping the matched text of a row in a
// <mark>. That never changes the row's text, only its markup.

import { diffLines, summariseDiff } from './diff.js';
import { applyFormat, wrapTypedKey } from './format.js';
import { highlightMarkdown } from './mdhighlight.js';
import { easeToEnd, scrollRatio } from './scrollsync.js';

// ---------- Constants ----------

const INDENT = '  ';
const GIT_DIFF_DELAY_MS = 250;
const MIN_GUTTER_DIGITS = 2;
const SCROLL_MARGIN_PX = 24;
const MAX_PAINTED_MATCHES = 1500;

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?/;
const QUOTE_PREFIX = /^(\s*(?:>\s?)+)/;

// ---------- Helpers ----------

function countDigits(number) {
  return String(number).length;
}

/** Next marker for a list item: bullets repeat, numbers count up. */
function nextMarker(marker) {
  const number = /^(\d+)([.)])$/.exec(marker);

  return number ? `${Number(number[1]) + 1}${number[2]}` : marker;
}

// ---------- Spelling underlines ----------

// Misspelt words are underlined with the CSS Custom Highlight API: ranges are
// registered by name and styled with ::highlight(misspelt), so the rows'
// own markup is left alone. One highlight is shared by every editor.
const SPELL_HIGHLIGHT_NAME = 'misspelt';
const MAX_SPELL_MARKS = 2000;

// Rows beyond the visible ones that are underlined too, so a short scroll
// shows underlines at once.
const SPELL_WINDOW_ROWS = 30;

let spellHighlight = null;

/** The shared highlight, or null if the webview cannot do this. */
function getSpellHighlight() {
  if (spellHighlight) {
    return spellHighlight;
  }

  if (typeof Highlight === 'undefined' || !CSS.highlights) {
    return null;
  }

  spellHighlight = new Highlight();
  CSS.highlights.set(SPELL_HIGHLIGHT_NAME, spellHighlight);

  return spellHighlight;
}

// ---------- Editor ----------

export class Editor extends EventTarget {
  #root;
  #scroller;
  #content;
  #rulers;
  #rowsElement;
  #input;
  #rows = [];
  #rowKeys = [];
  #lineStarts = [0];
  #currentRow = null;
  #gitBase = null;
  #gitTimer = null;
  #gitStatuses = [];
  #gitDeletions = new Set();
  #rowSources = new WeakMap();
  #markedRows = new Set();
  // The misspelt words: `{ start, end, range }`, and the one being typed in.
  #spellEntries = [];
  #spellSuppressed = null;
  #spellPainted = null;
  #isSpellPaintQueued = false;
  #options = {
    wordWrap: true,
    lineNumbers: true,
    gitMargin: true,
    rulers: [],
    fontSize: 14,
  };

  constructor() {
    super();

    this.#root = document.createElement('div');
    this.#root.className = 'editor';

    this.#scroller = document.createElement('div');
    this.#scroller.className = 'editor-scroller';

    this.#content = document.createElement('div');
    this.#content.className = 'editor-content';

    this.#rulers = document.createElement('div');
    this.#rulers.className = 'editor-rulers';

    this.#rowsElement = document.createElement('div');
    this.#rowsElement.className = 'editor-rows';
    this.#rowsElement.setAttribute('aria-hidden', 'true');

    this.#input = document.createElement('textarea');
    this.#input.className = 'editor-input';
    this.#input.setAttribute('aria-label', 'Markdown editor');
    this.#input.spellcheck = false;
    this.#input.autocapitalize = 'off';
    this.#input.autocomplete = 'off';
    this.#input.setAttribute('autocorrect', 'off');

    this.#content.append(this.#rulers, this.#rowsElement, this.#input);
    this.#scroller.append(this.#content);
    this.#root.append(this.#scroller);

    this.#bindEvents();
    this.#applyOptions();
    this.#render();
  }

  // ---------- Public: element and focus ----------

  /** The element to put in the page. */
  get element() {
    return this.#root;
  }

  focus() {
    this.#input.focus({ preventScroll: true });
  }

  get hasFocus() {
    return document.activeElement === this.#input;
  }

  // ---------- Public: text ----------

  get value() {
    return this.#input.value;
  }

  /** Replaces the text without touching undo history (for loading). */
  setText(text) {
    this.#input.value = text;
    this.#input.setSelectionRange(0, 0);
    this.#afterTextChange();
  }

  /**
   * Replaces all of the text in a way that can be undone (for reloading a
   * file from disk).
   */
  replaceAllUndoable(text) {
    this.#replaceRange(0, this.#input.value.length, text);
    this.#input.setSelectionRange(0, 0);
    this.#emitCursor();
  }

  // ---------- Public: options ----------

  /** Changes one option: wordWrap, lineNumbers, gitMargin, rulers, fontSize. */
  setOption(name, value) {
    this.#options[name] = value;
    this.#applyOptions();

    if (name === 'gitMargin') {
      this.#scheduleGitDiff(0);
    }
  }

  // ---------- Public: version control ----------

  /** Sets the committed text to compare against, or null for none. */
  setGitBase(text) {
    this.#gitBase = text;
    this.#scheduleGitDiff(0);
  }

  // ---------- Public: commands ----------

  /** Runs a toolbar formatting command (bold, link, bullet, ...). */
  format(command) {
    const { selectionStart, selectionEnd, value } = this.#input;
    const edit = applyFormat(command, value, selectionStart, selectionEnd);

    if (!edit) {
      return;
    }

    this.focus();
    this.#replaceRange(edit.from, edit.to, edit.insert);
    this.#input.setSelectionRange(edit.selectStart, edit.selectEnd);
    this.#emitCursor();
  }

  /** The selected range, as offsets into the text. */
  get selection() {
    return {
      start: this.#input.selectionStart,
      end: this.#input.selectionEnd,
    };
  }

  /** Replaces part of the text, as one step that can be undone. */
  replaceText(from, to, text) {
    this.#replaceRange(from, to, text);
    this.#emitCursor();
  }

  /** Replaces all of the text, as one step that can be undone. */
  replaceWholeText(text) {
    this.replaceText(0, this.#input.value.length, text);
    this.#input.setSelectionRange(0, 0);
    this.#emitCursor();
  }

  /**
   * Highlights search matches (`{ start, end }` offsets) and marks the
   * `currentIndex`-th one as the current match. Pass no matches to clear.
   */
  setFindMarks(matches, currentIndex) {
    this.#clearFindMarks();
    this.#paintFindMarks(matches, currentIndex);
  }

  /** Selects a range of text and scrolls to show it. */
  select(start, end) {
    this.#input.setSelectionRange(start, end);
    this.#emitCursor();
    this.#scrollCaretIntoView();
  }

  /** Puts the caret at the start of a line (counted from 1) and shows it. */
  goToLine(line) {
    const lines = this.#input.value.split('\n');
    const target = Math.min(Math.max(line, 1), lines.length);
    let offset = 0;

    for (let index = 0; index < target - 1; index++) {
      offset += lines[index].length + 1;
    }

    this.focus();
    this.select(offset, offset);
  }

  undo() {
    this.focus();
    document.execCommand('undo');
  }

  redo() {
    this.focus();
    document.execCommand('redo');
  }

  selectAll() {
    this.focus();
    this.#input.select();
    this.#emitCursor();
  }

  cut() {
    this.focus();
    document.execCommand('cut');
  }

  copy() {
    this.focus();
    document.execCommand('copy');
  }

  /**
   * Pastes from the system clipboard. Returns false if the webview does not
   * allow reading it (the keyboard shortcut always works).
   */
  async paste() {
    try {
      const text = await navigator.clipboard.readText();

      this.focus();
      this.#replaceRange(
        this.#input.selectionStart,
        this.#input.selectionEnd,
        text,
      );

      return true;
    } catch (err) {
      // Clipboard access was denied or is unsupported.
      return false;
    }
  }

  // ---------- Public: statistics ----------

  /** Caret position and document size, for the status bar. */
  getStats() {
    const { selectionStart, selectionEnd, value } = this.#input;
    const isBackward = this.#input.selectionDirection === 'backward';
    const caret = isBackward ? selectionStart : selectionEnd;
    const lineIndex = this.#lineIndexAt(caret);
    const trimmed = value.trim();

    return {
      line: lineIndex + 1,
      column: caret - this.#lineStarts[lineIndex] + 1,
      offset: caret,
      selectedLength: selectionEnd - selectionStart,
      lineCount: this.#lineStarts.length,
      characterCount: value.length,
      wordCount: trimmed === '' ? 0 : trimmed.split(/\s+/).length,
    };
  }

  /** Added, modified and deleted line counts against the committed text. */
  getGitSummary() {
    if (this.#gitBase === null || !this.#options.gitMargin) {
      return null;
    }

    return summariseDiff({
      statuses: this.#gitStatuses,
      deletions: this.#gitDeletions,
    });
  }

  // ---------- Public: scrolling ----------

  /**
   * The line at the top of the view, with a fraction for how far into the line
   * the view is: 12.5 is halfway down line 12 (zero-based).
   */
  getScrollLine() {
    const scrollTop = this.#scroller.scrollTop;
    let low = 0;
    let high = this.#rows.length - 1;

    while (low < high) {
      const middle = Math.ceil((low + high) / 2);

      if (this.#rows[middle].offsetTop <= scrollTop) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }

    const row = this.#rows[low];
    const fraction = row.offsetHeight > 0
      ? (scrollTop - row.offsetTop) / row.offsetHeight
      : 0;

    return low + Math.min(Math.max(fraction, 0), 1);
  }

  /** How far the editor has scrolled: 0 at the top, 1 at the bottom. */
  getScrollRatio() {
    return scrollRatio(this.#scroller.scrollTop, this.#maxScroll);
  }

  /**
   * Scrolls so that the given (fractional) line is at the top. `otherRatio`
   * is how far the other pane has scrolled, so that both reach their ends
   * together.
   */
  setScrollLine(line, otherRatio = 0) {
    const lastIndex = this.#rows.length - 1;
    const index = Math.min(Math.max(Math.floor(line), 0), lastIndex);
    const row = this.#rows[index];
    const intoRow = (line - index) * row.offsetHeight;
    const top = row.offsetTop + intoRow;

    this.#scroller.scrollTop = easeToEnd(top, otherRatio, this.#maxScroll);
  }

  get #maxScroll() {
    return this.#scroller.scrollHeight - this.#scroller.clientHeight;
  }

  // ---------- Events ----------

  #emit(name) {
    this.dispatchEvent(new CustomEvent(name));
  }

  #emitCursor() {
    this.#updateCurrentRow();
    this.#syncSpellSuppression();
    this.#emit('cursor');
  }

  #bindEvents() {
    this.#input.addEventListener('input', () => {
      this.#afterTextChange();
      this.#emit('change');
    });

    this.#input.addEventListener('keydown', (event) => {
      this.#onKeyDown(event);
    });

    this.#input.addEventListener('keyup', () => {
      this.#emitCursor();
    });

    this.#input.addEventListener('mouseup', () => {
      this.#emitCursor();
    });

    this.#input.addEventListener('focus', () => {
      this.#emitCursor();
    });

    document.addEventListener('selectionchange', () => {
      if (this.hasFocus) {
        this.#emitCursor();
      }
    });

    this.#scroller.addEventListener('scroll', () => {
      this.#scheduleSpellPaint();
      this.#emit('scroll');
    });
  }

  // ---------- Keyboard ----------

  #onKeyDown(event) {
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey;

    if (event.key === 'Tab' && !hasModifier) {
      event.preventDefault();
      this.#indent(event.shiftKey);

      return;
    }

    if (!hasModifier && this.#wrapTypedKey(event.key)) {
      event.preventDefault();

      return;
    }

    const isPlainEnter =
      event.key === 'Enter' && !hasModifier && !event.shiftKey;
    if (isPlainEnter && this.#continueList()) {
      event.preventDefault();
    }

    // Native key handling moves the caret after this handler returns.
    requestAnimationFrame(() => {
      this.#scrollCaretIntoView();
    });
  }

  /** Typing a marker over a selection wraps it. True if it did. */
  #wrapTypedKey(key) {
    const { selectionStart, selectionEnd, value } = this.#input;
    const edit = wrapTypedKey(value, selectionStart, selectionEnd, key);

    if (!edit) {
      return false;
    }

    this.#replaceRange(edit.from, edit.to, edit.insert);
    this.#input.setSelectionRange(edit.selectStart, edit.selectEnd);
    this.#emitCursor();

    return true;
  }

  /** Tab and Shift+Tab: indent or outdent the selected lines. */
  #indent(isOutdent) {
    const { selectionStart, selectionEnd, value } = this.#input;
    const selected = value.slice(selectionStart, selectionEnd);
    const isMultiLine = selected.includes('\n');
    const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
    const lineEnd = value.indexOf('\n', selectionEnd);
    const to = lineEnd < 0 ? value.length : lineEnd;
    const onListLine = LIST_ITEM.test(value.slice(lineStart, to));

    if (!isOutdent && !isMultiLine && !onListLine) {
      this.#replaceRange(selectionStart, selectionEnd, INDENT);

      return;
    }

    const lines = value.slice(lineStart, to).split('\n');
    let firstDelta = 0;
    let totalDelta = 0;

    const changed = lines.map((line, idx) => {
      let result = line;

      if (!isOutdent) {
        result = INDENT + line;
      } else if (line.startsWith(INDENT)) {
        result = line.slice(INDENT.length);
      } else if (line.startsWith(' ') || line.startsWith('\t')) {
        result = line.slice(1);
      }

      const delta = result.length - line.length;
      totalDelta += delta;
      if (idx === 0) {
        firstDelta = delta;
      }

      return result;
    });

    this.#replaceRange(lineStart, to, changed.join('\n'));
    this.#input.setSelectionRange(
      Math.max(lineStart, selectionStart + firstDelta),
      Math.max(lineStart, selectionEnd + totalDelta),
    );
    this.#emitCursor();
  }

  /**
   * Enter at the end of a list item or quote line starts the next item. On an
   * empty item it ends the list instead. Returns true if it handled the key.
   */
  #continueList() {
    const { selectionStart, selectionEnd, value } = this.#input;
    if (selectionStart !== selectionEnd) {
      return false;
    }

    const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
    const lineEnd = value.indexOf('\n', selectionStart);
    const lineEndOffset = lineEnd < 0 ? value.length : lineEnd;
    const atLineEnd = lineEndOffset === selectionStart;
    if (!atLineEnd) {
      return false;
    }

    const line = value.slice(lineStart, selectionStart);
    const item = LIST_ITEM.exec(line);

    if (item) {
      const isEmptyItem = line.slice(item[0].length).trim() === '';
      if (isEmptyItem) {
        this.#replaceRange(lineStart, selectionStart, '');

        return true;
      }

      const task = item[4] ? '[ ] ' : '';
      const marker = nextMarker(item[2]);

      const continuation = `\n${item[1]}${marker}${item[3]}${task}`;

      this.#replaceRange(selectionStart, selectionStart, continuation);

      return true;
    }

    const quote = QUOTE_PREFIX.exec(line);
    if (quote) {
      const isEmptyQuote = line.slice(quote[0].length).trim() === '';
      if (isEmptyQuote) {
        this.#replaceRange(lineStart, selectionStart, '');
      } else {
        this.#replaceRange(selectionStart, selectionStart, `\n${quote[1]}`);
      }

      return true;
    }

    return false;
  }

  // ---------- Editing ----------

  /**
   * Replaces `[from, to)` with `text` through the browser's editing command,
   * which keeps the native undo stack intact.
   */
  #replaceRange(from, to, text) {
    this.#input.setSelectionRange(from, to);

    if (this.#tryEditingCommand(from, to, text)) {
      return;
    }

    if (text === '' && from === to) {
      return;
    }

    // The command is unavailable, or this editor is hidden: change the text
    // directly. That cannot be undone with the keyboard.
    this.#input.setRangeText(text, from, to, 'end');
    this.#afterTextChange();
    this.#emit('change');
  }

  /**
   * Runs the browser's insert/delete command. Those commands act on whatever
   * element has the focus, so they are only used when this textarea has it
   * (a hidden editor cannot take the focus, and must not edit another one).
   */
  #tryEditingCommand(from, to, text) {
    this.focus();

    if (!this.hasFocus) {
      return false;
    }

    if (text === '') {
      return to > from && document.execCommand('delete');
    }

    return document.execCommand('insertText', false, text);
  }

  #afterTextChange() {
    this.#render();
    this.#scheduleGitDiff(GIT_DIFF_DELAY_MS);
    this.#emitCursor();
  }

  // ---------- Rendering ----------

  #computeLineStarts(text) {
    const starts = [0];
    let index = text.indexOf('\n');

    while (index >= 0) {
      starts.push(index + 1);
      index = text.indexOf('\n', index + 1);
    }

    return starts;
  }

  #lineIndexAt(offset) {
    let low = 0;
    let high = this.#lineStarts.length - 1;

    while (low < high) {
      const middle = Math.ceil((low + high) / 2);

      if (this.#lineStarts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }

    return low;
  }

  #createRow(entry) {
    const row = document.createElement('div');

    row.className = entry.className ? `row ${entry.className}` : 'row';
    row.innerHTML = entry.html;
    this.#rowSources.set(row, entry.html);

    return row;
  }

  /**
   * Brings the highlighted rows in line with the text. Only the rows between
   * the first and last changed line are replaced.
   */
  #render() {
    // Match offsets go stale as soon as the text changes.
    this.#clearFindMarks();

    const text = this.#input.value;
    const entries = highlightMarkdown(text);
    const keys = entries.map((entry) => `${entry.className}|${entry.html}`);
    const oldKeys = this.#rowKeys;

    let prefix = 0;
    while (
      prefix < keys.length &&
      prefix < oldKeys.length &&
      keys[prefix] === oldKeys[prefix]
    ) {
      prefix++;
    }

    let suffix = 0;
    while (
      suffix < keys.length - prefix &&
      suffix < oldKeys.length - prefix &&
      keys[keys.length - 1 - suffix] === oldKeys[oldKeys.length - 1 - suffix]
    ) {
      suffix++;
    }

    const removed = this.#rows.slice(prefix, oldKeys.length - suffix);
    const added = entries
      .slice(prefix, entries.length - suffix)
      .map((entry) => this.#createRow(entry));

    const anchor = this.#rows[oldKeys.length - suffix] || null;

    for (const row of removed) {
      row.remove();
    }

    for (const row of added) {
      this.#rowsElement.insertBefore(row, anchor);
    }

    this.#rows.splice(prefix, removed.length, ...added);
    this.#rowKeys = keys;
    this.#lineStarts = this.#computeLineStarts(text);
    this.#currentRow = null;

    const digits = Math.max(MIN_GUTTER_DIGITS, countDigits(entries.length));
    this.#root.style.setProperty('--gutter-digits', String(digits));

    this.#applyGitMarks();
    this.#updateCurrentRow();
  }

  #updateCurrentRow() {
    const lineIndex = this.#lineIndexAt(this.#input.selectionEnd);
    const row = this.#rows[lineIndex] || null;

    if (row === this.#currentRow) {
      return;
    }

    if (this.#currentRow) {
      this.#currentRow.classList.remove('is-current');
    }

    if (row) {
      row.classList.add('is-current');
    }

    this.#currentRow = row;
  }

  // ---------- Options ----------

  #applyOptions() {
    const { wordWrap, lineNumbers, gitMargin, fontSize } = this.#options;
    const style = this.#root.style;

    this.#root.classList.toggle('has-wrap', wordWrap);
    this.#root.classList.toggle('has-line-numbers', lineNumbers);
    this.#root.classList.toggle('has-git-margin', gitMargin);

    style.setProperty('--editor-font-size', `${fontSize}px`);
    const lineHeight = Math.round(fontSize * 1.6);

    style.setProperty('--editor-line-height', `${lineHeight}px`);

    this.#input.setAttribute('wrap', wordWrap ? 'soft' : 'off');
    this.#renderRulers();
  }

  #renderRulers() {
    this.#rulers.replaceChildren();

    for (const column of this.#options.rulers) {
      const ruler = document.createElement('div');

      ruler.className = 'ruler';
      ruler.style.setProperty('--ruler-column', String(column));
      ruler.title = `Column ${column}`;
      this.#rulers.append(ruler);
    }
  }

  // ---------- Version control margin ----------

  #scheduleGitDiff(delay) {
    clearTimeout(this.#gitTimer);
    this.#gitTimer = setTimeout(() => {
      this.#computeGitDiff();
    }, delay);
  }

  #computeGitDiff() {
    if (this.#gitBase === null || !this.#options.gitMargin) {
      this.#gitStatuses = [];
      this.#gitDeletions = new Set();
    } else {
      const result = diffLines(this.#gitBase, this.#input.value);

      this.#gitStatuses = result.statuses;
      this.#gitDeletions = result.deletions;
    }

    this.#applyGitMarks();
    this.#emit('gitchange');
  }

  /** Writes the diff result onto the rows as data attributes (CSS draws it). */
  #applyGitMarks() {
    const lastIndex = this.#rows.length - 1;

    this.#rows.forEach((row, idx) => {
      const status = this.#gitStatuses[idx] || '';
      const deletedAbove = this.#gitDeletions.has(idx);
      const deletedBelow = idx === lastIndex && this.#gitDeletions.has(idx + 1);

      if (row.dataset.git !== status) {
        row.dataset.git = status;
      }

      const deletion =
        (deletedAbove && 'above') || (deletedBelow && 'below') || '';
      if ((row.dataset.gitDeleted || '') !== deletion) {
        row.dataset.gitDeleted = deletion;
      }
    });
  }

  // ---------- Search highlights ----------

  /** Puts a row back to its plain highlighted markup, removing any marks. */
  #clearFindMarks() {
    for (const row of this.#markedRows) {
      const source = this.#rowSources.get(row);

      if (row.isConnected && source !== undefined) {
        row.innerHTML = source;
      }
    }

    this.#markedRows.clear();
  }

  /** A range over `[from, to)` (offsets within a row's text), or null. */
  #rangeWithinRow(row, from, to) {
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let position = 0;
    let hasStart = false;
    let node = walker.nextNode();

    while (node) {
      const end = position + node.length;

      if (!hasStart && from < end) {
        range.setStart(node, from - position);
        hasStart = true;
      }

      if (hasStart && to <= end) {
        range.setEnd(node, to - position);
        break;
      }

      position = end;
      node = walker.nextNode();
    }

    return hasStart && !range.collapsed ? range : null;
  }

  /** Wraps `[from, to)` (offsets within one row's text) in a <mark>. */
  #markWithinRow(row, from, to, isCurrent) {
    const range = this.#rangeWithinRow(row, from, to);

    if (!range) {
      return;
    }

    const mark = document.createElement('mark');
    mark.className = isCurrent ? 'find-match is-current' : 'find-match';
    mark.append(range.extractContents());
    range.insertNode(mark);
  }

  #paintFindMarks(matches, currentIndex) {
    const painted = matches.slice(0, MAX_PAINTED_MATCHES);

    // Right to left, so that marking one match does not move the next one.
    for (let idx = painted.length - 1; idx >= 0; idx--) {
      const { start, end } = painted[idx];
      const firstLine = this.#lineIndexAt(start);
      const lastLine = this.#lineIndexAt(Math.max(end - 1, start));

      for (let line = lastLine; line >= firstLine; line--) {
        const row = this.#rows[line];
        const lineStart = this.#lineStarts[line];
        const lineLength = this.#rowTextLength(line);
        const from = Math.max(start, lineStart) - lineStart;
        const to = Math.min(end - lineStart, lineLength);

        if (row && to > from) {
          this.#markWithinRow(row, from, to, idx === currentIndex);
          this.#markedRows.add(row);
        }
      }
    }
  }

  /** The length of a line's text, without its newline. */
  #rowTextLength(line) {
    const start = this.#lineStarts[line];
    const next = this.#lineStarts[line + 1];

    if (next === undefined) {
      return this.#input.value.length - start;
    }

    return next - 1 - start;
  }

  // ---------- Misspelt words ----------

  /**
   * Underlines misspelt words. `list` holds `{ start, end }` offsets into the
   * text. The word the caret is in is left alone, since it is probably still
   * being typed. Pass an empty list to remove the underlines.
   */
  setMisspellings(list) {
    this.#clearSpellRanges();

    this.#spellEntries = list
      .slice(0, MAX_SPELL_MARKS)
      .map(({ start, end }) => ({ start, end, range: null }));

    this.#paintSpellWindow(true);
  }

  /** The misspelt word that contains `offset`, as `{ start, end }`, or null. */
  misspellingAt(offset) {
    const found = this.#spellEntries.find((entry) => {
      return entry.start <= offset && offset <= entry.end;
    });

    return found ? { start: found.start, end: found.end } : null;
  }

  /**
   * Selects the next (`direction` 1) or previous (-1) misspelt word after the
   * caret, wrapping round at the ends. Returns false if there are none.
   */
  goToMisspelling(direction) {
    const entries = this.#spellEntries;

    if (entries.length === 0) {
      return false;
    }

    const { selectionStart, selectionEnd } = this.#input;
    const ordered = direction > 0 ? entries : [...entries].reverse();
    const isAhead = (entry) => {
      return direction > 0
        ? entry.start >= selectionEnd && entry.start !== selectionStart
        : entry.start < selectionStart;
    };

    const target = ordered.find(isAhead) || ordered[0];

    this.focus();
    this.select(target.start, target.end);

    return true;
  }

  /**
   * The text offset under a point on the screen, or -1 if there is none.
   * (The textarea is on top of the rows, so it is moved out of the way for
   * a moment to ask the page what is underneath.)
   */
  offsetAtPoint(x, y) {
    const previous = this.#input.style.pointerEvents;

    this.#input.style.pointerEvents = 'none';
    const range = document.caretRangeFromPoint?.(x, y) ?? null;
    this.#input.style.pointerEvents = previous;

    const row = range?.startContainer.parentElement?.closest('.row');
    const index = row ? this.#rows.indexOf(row) : -1;

    if (index === -1) {
      return -1;
    }

    // Count the text before the point within the row.
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let column = 0;
    let node = walker.nextNode();

    while (node && node !== range.startContainer) {
      column += node.length;
      node = walker.nextNode();
    }

    return this.#lineStarts[index] + column + range.startOffset;
  }

  /**
   * Removes this editor's underlines. The highlight is emptied in one go:
   * only the editor being shown ever holds underlines, and removing ranges
   * one at a time leaves WebKit very slow to draw the next document.
   */
  #clearSpellRanges() {
    const highlight = getSpellHighlight();

    if (highlight && this.#spellEntries.length > 0) {
      highlight.clear();
    }

    this.#spellEntries = [];
    this.#spellSuppressed = null;
    this.#spellPainted = null;
  }

  /**
   * The first and last rows that are on screen. Before the editor has been
   * laid out (it is hidden) this is a guess from the top of the document.
   */
  #visibleRows() {
    const rows = this.#rows;
    const box = this.#scroller.getBoundingClientRect();

    if (box.height === 0 || rows.length === 0) {
      return { first: 0, last: Math.min(rows.length - 1, SPELL_WINDOW_ROWS) };
    }

    // The first row whose bottom is below the top of the view.
    let low = 0;
    let high = rows.length - 1;

    while (low < high) {
      const middle = (low + high) >> 1;

      if (rows[middle].getBoundingClientRect().bottom > box.top) {
        high = middle;
      } else {
        low = middle + 1;
      }
    }

    const first = low;

    // The last row whose top is above the bottom of the view.
    high = rows.length - 1;

    while (low < high) {
      const middle = (low + high + 1) >> 1;

      if (rows[middle].getBoundingClientRect().top < box.bottom) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }

    return { first, last: low };
  }

  /**
   * Underlines the misspelt words near what is on screen. Drawing thousands
   * of underlines makes every repaint slow, so words far from the view get
   * theirs when they are scrolled near. `force` repaints even if the view is
   * still inside the last painted area.
   */
  #paintSpellWindow(force = false) {
    const highlight = getSpellHighlight();

    if (!highlight || this.#spellEntries.length === 0) {
      return;
    }

    const { first, last } = this.#visibleRows();
    const painted = this.#spellPainted;

    if (!force && painted && first >= painted.from && last <= painted.to) {
      return;
    }

    const margin = Math.max(SPELL_WINDOW_ROWS, last - first);
    const from = Math.max(0, first - margin);
    const to = Math.min(this.#rows.length - 1, last + margin);
    const startOffset = this.#lineStarts[from];
    const endOffset = this.#lineStarts[to + 1] ?? Infinity;

    highlight.clear();
    this.#spellSuppressed = null;

    for (const entry of this.#spellEntries) {
      entry.range = null;

      if (entry.start < startOffset || entry.start >= endOffset) {
        continue;
      }

      const line = this.#lineIndexAt(entry.start);
      const lineStart = this.#lineStarts[line];

      entry.range = this.#rangeWithinRow(
        this.#rows[line],
        entry.start - lineStart,
        entry.end - lineStart,
      );

      if (entry.range) {
        highlight.add(entry.range);
      }
    }

    this.#spellPainted = { from, to };
    this.#syncSpellSuppression();
  }

  /** Brings underlines to the part of the document that was scrolled to. */
  #scheduleSpellPaint() {
    if (this.#spellEntries.length === 0 || this.#isSpellPaintQueued) {
      return;
    }

    this.#isSpellPaintQueued = true;
    requestAnimationFrame(() => {
      this.#isSpellPaintQueued = false;
      this.#paintSpellWindow();
    });
  }

  /** Hides the underline of the word the caret is in, shows it elsewhere. */
  #syncSpellSuppression() {
    const highlight = getSpellHighlight();

    if (!highlight || this.#spellEntries.length === 0) {
      return;
    }

    const { selectionStart, selectionEnd } = this.#input;
    const caret = selectionStart === selectionEnd ? selectionEnd : -1;
    const inside = this.#spellEntries.find((entry) => {
      return entry.start <= caret && caret <= entry.end;
    });

    const entry = inside || null;

    if (entry === this.#spellSuppressed) {
      return;
    }

    if (this.#spellSuppressed?.range) {
      highlight.add(this.#spellSuppressed.range);
    }

    if (entry?.range) {
      highlight.delete(entry.range);
    }

    this.#spellSuppressed = entry;
  }

  // ---------- Keeping the caret visible ----------

  /** Finds the on-screen rectangle of the caret, using the row's text nodes. */
  #caretRectangle() {
    const caret = this.#input.selectionEnd;
    const lineIndex = this.#lineIndexAt(caret);
    const row = this.#rows[lineIndex];
    const column = caret - this.#lineStarts[lineIndex];

    if (!row) {
      return null;
    }

    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let remaining = column;
    let node = walker.nextNode();

    while (node && remaining > node.length) {
      remaining -= node.length;
      node = walker.nextNode();
    }

    if (!node) {
      return row.getBoundingClientRect();
    }

    const range = document.createRange();
    range.setStart(node, remaining);
    range.collapse(true);

    const rectangles = range.getClientRects();

    return rectangles.length > 0 ? rectangles[0] : row.getBoundingClientRect();
  }

  #scrollCaretIntoView() {
    const caret = this.#caretRectangle();
    if (!caret) {
      return;
    }

    const view = this.#scroller.getBoundingClientRect();

    // Keep a margin around the caret; more on the left, where the gutter is.
    const margin = SCROLL_MARGIN_PX;
    const top = view.top + margin;
    const bottom = view.bottom - margin;
    const left = view.left + margin * 3;
    const right = view.right - margin;

    if (caret.top < top) {
      this.#scroller.scrollTop -= top - caret.top;
    } else if (caret.bottom > bottom) {
      this.#scroller.scrollTop += caret.bottom - bottom;
    }

    if (caret.left < left) {
      this.#scroller.scrollLeft -= left - caret.left;
    } else if (caret.right > right) {
      this.#scroller.scrollLeft += caret.right - right;
    }
  }
}
