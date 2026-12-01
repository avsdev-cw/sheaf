// format.js: the Markdown formatting commands behind the toolbar and the
// keyboard shortcuts.
//
// Every command is a pure function from the document text and the selection to
// an *edit*: replace `text[from, to)` with `insert`, then select
// `[selectStart, selectEnd)` in the new text. The editor applies the edit
// through the browser's editing machinery so that undo keeps working.

// ---------- Edits ----------

function createEdit(from, to, insert, selectStart, selectEnd) {
  return { from, to, insert, selectStart, selectEnd };
}

// ---------- Inline wrapping ----------

const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** Expands an empty selection to the word around the caret, if any. */
function expandToWord(text, start, end) {
  if (start !== end) {
    return { start, end };
  }

  let wordStart = start;
  let wordEnd = end;

  while (wordStart > 0 && WORD_CHAR.test(text[wordStart - 1])) {
    wordStart--;
  }

  while (wordEnd < text.length && WORD_CHAR.test(text[wordEnd])) {
    wordEnd++;
  }

  return { start: wordStart, end: wordEnd };
}

/** Reports whether `marker` surrounds [start, end) as a whole marker. */
function isSurroundedBy(text, start, end, marker) {
  const before = text.slice(start - marker.length, start);
  const after = text.slice(end, end + marker.length);

  if (before !== marker || after !== marker) {
    return false;
  }

  // `*` inside `**` is part of bold, not an italic marker.
  if (marker.length === 1) {
    const outerBefore = text[start - marker.length - 1];
    const outerAfter = text[end + marker.length];

    return outerBefore !== marker && outerAfter !== marker;
  }

  return true;
}

/**
 * Wraps the selection in `marker` (or removes the marker if it is already
 * there). With nothing selected, wraps the word at the caret, or inserts
 * `placeholder` between the markers.
 */
function wrapSelection(text, selection, marker, placeholder) {
  const { start: selectionStart, end: selectionEnd } = selection;
  const { start, end } = expandToWord(text, selectionStart, selectionEnd);
  const selected = text.slice(start, end);
  const size = marker.length;

  if (isSurroundedBy(text, start, end, marker)) {
    return createEdit(
      start - size,
      end + size,
      selected,
      start - size,
      end - size,
    );
  }

  const isWrapped =
    selected.length >= size * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker);
  if (isWrapped) {
    const inner = selected.slice(size, selected.length - size);

    return createEdit(start, end, inner, start, start + inner.length);
  }

  const content = selected === '' ? placeholder : selected;
  const insert = marker + content + marker;

  return createEdit(
    start,
    end,
    insert,
    start + size,
    start + size + content.length,
  );
}

// ---------- Links and images ----------

function insertLink(text, start, end, isImage) {
  const prefix = isImage ? '!' : '';
  const selected = text.slice(start, end);
  const isURL = /^(https?:\/\/|www\.)\S+$/i.test(selected);

  if (isURL) {
    // A selected URL becomes the link target; the caret goes to the text.
    const insert = `${prefix}[](${selected})`;
    const caret = start + prefix.length + 1;

    return createEdit(start, end, insert, caret, caret);
  }

  const placeholder = isImage ? 'alt text' : 'link text';
  const label = selected === '' ? placeholder : selected;
  const insert = `${prefix}[${label}](url)`;
  const urlStart = start + prefix.length + label.length + 3;

  return createEdit(start, end, insert, urlStart, urlStart + 3);
}

// ---------- Line prefixes ----------

/** Finds the start and end of the lines touched by the selection. */
function lineRange(text, start, end) {
  const from = text.lastIndexOf('\n', start - 1) + 1;

  // A selection that ends at the very start of a line excludes that line.
  const effectiveEnd = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const newline = text.indexOf('\n', effectiveEnd);
  const to = newline < 0 ? text.length : newline;

  return { from, to };
}

const LIST_MARKER = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
const QUOTE_MARKER = /^(\s*)>\s?/;
const HEADING_MARKER = /^(#{1,6})\s+/;

/**
 * Applies `transform` to each line the selection touches and selects the
 * resulting block. `transform(lines)` returns the new lines.
 */
function transformLines(text, start, end, transform) {
  const { from, to } = lineRange(text, start, end);
  const lines = text.slice(from, to).split('\n');
  const insert = transform(lines).join('\n');

  return createEdit(from, to, insert, from, from + insert.length);
}

/**
 * Starts a list or quote on blank lines: every selected line is blank, so
 * there is nothing to toggle. The caret ends up after the marker.
 */
function startOnBlankLines(text, start, end, marker) {
  const { from, to } = lineRange(text, start, end);
  const lines = text.slice(from, to).split('\n');
  const insert = lines.map((line) => line + marker).join('\n');
  const caret = from + insert.length;

  return createEdit(from, to, insert, caret, caret);
}

/** Reports whether the selected lines are all blank. */
function isBlankBlock(text, start, end) {
  const { from, to } = lineRange(text, start, end);

  return text.slice(from, to).trim() === '';
}

function stripListMarker(line) {
  return line.replace(LIST_MARKER, '$1');
}

/** Toggles a list style on the selected lines. `markerFor(n)` is the marker. */
function toggleList(text, start, end, markerFor, hasMarker) {
  if (isBlankBlock(text, start, end)) {
    return startOnBlankLines(text, start, end, markerFor(1));
  }

  return transformLines(text, start, end, (lines) => {
    const content = lines.filter((line) => line.trim() !== '');
    const allMarked = content.length > 0 && content.every(hasMarker);

    if (allMarked) {
      return lines.map(stripListMarker);
    }

    let number = 0;

    return lines.map((line) => {
      if (line.trim() === '') {
        return line;
      }

      number++;
      const bare = stripListMarker(line);
      const indent = /^\s*/.exec(bare)[0];

      return `${indent}${markerFor(number)}${bare.slice(indent.length)}`;
    });
  });
}

function toggleQuote(text, start, end) {
  if (isBlankBlock(text, start, end)) {
    return startOnBlankLines(text, start, end, '> ');
  }

  return transformLines(text, start, end, (lines) => {
    const content = lines.filter((line) => line.trim() !== '');
    const allQuoted =
      content.length > 0 && content.every((line) => QUOTE_MARKER.test(line));

    if (allQuoted) {
      return lines.map((line) => line.replace(QUOTE_MARKER, '$1'));
    }

    return lines.map((line) => {
      return line.trim() === '' ? line : `> ${line}`;
    });
  });
}

function setHeading(text, start, end, level) {
  return transformLines(text, start, end, (lines) => {
    const marker = '#'.repeat(level);
    const isAlreadySet = lines.every((line) => line.startsWith(`${marker} `));

    return lines.map((line) => {
      const bare = line.replace(HEADING_MARKER, '');

      return isAlreadySet ? bare : `${marker} ${bare}`;
    });
  });
}

// ---------- Blocks ----------

function insertCodeBlock(text, start, end) {
  const selected = text.slice(start, end);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const leading = start > lineStart ? '\n' : '';

  // With nothing selected the fence gets an empty line for the caret.
  const insert = `${leading}\`\`\`\n${selected}\n\`\`\`\n`;
  const bodyStart = start + leading.length + 4;

  return createEdit(start, end, insert, bodyStart, bodyStart + selected.length);
}

function insertRule(text, start, end) {
  const lineEnd = text.indexOf('\n', end);
  const position = lineEnd < 0 ? text.length : lineEnd;
  const insert = '\n\n---\n';

  return createEdit(
    position,
    position,
    insert,
    position + insert.length,
    position + insert.length,
  );
}

const TABLE_TEMPLATE = [
  '| Column 1 | Column 2 | Column 3 |',
  '| --- | --- | --- |',
  '|  |  |  |',
  '',
].join('\n');

function insertTable(text, start, end) {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const leading = start > lineStart ? '\n\n' : '';
  const insert = leading + TABLE_TEMPLATE;
  const headerStart = start + leading.length + 2;

  const headerEnd = headerStart + 'Column 1'.length;

  return createEdit(start, end, insert, headerStart, headerEnd);
}

// ---------- Public API ----------

/** Makes a command that wraps the selection in an inline marker. */
function wrapCommand(marker, placeholder) {
  return (text, start, end) => {
    return wrapSelection(text, { start, end }, marker, placeholder);
  };
}

function headingCommand(level) {
  return (text, start, end) => setHeading(text, start, end, level);
}

const IS_BULLET = /^\s*[-*+]\s+(?!\[[ xX]\])/;
const IS_NUMBERED = /^\s*\d+[.)]\s+/;
const IS_TASK = /^\s*[-*+]\s+\[[ xX]\]\s+/;

/** Makes a command that toggles a list style on the selected lines. */
function listCommand(markerFor, pattern) {
  return (text, start, end) => {
    const hasMarker = (line) => pattern.test(line);

    return toggleList(text, start, end, markerFor, hasMarker);
  };
}

const COMMANDS = {
  bold: wrapCommand('**', 'bold text'),
  italic: wrapCommand('*', 'italic text'),
  strike: wrapCommand('~~', 'strikethrough'),
  code: wrapCommand('`', 'code'),
  highlight: wrapCommand('==', 'highlight'),
  link: (text, start, end) => insertLink(text, start, end, false),
  image: (text, start, end) => insertLink(text, start, end, true),
  h1: headingCommand(1),
  h2: headingCommand(2),
  h3: headingCommand(3),
  bullet: listCommand(() => '- ', IS_BULLET),
  numbered: listCommand((number) => `${number}. `, IS_NUMBERED),
  task: listCommand(() => '- [ ] ', IS_TASK),
  quote: toggleQuote,
  codeblock: insertCodeBlock,
  rule: insertRule,
  table: insertTable,
};

/** The names of all formatting commands. */
export const FORMAT_COMMANDS = Object.keys(COMMANDS);

/**
 * Computes the edit for a formatting command, or null for an unknown name.
 * See the top of this file for the shape of an edit.
 */
export function applyFormat(command, text, selectionStart, selectionEnd) {
  const handler = COMMANDS[command];

  return handler ? handler(text, selectionStart, selectionEnd) : null;
}

// Typing one of these keys over a selection wraps it instead of replacing it.
const WRAP_KEYS = {
  '*': ['*', '*'],
  _: ['_', '_'],
  '`': ['`', '`'],
  '~': ['~', '~'],
  '"': ['"', '"'],
  '(': ['(', ')'],
  '[': ['[', ']'],
  '{': ['{', '}'],
};

/**
 * Computes the edit for typing `key` over a selection, which wraps the
 * selection and keeps it selected (so typing `*` twice makes bold). Returns
 * null if nothing is selected or the key is not a wrapping key.
 */
export function wrapTypedKey(text, start, end, key) {
  const pair = Object.hasOwn(WRAP_KEYS, key) ? WRAP_KEYS[key] : null;

  if (!pair || start === end) {
    return null;
  }

  const [open, close] = pair;
  const insert = open + text.slice(start, end) + close;
  const selectStart = start + open.length;

  return createEdit(start, end, insert, selectStart, selectStart + end - start);
}

// A list item that starts with a task box: `- [ ]`, `* [x]`, `1. [X]`.
const TASK_LINE =
  /^(\s*(?:>\s*)*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(\](?:\s|$))/;

/**
 * Ticks or unticks the task box on a zero-based line. Returns an edit
 * (`{ from, to, insert }`), or null if that line has no task box, which can
 * happen if the text changed after the preview was drawn.
 */
export function setTaskState(text, line, isChecked) {
  const lines = text.split('\n');
  const match = TASK_LINE.exec(lines[line] ?? '');

  if (!match) {
    return null;
  }

  let from = 0;

  for (let index = 0; index < line; index++) {
    from += lines[index].length + 1;
  }

  const boxAt = from + match[1].length;

  return { from: boxAt, to: boxAt + 1, insert: isChecked ? 'x' : ' ' };
}
