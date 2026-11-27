// find.js: the logic behind Find, Replace and Find All. No DOM.
//
// A search is a `query` string plus `options`:
//
//   matchCase   upper and lower case are different
//   wholeWord   only match whole words
//   useRegex    the query is a regular expression
//
// Positions are offsets into the text, as used by the editor's selection.

/** The options a search starts with. */
export const DEFAULT_FIND_OPTIONS = {
  matchCase: false,
  wholeWord: false,
  useRegex: false,
};

/** The most matches collected; more than this is not useful to show. */
export const MAX_MATCHES = 10000;

// A "word" is letters, digits and underscores: in any language when the
// pattern can use Unicode, and ASCII only for the fallback below.
const WORD_BOUNDARIES = {
  unicode: { before: '(?<![\\p{L}\\p{N}_])', after: '(?![\\p{L}\\p{N}_])' },
  ascii: { before: '(?<![A-Za-z0-9_])', after: '(?![A-Za-z0-9_])' },
};

// ---------- Building the pattern ----------

function escapeForPattern(text) {
  return text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}

/** Wraps the pattern source for "whole word", if that option is on. */
function withWordBoundaries(source, options, boundaries) {
  if (!options.wholeWord) {
    return source;
  }

  return `${boundaries.before}(?:${source})${boundaries.after}`;
}

/**
 * Turns a query and options into a global regular expression.
 * Returns `{ pattern, error }`; `pattern` is null for an empty or invalid
 * query, and `error` then says why (it is '' for an empty query).
 */
export function buildPattern(query, options) {
  if (query === '') {
    return { pattern: null, error: '' };
  }

  const source = options.useRegex ? query : escapeForPattern(query);
  const flags = `gm${options.matchCase ? '' : 'i'}`;

  // The "u" flag gives \p{...} and better case folding, but is stricter about
  // syntax, so a hand-written regex that fails with it is tried without.
  try {
    const boundaries = WORD_BOUNDARIES.unicode;
    const unicode = withWordBoundaries(source, options, boundaries);

    return { pattern: new RegExp(unicode, `${flags}u`), error: '' };
  } catch (err) {
    if (!options.useRegex) {
      return { pattern: null, error: err.message };
    }
  }

  try {
    const ascii = withWordBoundaries(source, options, WORD_BOUNDARIES.ascii);

    return { pattern: new RegExp(ascii, flags), error: '' };
  } catch (err) {
    return { pattern: null, error: err.message };
  }
}

// ---------- Scanning ----------

/** Calls `visit(match)` for every non-empty match, until it returns false. */
function scan(text, pattern, visit) {
  pattern.lastIndex = 0;

  let match = pattern.exec(text);

  while (match) {
    if (match[0] === '') {
      // An empty match would never advance on its own.
      pattern.lastIndex++;
    } else if (visit(match) === false) {
      return;
    }

    match = pattern.exec(text);
  }
}

/**
 * Finds all matches of the query in the text.
 * Returns `{ matches, error, isTruncated }`, where each match is
 * `{ start, end }`.
 */
export function findAll(text, query, options, limit = MAX_MATCHES) {
  const { pattern, error } = buildPattern(query, options);
  const matches = [];
  let isTruncated = false;

  if (!pattern) {
    return { matches, error, isTruncated };
  }

  scan(text, pattern, (match) => {
    if (matches.length >= limit) {
      isTruncated = true;

      return false;
    }

    matches.push({ start: match.index, end: match.index + match[0].length });

    return true;
  });

  return { matches, error, isTruncated };
}

// ---------- Replacing ----------

/**
 * Expands `$1`, `$&`, `$$` and `$<name>` in a replacement, for a regular
 * expression match. In a plain search the replacement is used as written.
 */
function expandTemplate(template, match, options) {
  if (!options.useRegex) {
    return template;
  }

  return template.replace(/\$(\$|&|\d{1,2}|<[^>]+>)/g, (token, code) => {
    if (code === '$') {
      return '$';
    }

    if (code === '&') {
      return match[0];
    }

    if (code.startsWith('<')) {
      const groups = match.groups || {};

      return groups[code.slice(1, -1)] ?? '';
    }

    const group = Number(code);

    return group >= 1 && group < match.length ? match[group] ?? '' : token;
  });
}

/**
 * The text that replaces one match (`{ start, end }`) found in `text`.
 */
export function replacementFor(text, match, query, options, template) {
  const { pattern } = buildPattern(query, options);
  if (!pattern) {
    return template;
  }

  // Match again at exactly this position to get the capture groups.
  const flags = `${pattern.flags.replace('g', '')}y`;
  const sticky = new RegExp(pattern.source, flags);

  sticky.lastIndex = match.start;
  const found = sticky.exec(text);

  return found ? expandTemplate(template, found, options) : template;
}

/**
 * Replaces every match. Returns `{ text, count }` with the new text and the
 * number of replacements made.
 */
export function replaceAll(text, query, options, template) {
  const { pattern } = buildPattern(query, options);
  if (!pattern) {
    return { text, count: 0 };
  }

  let output = '';
  let lastIndex = 0;
  let count = 0;

  scan(text, pattern, (match) => {
    output += text.slice(lastIndex, match.index);
    output += expandTemplate(template, match, options);
    lastIndex = match.index + match[0].length;
    count++;

    return true;
  });

  return { text: output + text.slice(lastIndex), count };
}

// ---------- Moving between matches ----------

/**
 * Picks the match to go to from the caret `offset`: the first one that starts
 * at or after it (forward), or the last one that starts before it (backward).
 * Wraps around the document. Returns -1 when there are no matches.
 */
export function nextMatchIndex(matches, offset, direction) {
  if (matches.length === 0) {
    return -1;
  }

  if (direction >= 0) {
    const index = matches.findIndex((match) => match.start >= offset);

    return index < 0 ? 0 : index;
  }

  for (let idx = matches.length - 1; idx >= 0; idx--) {
    if (matches[idx].start < offset) {
      return idx;
    }
  }

  return matches.length - 1;
}

// ---------- Describing matches ----------

/**
 * For the Find All panel: where each match is, with the text of its line.
 * Returns `{ line, column, lineText, start, end }` per match, with one-based
 * line and column numbers; `start`/`end` are the match's offsets in the text.
 */
export function describeMatches(text, matches) {
  const lineStarts = [0];
  let newline = text.indexOf('\n');

  while (newline >= 0) {
    lineStarts.push(newline + 1);
    newline = text.indexOf('\n', newline + 1);
  }

  let lineIndex = 0;

  return matches.map((match) => {
    while (
      lineIndex + 1 < lineStarts.length &&
      lineStarts[lineIndex + 1] <= match.start
    ) {
      lineIndex++;
    }

    const lineStart = lineStarts[lineIndex];
    const newline = text.indexOf('\n', lineStart);
    const lineEnd = newline < 0 ? text.length : newline;

    return {
      line: lineIndex + 1,
      column: match.start - lineStart + 1,
      lineText: text.slice(lineStart, lineEnd),
      start: match.start,
      end: match.end,
    };
  });
}
