// mdhighlight.js: syntax highlighting for the Markdown editor.
//
// `highlightMarkdown(text)` returns one entry per line:
//
//   { html, className }
//
// `html` is the line with <span class="t-*"> wrappers, and `className` styles
// the whole row (headings, quotes, code, ...).
//
// INVARIANT: the text content of `html` is exactly the input line. The editor
// draws this HTML underneath a transparent <textarea>, so any change to the
// text (even a dropped space) would put the caret in the wrong place.

import { highlightCode } from './codehl.js';

// ---------- Helpers ----------

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

function escapeHTML(text) {
  return text.replace(/[&<>"]/g, (char) => HTML_ESCAPES[char]);
}

function wrap(className, text) {
  if (text === '') {
    return '';
  }

  return `<span class="${className}">${escapeHTML(text)}</span>`;
}

// ---------- Inline ----------

// Each rule is a named alternative in one combined pattern. `format` receives
// the matched text and returns its HTML; it may call `highlightInline` again
// for the text between the markers.
const INLINE_RULES = [
  {
    name: 'code',
    source: '(?<ticks>`+)(?!`).+?(?<!`)\\k<ticks>(?!`)',
    format: (text) => wrap('t-code', text),
  },
  {
    name: 'escape',
    source: '\\\\[\\\\`*_{}\\[\\]()#+\\-.!|~<>=^]',
    format: (text) => wrap('t-escape', text),
  },
  {
    name: 'link',
    source: '!?\\[[^\\]]*\\]\\([^)\\s]*(?:\\s+"[^"]*")?\\)',
    format: formatLink,
  },
  {
    name: 'reference',
    source: '!?\\[[^\\]]+\\]\\[[^\\]]*\\]',
    format: (text) => wrap('t-link', text),
  },
  {
    name: 'footnote',
    source: '\\[\\^[^\\]]+\\]',
    format: (text) => wrap('t-footnote', text),
  },
  {
    name: 'html',
    source: '<\\/?[A-Za-z][^>]*>|<!--.*?-->',
    format: (text) => wrap('t-html', text),
  },
  {
    name: 'url',
    source: '<https?:[^>\\s]+>|https?:\\/\\/[^\\s<>)\\]]+',
    format: (text) => wrap('t-url', text),
  },
  {
    name: 'strong',
    source:
      '\\*\\*(?=\\S).+?(?<=\\S)\\*\\*' +
      '|(?<!\\w)__(?=\\S).+?(?<=\\S)__(?!\\w)',
    format: (text) => formatEmphasis('t-strong', text, 2),
  },
  {
    name: 'emphasis',
    source:
      '(?<![\\w*])\\*(?=[^\\s*]).+?(?<=[^\\s*])\\*(?!\\*)' +
      '|(?<!\\w)_(?=[^\\s_]).+?(?<=[^\\s_])_(?!\\w)',
    format: (text) => formatEmphasis('t-em', text, 1),
  },
  {
    name: 'strike',
    source: '~~(?=\\S).+?(?<=\\S)~~',
    format: (text) => formatEmphasis('t-strike', text, 2),
  },
  {
    name: 'mark',
    source: '==(?=\\S).+?(?<=\\S)==',
    format: (text) => formatEmphasis('t-mark', text, 2),
  },
  {
    name: 'insert',
    source: '\\+\\+(?=\\S).+?(?<=\\S)\\+\\+',
    format: (text) => formatEmphasis('t-insert', text, 2),
  },
];

const INLINE_PATTERN = new RegExp(
  INLINE_RULES.map((rule) => `(?<${rule.name}>${rule.source})`).join('|'),
  'g',
);

/** `**bold**`: dim markers around highlighted inner text. */
function formatEmphasis(className, text, markerLength) {
  const marker = text.slice(0, markerLength);
  const inner = text.slice(markerLength, text.length - markerLength);

  return (
    wrap('t-marker', marker) +
    `<span class="${className}">${highlightInline(inner)}</span>` +
    wrap('t-marker', marker)
  );
}

const LINK_PARTS = /^(!?\[)([^\]]*)(\]\()([^)\s]*)(.*)(\))$/s;

/** `[text](url "title")`: bracket, text, bracket, url, title, bracket. */
function formatLink(text) {
  const parts = LINK_PARTS.exec(text);
  if (!parts) {
    return wrap('t-link', text);
  }

  const [, open, label, middle, url, title, close] = parts;

  return (
    wrap('t-marker', open) +
    `<span class="t-link-text">${highlightInline(label)}</span>` +
    wrap('t-marker', middle) +
    wrap('t-url', url) +
    wrap('t-string', title) +
    wrap('t-marker', close)
  );
}

/** Finds which inline rule produced a match. */
function matchedRule(match) {
  return INLINE_RULES.find((rule) => match.groups[rule.name] !== undefined);
}

/** Highlights inline Markdown in a piece of text. */
export function highlightInline(text) {
  // A fresh copy: the pattern is global, and this function is re-entered
  // for the text inside emphasis and links.
  const pattern = new RegExp(INLINE_PATTERN);

  let output = '';
  let lastIndex = 0;
  let match = pattern.exec(text);

  while (match) {
    output += escapeHTML(text.slice(lastIndex, match.index));
    output += matchedRule(match).format(match[0]);
    lastIndex = match.index + match[0].length;

    match = pattern.exec(text);
  }

  return output + escapeHTML(text.slice(lastIndex));
}

// ---------- Block lines ----------

const HEADING = /^( {0,3})(#{1,6})(\s+|$)(.*?)(\s+#+\s*)?$/;
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^((?:\s*>)+)(\s?)(.*)$/;
const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(\[[ xX]\](?=\s|$))?/;
const FOOTNOTE_DEFINITION = /^(\[\^[^\]]+\]:)(.*)$/;
const LINK_DEFINITION = /^( {0,3}\[[^\]]+\]:)(\s*)(\S*)(.*)$/;
const ABBREVIATION_DEFINITION = /^(\*\[[^\]]+\]:)(.*)$/;
const DEFINITION_MARKER = /^( {0,3}:)(\s+)(.*)$/;
const TABLE_ROW = /^\s*\|.*|.*\|\s*$/;
const TABLE_DELIMITER = /^\s*\|?(?:\s*:?-+:?\s*\|)+(?:\s*:?-+:?)?\s*$/;
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const FRONT_MATTER_FENCE = /^(---|\.\.\.)\s*$/;

function highlightHeading(match) {
  const [, indent, hashes, gap, text, closing = ''] = match;
  const level = hashes.length;

  return {
    html:
      escapeHTML(indent) +
      wrap('t-marker', hashes) +
      escapeHTML(gap) +
      `<span class="t-heading t-h${level}">${highlightInline(text)}</span>` +
      wrap('t-marker', closing),
    className: `line-heading line-h${level}`,
  };
}

function highlightTableLine(line) {
  const isDelimiter = TABLE_DELIMITER.test(line);
  const cells = line.split(/(\|)/).map((part) => {
    if (part === '|') {
      return wrap('t-marker', part);
    }

    return isDelimiter ? wrap('t-marker', part) : highlightInline(part);
  });

  return { html: cells.join(''), className: 'line-table' };
}

/**
 * Highlights one line outside code, returning `{ html, className }`.
 * Quotes call this again for the text after their `>` markers.
 */
function highlightBlockLine(line) {
  const heading = HEADING.exec(line);
  if (heading) {
    return highlightHeading(heading);
  }

  if (RULE.test(line) || SETEXT_UNDERLINE.test(line)) {
    return { html: wrap('t-marker', line), className: 'line-rule' };
  }

  const quote = QUOTE.exec(line);
  if (quote) {
    const inner = highlightBlockLine(quote[3]);

    return {
      html: wrap('t-quote-marker', quote[1] + quote[2]) + inner.html,
      className: `line-quote ${inner.className}`.trim(),
    };
  }

  const item = LIST_ITEM.exec(line);
  if (item) {
    const [whole, indent, marker, gap, task] = item;
    const rest = line.slice(whole.length);

    return {
      html:
        escapeHTML(indent) +
        wrap('t-list-marker', marker) +
        escapeHTML(gap) +
        wrap('t-task', task || '') +
        highlightInline(rest),
      className: '',
    };
  }

  return highlightDefinitionLine(line);
}

/** Footnote, reference, abbreviation and definition-list lines. */
function highlightDefinitionLine(line) {
  const footnote = FOOTNOTE_DEFINITION.exec(line);
  if (footnote) {
    return {
      html: wrap('t-footnote', footnote[1]) + highlightInline(footnote[2]),
      className: '',
    };
  }

  const abbreviation = ABBREVIATION_DEFINITION.exec(line);
  if (abbreviation) {
    return {
      html: wrap('t-footnote', abbreviation[1]) + escapeHTML(abbreviation[2]),
      className: '',
    };
  }

  const reference = LINK_DEFINITION.exec(line);
  if (reference) {
    const [, label, gap, url, rest] = reference;

    return {
      html:
        wrap('t-link', label) +
        escapeHTML(gap) +
        wrap('t-url', url) +
        wrap('t-string', rest),
      className: '',
    };
  }

  const definition = DEFINITION_MARKER.exec(line);
  if (definition) {
    return {
      html:
        wrap('t-list-marker', definition[1]) +
        escapeHTML(definition[2]) +
        highlightInline(definition[3]),
      className: '',
    };
  }

  if (line.includes('|') && TABLE_ROW.test(line)) {
    return highlightTableLine(line);
  }

  return { html: highlightInline(line), className: '' };
}

// ---------- Document ----------

/** Finds the line that closes front matter at the top of the document. */
function frontMatterEnd(lines) {
  if (lines[0] === undefined || lines[0].trimEnd() !== '---') {
    return -1;
  }

  for (let idx = 1; idx < lines.length; idx++) {
    if (FRONT_MATTER_FENCE.test(lines[idx])) {
      return idx;
    }
  }

  return -1;
}

/** Highlights a whole document, one `{ html, className }` per line. */
// ---------- Remembering lines ----------

// A line is highlighted from its own text alone (the only state is whether
// it is inside front matter or a code fence, and that is decided before the
// line is looked at). So a result can be reused whenever the same line comes
// round again, which turns a keystroke from "highlight the whole document"
// into "highlight the line that changed".

/** The most characters of source whose results are kept. */
export const CACHE_LIMIT_CHARS = 2_000_000;

function createLineCache() {
  let results = new Map();
  let characters = 0;

  return (key, compute) => {
    const known = results.get(key);

    if (known) {
      return known;
    }

    const result = compute();

    // Start again rather than track which entry is oldest: the lines of
    // the document being edited are put straight back by the next call.
    if (characters + key.length > CACHE_LIMIT_CHARS) {
      results = new Map();
      characters = 0;
    }

    results.set(key, result);
    characters += key.length;

    return result;
  };
}

const rememberBlockLine = createLineCache();
const rememberCodeLine = createLineCache();

/**
 * Highlights Markdown source, one entry per line: `{ html, className }`.
 * The results are shared between calls, so callers must not change them.
 */
export function highlightMarkdown(text) {
  const lines = text.split('\n');
  const metaEnd = frontMatterEnd(lines);
  const result = [];
  let fence = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];

    if (idx <= metaEnd) {
      result.push({ html: wrap('t-meta', line), className: 'line-meta' });
      continue;
    }

    const fenceMatch = FENCE.exec(line);

    if (fence) {
      const closes =
        fenceMatch &&
        fenceMatch[2][0] === fence.char &&
        fenceMatch[2].length >= fence.length &&
        fenceMatch[3].trim() === '';

      if (closes) {
        result.push({ html: wrap('t-fence', line), className: 'line-code' });
        fence = null;
      } else {
        result.push(
          rememberCodeLine(`${fence.language}\n${line}`, () => ({
            html: highlightCode(line, fence.language),
            className: 'line-code',
          })),
        );
      }
      continue;
    }

    const opensFence =
      fenceMatch && !(fenceMatch[2][0] === '`' && fenceMatch[3].includes('`'));

    if (opensFence) {
      fence = {
        char: fenceMatch[2][0],
        length: fenceMatch[2].length,
        language: fenceMatch[3].trim().split(/\s+/)[0],
      };
      result.push({ html: wrap('t-fence', line), className: 'line-code' });
      continue;
    }

    result.push(rememberBlockLine(line, () => highlightBlockLine(line)));
  }

  return result;
}
