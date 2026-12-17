// spellwords.js: finds the words in a Markdown document that are worth
// spell checking, with no DOM.
//
// `findWords(text)` returns `{ word, start, end }` for each word, where
// `start` and `end` are offsets into `text`. Anything that is not ordinary
// prose is left out: code, front matter, link addresses, HTML tags, and
// "words" that are really identifiers, numbers or acronyms.

// Text that is never checked. Each pattern is tried on a line at a time
// (except the fences and front matter, which span lines and are handled
// separately), and every match is blanked out before words are looked for.
const SKIPPED_PATTERNS = [
  // `code` and ``code with ` inside``
  /(`+)(?!`).+?(?<!`)\1(?!`)/g,
  // The address part of [text](address "title") and ![alt](address)
  /\]\([^)]*\)/g,
  // A reference definition: [id]: address "title"
  /^\s{0,3}\[[^\]]+\]:\s*\S+(\s+("[^"]*"|'[^']*'|\([^)]*\)))?/g,
  // [^footnote-id] and :emoji_shortcodes:
  /\[\^[^\]]+\]/g,
  /:[a-z0-9_+-]+:/g,
  // Web and email addresses
  /\b(?:https?|ftp|mailto):\S+/g,
  /\bwww\.\S+/g,
  /\S+@\S+\.\S+/g,
  // HTML tags and comments, and character references such as &amp;
  /<!--.*?-->/g,
  /<\/?[A-Za-z][^>]*>/g,
  /&#?\w+;/g,
  // Backslash escapes (a backslash before punctuation)
  /\\[!-/:-@[-`{-~]/g,
];

// A word is letters (any language), possibly with apostrophes inside it.
// Digits and underscores are included in the chunk so that "h2o", "3rd" and
// "snake_case" can be recognised as not words and skipped whole.
const CHUNK = /[\p{L}\p{N}_][\p{L}\p{N}\p{M}_'’]*/gu;

/** Replaces `[start, end)` of `units` (an array) with spaces. */
function blank(units, start, end) {
  for (let index = start; index < end; index++) {
    if (units[index] !== '\n') {
      units[index] = ' ';
    }
  }
}

/**
 * Blanks out the lines that are not prose: front matter at the top, fenced
 * code blocks, and indented code blocks. It works through the lines as
 * `{ start, text }` so offsets can be worked out. `units` holds the text as
 * UTF-16 units, so every offset matches a string index.
 */
function blankBlocks(text, units) {
  const lines = [];
  let offset = 0;

  for (const line of text.split('\n')) {
    lines.push({ start: offset, text: line });
    offset += line.length + 1;
  }

  let fence = null;
  let previousBlank = true;

  for (const line of lines) {
    const content = line.text;
    const end = line.start + content.length;
    let skip = false;

    if (fence) {
      skip = true;

      const closing = new RegExp(`^\\s{0,3}${fence}{3,}\\s*$`);

      if (closing.test(content)) {
        fence = null;
      }
    } else if (/^\s{0,3}(`{3,}|~{3,})/.test(content)) {
      fence = content.trim()[0];
      skip = true;
    } else if (
      previousBlank &&
      /^( {4}|\t)/.test(content) &&
      !/^\s*([-*+]|\d+[.)])\s/.test(content)
    ) {
      skip = true;
    }

    if (skip) {
      blank(units, line.start, end);
    }

    previousBlank = content.trim() === '';
  }

  blankFrontMatter(lines, units);
}

/** Blanks a `---` ... `---` block that starts on the very first line. */
function blankFrontMatter(lines, units) {
  if (lines.length === 0 || lines[0].text.trim() !== '---') {
    return;
  }

  for (let index = 1; index < lines.length; index++) {
    const marker = lines[index].text.trim();

    if (marker === '---' || marker === '...') {
      const last = lines[index];

      blank(units, 0, last.start + last.text.length);

      return;
    }
  }
}

/**
 * True for a chunk that is not an ordinary word: it has digits or an
 * underscore, is an ACRONYM, or has capitals inside it (camelCase).
 */
function isNotProse(chunk) {
  if (/[\p{N}_]/u.test(chunk)) {
    return true;
  }

  const letters = chunk.replace(/['’]/g, '');

  if (letters.length > 1 && letters === letters.toUpperCase()) {
    return letters !== letters.toLowerCase();
  }

  return /\p{Ll}\p{Lu}/u.test(letters);
}

/** Removes apostrophes from the ends of a chunk, adjusting `start`. */
function trimApostrophes(chunk, start) {
  const leading = chunk.match(/^['’]*/)[0].length;
  const trailing = chunk.match(/['’]*$/)[0].length;
  const word = chunk.slice(leading, chunk.length - trailing);

  return { word, start: start + leading };
}

/**
 * Returns the words of `text` to check, as `{ word, start, end }`.
 *
 * The text is blanked in place (keeping every offset the same) wherever it
 * is not prose, and the words are read from what is left.
 */
export function findWords(text) {
  const units = text.split('');

  blankBlocks(text, units);

  let blanked = units.join('');

  for (const pattern of SKIPPED_PATTERNS) {
    blanked = blanked.replace(pattern, (match) => {
      return match.replace(/[^\n]/g, ' ');
    });
  }

  const words = [];

  for (const match of blanked.matchAll(CHUNK)) {
    if (isNotProse(match[0])) {
      continue;
    }

    const { word, start } = trimApostrophes(match[0], match.index);

    if (word !== '') {
      words.push({ word, start, end: start + word.length });
    }
  }

  return words;
}
