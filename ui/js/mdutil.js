// mdutil.js: small helpers shared by the Markdown engine modules.

// ---------- HTML ----------

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

/** Escapes the characters that are special in HTML text and attributes. */
export function escapeHTML(text) {
  return text.replace(/[&<>"]/g, (char) => HTML_ESCAPES[char]);
}

// ---------- HTML patterns ----------

const ATTRIBUTE_NAME = String.raw`[A-Za-z_:][\w:.-]*`;
const UNQUOTED_VALUE = String.raw`[^\s"'=<>\x60]+`;
const ATTRIBUTE_VALUE = String.raw`(?:${UNQUOTED_VALUE}|'[^']*'|"[^"]*")`;

const ATTRIBUTE_ASSIGNMENT = String.raw`(?:\s*=\s*${ATTRIBUTE_VALUE})?`;

/** Regular expression source for one HTML attribute (with leading space). */
export const HTML_ATTRIBUTE =
  String.raw`\s+${ATTRIBUTE_NAME}${ATTRIBUTE_ASSIGNMENT}`;

// ---------- Lines ----------

/** Reports whether a line is empty or only whitespace. */
export function isBlank(line) {
  return /^[ \t]*$/.test(line);
}

/** Counts the leading spaces of a line (tabs are expanded beforehand). */
export function indentWidth(line) {
  let width = 0;

  while (line[width] === ' ') {
    width++;
  }

  return width;
}

/**
 * Replaces tabs in a line's leading whitespace with spaces, to the next
 * multiple of four columns, so that indentation can be measured in spaces.
 */
export function expandLeadingTabs(line) {
  if (!line.includes('\t')) {
    return line;
  }

  let expanded = '';
  let column = 0;
  let idx = 0;

  for (; idx < line.length; idx++) {
    const char = line[idx];

    if (char === ' ') {
      expanded += ' ';
      column++;
      continue;
    }

    if (char !== '\t') {
      break;
    }

    const width = 4 - (column % 4);
    expanded += ' '.repeat(width);
    column += width;
  }

  return expanded + line.slice(idx);
}

// ---------- Text ----------

const PUNCTUATION = /[\p{P}\p{S}]/u;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

/** Reports whether a character is whitespace (or the start/end of text). */
export function isWhitespace(char) {
  return char === undefined || char === '' || /\s/.test(char);
}

/** Reports whether a character is Unicode punctuation or a symbol. */
export function isPunctuation(char) {
  return char !== undefined && char !== '' && PUNCTUATION.test(char);
}

/** Reports whether a character is ASCII punctuation (can be escaped). */
export function isEscapable(char) {
  return char !== undefined && ASCII_PUNCTUATION.test(char);
}

/** Normalises a link reference label for case-insensitive matching. */
export function normalizeLabel(label) {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Removes the backslash from escaped punctuation: `\*` becomes `*`. */
export function unescapeMarkdown(text) {
  return text.replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

/** Turns heading text into a URL fragment, in the style GitHub uses. */
export function slugify(text) {
  return text
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[`*_~=+^]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

// ---------- URLs ----------

const SAFE_SCHEMES = ['http', 'https', 'mailto', 'tel', 'ftp'];
const SAFE_IMAGE_DATA = /^data:image\/(png|jpe?g|gif|webp|avif);/i;
const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const UNSAFE_URL_CHARS = /[^\w\-._~:/?#[\]@!$&'()*+,;=%]/g;

function percentEncode(url) {
  return url
    .replace(/%(?![0-9a-fA-F]{2})/g, '%25')
    .replace(UNSAFE_URL_CHARS, (char) => encodeURIComponent(char));
}

/**
 * Returns a URL that is safe to place in a link or image, or '' when its
 * scheme is not allowed (for example `javascript:`).
 */
export function safeURL(url, isImage = false) {
  const trimmed = url.trim();
  const withoutControls = trimmed.replace(/[\u0000- ]/g, '');
  const match = SCHEME.exec(withoutControls);

  if (!match) {
    return percentEncode(trimmed);
  }

  const scheme = match[1].toLowerCase();
  if (SAFE_SCHEMES.includes(scheme)) {
    return percentEncode(trimmed);
  }

  if (isImage && scheme === 'data' && SAFE_IMAGE_DATA.test(trimmed)) {
    return trimmed;
  }

  return '';
}
