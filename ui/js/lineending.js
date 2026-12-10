// lineending.js: line endings of a document, with no DOM.
//
// The editor always works with "\n". A document remembers the style its file
// used (`\n`, `\r\n` or `\r`) and puts it back when it is written to disk.

export const LF = '\n';
export const CRLF = '\r\n';
export const CR = '\r';

const LABELS = new Map([
  [LF, 'LF'],
  [CRLF, 'CRLF'],
  [CR, 'CR'],
]);

/** The line endings that can be chosen, as `{ value, label }`. */
export const LINE_ENDINGS = [...LABELS].map(([value, label]) => ({
  value,
  label,
}));

/** True for `\n`, `\r\n` and `\r`. */
export function isLineEnding(value) {
  return LABELS.has(value);
}

/** The short name of a line ending: "LF", "CRLF" or "CR". */
export function lineEndingLabel(ending) {
  return LABELS.get(ending) || 'LF';
}

/** The line ending for a setting value such as "crlf"; LF if unknown. */
export function lineEndingFromName(name) {
  const lower = String(name).toLowerCase();

  for (const [value, label] of LABELS) {
    if (label.toLowerCase() === lower) {
      return value;
    }
  }

  return LF;
}

/** Counts each style of line ending: `{ lf, crlf, cr }`. */
export function countLineEndings(text) {
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/(?<!\r)\n/g) || []).length;
  const cr = (text.match(/\r(?!\n)/g) || []).length;

  return { lf, crlf, cr };
}

/**
 * Works out which line ending a file uses. The most common style wins, and
 * `isMixed` is true when more than one style is present. A file with no line
 * breaks gets `fallback`.
 *
 * Returns `{ ending, isMixed, counts }`.
 */
export function detectLineEnding(text, fallback = LF) {
  const counts = countLineEndings(text);
  const styles = [
    [LF, counts.lf],
    [CRLF, counts.crlf],
    [CR, counts.cr],
  ];

  const used = styles.filter(([, count]) => count > 0);

  if (used.length === 0) {
    return { ending: fallback, isMixed: false, counts };
  }

  // On a tie the first style in the list wins, which keeps the result stable.
  const [ending] = used.reduce((best, style) => {
    return style[1] > best[1] ? style : best;
  });

  return { ending, isMixed: used.length > 1, counts };
}

/** Converts every style of line ending to "\n". */
export function normalizeLineEndings(text) {
  return text.replace(/\r\n?/g, '\n');
}

/** Converts text that uses "\n" to use `ending` instead. */
export function applyLineEnding(text, ending) {
  if (ending === LF) {
    return text;
  }

  return text.replace(/\n/g, ending);
}

/** A sentence that describes mixed endings, for a tooltip. */
export function describeCounts(counts) {
  const parts = [];

  if (counts.lf > 0) {
    parts.push(`${counts.lf} LF`);
  }

  if (counts.crlf > 0) {
    parts.push(`${counts.crlf} CRLF`);
  }

  if (counts.cr > 0) {
    parts.push(`${counts.cr} CR`);
  }

  return parts.join(', ');
}
