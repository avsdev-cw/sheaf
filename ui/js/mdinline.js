// mdinline.js: the inline-level Markdown parser and renderer.
//
// `renderInline` turns the text of a paragraph, heading or table cell into
// HTML. It scans the text once, producing a list of nodes:
//
//   { kind: 'text', value }        plain text, escaped on output
//   { kind: 'html', value }        finished HTML (a code span, a link, ...)
//   { kind: 'delimiter', ... }     a run of * _ ~ ^ = + that may become
//                                  emphasis; resolved afterwards
//
// Emphasis is resolved with the CommonMark delimiter-stack algorithm, extended
// with the Sheaf extension markers (strikethrough, sub/superscript, highlight
// and insertion) when the flavour enables them.

import { EMOJI } from './mdflavors.js';
import {
  HTML_ATTRIBUTE,
  escapeHTML,
  isEscapable,
  isPunctuation,
  isWhitespace,
  normalizeLabel,
  safeURL,
  unescapeMarkdown,
} from './mdutil.js';

// ---------- Patterns ----------

const AUTOLINK_URL = /^<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/;
const EMAIL_NAME = /[\w.!#$%&'*+/=?^`{|}~-]+/.source;
const EMAIL_HOST = /[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*/.source;
const AUTOLINK_EMAIL = new RegExp(`^<(${EMAIL_NAME}@${EMAIL_HOST})>`);
const ENTITY = new RegExp(
  '^&(?:#\\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});',
);
const LITERAL_URL = /^(?:https?:\/\/|www\.)[^\s<]+/i;
const EMOJI_SHORTCODE = /^:([a-z0-9_+-]+):/;
const FOOTNOTE_REFERENCE = /^\[\^([^\]\s]+)\]/;
const REFERENCE_LABEL = /^\[([^\]]*)\]/;

const INLINE_HTML = new RegExp(
  '^<(?:' +
    `[A-Za-z][A-Za-z0-9-]*(?:${HTML_ATTRIBUTE})*\\s*/?` +
    '|/[A-Za-z][A-Za-z0-9-]*\\s*' +
    '|!--[\\s\\S]*?--' +
    '|\\?[\\s\\S]*?\\?' +
    '|![A-Z]+\\s[^>]*' +
    ')>',
);

// ---------- Link destinations ----------

/**
 * Parses the part of an inline link after the `(`: the destination, an
 * optional title and the closing `)`. Returns null if it is not well formed.
 */
function parseLinkTail(text, start) {
  let idx = start;

  const skipWhitespace = () => {
    while (idx < text.length && /[ \t\n]/.test(text[idx])) {
      idx++;
    }
  };

  skipWhitespace();

  let href = '';

  if (text[idx] === '<') {
    const close = text.indexOf('>', idx);
    if (close < 0 || text.slice(idx, close).includes('\n')) {
      return null;
    }

    href = text.slice(idx + 1, close);
    idx = close + 1;
  } else {
    let depth = 0;
    const destinationStart = idx;

    while (idx < text.length) {
      const char = text[idx];

      if (char === '\\' && idx + 1 < text.length) {
        idx += 2;
        continue;
      }

      if (char === '(') {
        depth++;
      } else if (char === ')') {
        if (depth === 0) {
          break;
        }
        depth--;
      } else if (/\s/.test(char)) {
        break;
      }

      idx++;
    }

    if (depth !== 0) {
      return null;
    }

    href = text.slice(destinationStart, idx);
  }

  const afterDestination = idx;
  skipWhitespace();

  let title = null;
  const hasTitle = idx > afterDestination && /["'(]/.test(text[idx] || '');

  if (hasTitle) {
    const closer = text[idx] === '(' ? ')' : text[idx];
    let titleEnd = idx + 1;
    let titleText = '';

    while (titleEnd < text.length && text[titleEnd] !== closer) {
      if (text[titleEnd] === '\\' && titleEnd + 1 < text.length) {
        titleText += text[titleEnd + 1];
        titleEnd += 2;
        continue;
      }

      titleText += text[titleEnd];
      titleEnd++;
    }

    if (titleEnd >= text.length) {
      return null;
    }

    title = titleText;
    idx = titleEnd + 1;
    skipWhitespace();
  }

  if (text[idx] !== ')') {
    return null;
  }

  return { href: unescapeMarkdown(href), title, end: idx + 1 };
}

/** Trims punctuation that is probably not part of a bare URL. */
function trimLiteralURL(url) {
  let trimmed = url;

  for (;;) {
    const last = trimmed[trimmed.length - 1];
    const opens = (trimmed.match(/\(/g) || []).length;
    const closes = (trimmed.match(/\)/g) || []).length;

    if (/[?!.,:*_~'";]/.test(last)) {
      trimmed = trimmed.slice(0, -1);
    } else if (last === ')' && closes > opens) {
      trimmed = trimmed.slice(0, -1);
    } else {
      return trimmed;
    }
  }
}

// ---------- Emphasis ----------

/** The HTML tag for an extension marker run, or null if it has none. */
function extensionTag(char, count, features) {
  if (char === '~') {
    if (count === 2 && features.strike) {
      return 'del';
    }

    return count === 1 && features.sub ? 'sub' : null;
  }

  if (char === '^') {
    return count === 1 ? 'sup' : null;
  }

  if (char === '=') {
    return count === 2 ? 'mark' : null;
  }

  if (char === '+') {
    return count === 2 ? 'ins' : null;
  }

  return null;
}

function hasTextWhitespace(nodes, from, to) {
  for (let idx = from; idx < to; idx++) {
    if (nodes[idx].kind === 'text' && /\s/.test(nodes[idx].value)) {
      return true;
    }
  }

  return false;
}

/**
 * Can `opener` pair with `closer`? For `*` and `_` this applies the
 * "rule of three"; extension markers must be runs of exactly the same length.
 */
function canPair(nodes, openerIdx, closerIdx, features) {
  const opener = nodes[openerIdx];
  const closer = nodes[closerIdx];

  if (opener.kind !== 'delimiter' || opener.char !== closer.char) {
    return false;
  }

  if (!opener.canOpen || opener.count === 0) {
    return false;
  }

  if (closer.char === '*' || closer.char === '_') {
    const isMixed = opener.canClose || closer.canOpen;
    const sum = opener.originalCount + closer.originalCount;
    const bothMultiples =
      opener.originalCount % 3 === 0 && closer.originalCount % 3 === 0;

    return !(isMixed && sum % 3 === 0 && !bothMultiples);
  }

  if (opener.count !== closer.count) {
    return false;
  }

  if (!extensionTag(closer.char, closer.count, features)) {
    return false;
  }

  // Subscript and superscript may not contain whitespace.
  const isScript = closer.char === '~' || closer.char === '^';
  if (isScript && closer.count === 1) {
    return !hasTextWhitespace(nodes, openerIdx + 1, closerIdx);
  }

  return true;
}

/**
 * Turns matching delimiter runs into <em>, <strong> and the extension tags,
 * by inserting open and close tags into `nodes`. Unmatched delimiters are left
 * in place and become literal text when rendered.
 */
function resolveEmphasis(nodes, features) {
  let closerIdx = 0;

  while (closerIdx < nodes.length) {
    const closer = nodes[closerIdx];
    const isCloser =
      closer.kind === 'delimiter' && closer.canClose && closer.count > 0;

    if (!isCloser) {
      closerIdx++;
      continue;
    }

    let openerIdx = -1;
    for (let idx = closerIdx - 1; idx >= 0; idx--) {
      if (canPair(nodes, idx, closerIdx, features)) {
        openerIdx = idx;
        break;
      }
    }

    if (openerIdx < 0) {
      closerIdx++;
      continue;
    }

    const opener = nodes[openerIdx];
    const isExtension = closer.char !== '*' && closer.char !== '_';
    const used = isExtension
      ? closer.count
      : Math.min(opener.count, closer.count, 2);
    const strongOrEm = used === 2 ? 'strong' : 'em';
    const tag = isExtension
      ? extensionTag(closer.char, closer.count, features)
      : strongOrEm;

    // Delimiters between the pair can no longer match: they become text.
    for (let idx = openerIdx + 1; idx < closerIdx; idx++) {
      const between = nodes[idx];
      if (between.kind === 'delimiter') {
        const value = between.char.repeat(between.count);

        nodes[idx] = { kind: 'text', value };
      }
    }

    opener.count -= used;
    closer.count -= used;

    nodes.splice(closerIdx, 0, { kind: 'html', value: `</${tag}>` });
    nodes.splice(openerIdx + 1, 0, { kind: 'html', value: `<${tag}>` });

    // Skip past the two inserted tags, and past the closer if it is used up.
    closerIdx += closer.count === 0 ? 3 : 2;
  }
}

// ---------- Rendering nodes ----------

function renderText(value, state) {
  if (!state.abbreviationPattern) {
    return escapeHTML(value);
  }

  let output = '';
  let lastIndex = 0;

  for (const match of value.matchAll(state.abbreviationPattern)) {
    const title = escapeHTML(state.abbreviations[match[0]]);

    output += escapeHTML(value.slice(lastIndex, match.index));
    output += `<abbr title="${title}">${escapeHTML(match[0])}</abbr>`;
    lastIndex = match.index + match[0].length;
  }

  return output + escapeHTML(value.slice(lastIndex));
}

function renderNodes(nodes, state) {
  resolveEmphasis(nodes, state.features);

  let output = '';

  for (const node of nodes) {
    if (node.kind === 'html') {
      output += node.value;
    } else if (node.kind === 'delimiter') {
      output += escapeHTML(node.char.repeat(node.count));
    } else {
      output += renderText(node.value, state);
    }
  }

  return output;
}

// ---------- Parser ----------

class InlineParser {
  #text;
  #state;
  #features;
  #nodes = [];
  #brackets = [];
  #buffer = '';
  #position = 0;
  #delimiterChars = new Set(['*', '_']);

  constructor(text, state) {
    this.#text = text;
    this.#state = state;
    this.#features = state.features;

    if (this.#features.strike || this.#features.sub) {
      this.#delimiterChars.add('~');
    }

    if (this.#features.sup) {
      this.#delimiterChars.add('^');
    }

    if (this.#features.mark) {
      this.#delimiterChars.add('=');
    }

    if (this.#features.ins) {
      this.#delimiterChars.add('+');
    }
  }

  /** Scans the whole text and returns the rendered HTML. */
  run() {
    while (this.#position < this.#text.length) {
      const char = this.#text[this.#position];

      if (!this.#parseSpecial(char)) {
        this.#buffer += char;
        this.#position++;
      }
    }

    this.#flush();

    return renderNodes(this.#nodes, this.#state);
  }

  // ---------- Helpers ----------

  #flush() {
    if (this.#buffer !== '') {
      this.#nodes.push({ kind: 'text', value: this.#buffer });
      this.#buffer = '';
    }
  }

  #pushHTML(value) {
    this.#flush();
    this.#nodes.push({ kind: 'html', value });
  }

  #rest() {
    return this.#text.slice(this.#position);
  }

  /** Tries the construct that starts with `char`; true if it consumed input. */
  #parseSpecial(char) {
    switch (char) {
      case '\\':
        return this.#parseBackslash();

      case '`':
        return this.#parseCodeSpan();

      case '<':
        return this.#parseAngleBracket();

      case '&':
        return this.#parseEntity();

      case '!':
        return this.#parseImageOpen();

      case '[':
        return this.#parseBracketOpen();

      case ']':
        return this.#parseBracketClose();

      case ':':
        return this.#parseEmoji();

      case '\n':
        return this.#parseNewline();

      default:
        break;
    }

    if (this.#delimiterChars.has(char)) {
      return this.#parseDelimiterRun(char);
    }

    if ('hHwW'.includes(char)) {
      return this.#parseLiteralURL();
    }

    return false;
  }

  // ---------- Constructs ----------

  #parseBackslash() {
    const next = this.#text[this.#position + 1];

    if (next === '\n') {
      this.#pushHTML('<br>\n');
      this.#position += 2;
      this.#skipSpaces();

      return true;
    }

    if (isEscapable(next)) {
      this.#buffer += next;
      this.#position += 2;

      return true;
    }

    return false;
  }

  #skipSpaces() {
    while (this.#text[this.#position] === ' ') {
      this.#position++;
    }
  }

  #parseCodeSpan() {
    const text = this.#text;
    let runEnd = this.#position;

    while (text[runEnd] === '`') {
      runEnd++;
    }

    const runLength = runEnd - this.#position;
    let closeStart = -1;
    let search = runEnd;

    while (search < text.length) {
      const found = text.indexOf('`', search);
      if (found < 0) {
        break;
      }

      let foundEnd = found;
      while (text[foundEnd] === '`') {
        foundEnd++;
      }

      if (foundEnd - found === runLength) {
        closeStart = found;
        break;
      }

      search = foundEnd;
    }

    if (closeStart < 0) {
      // No matching run: the backticks are literal text.
      this.#buffer += text.slice(this.#position, runEnd);
      this.#position = runEnd;

      return true;
    }

    let code = text.slice(runEnd, closeStart).replace(/\n/g, ' ');
    const isPadded =
      code.startsWith(' ') && code.endsWith(' ') && /[^ ]/.test(code);
    if (isPadded) {
      code = code.slice(1, -1);
    }

    this.#pushHTML(`<code>${escapeHTML(code)}</code>`);
    this.#position = closeStart + runLength;

    return true;
  }

  #parseAngleBracket() {
    const rest = this.#rest();

    const url = AUTOLINK_URL.exec(rest);
    if (url) {
      const href = safeURL(url[1]);
      const label = escapeHTML(url[1]);

      const link = `<a href="${escapeHTML(href)}">${label}</a>`;

      this.#pushHTML(href ? link : label);
      this.#position += url[0].length;

      return true;
    }

    const email = AUTOLINK_EMAIL.exec(rest);
    if (email) {
      const address = escapeHTML(email[1]);

      this.#pushHTML(`<a href="mailto:${address}">${address}</a>`);
      this.#position += email[0].length;

      return true;
    }

    const html = INLINE_HTML.exec(rest);
    if (html) {
      this.#pushHTML(html[0]);
      this.#position += html[0].length;

      return true;
    }

    return false;
  }

  #parseEntity() {
    const slice = this.#text.slice(this.#position, this.#position + 40);
    const match = ENTITY.exec(slice);
    if (!match) {
      return false;
    }

    this.#pushHTML(match[0]);
    this.#position += match[0].length;

    return true;
  }

  #parseImageOpen() {
    if (this.#text[this.#position + 1] !== '[') {
      return false;
    }

    this.#flush();
    this.#brackets.push({
      nodeIndex: this.#nodes.length,
      isImage: true,
      isActive: true,
      position: this.#position,
    });
    this.#nodes.push({ kind: 'text', value: '![' });
    this.#position += 2;

    return true;
  }

  #parseFootnoteReference() {
    const slice = this.#text.slice(this.#position, this.#position + 200);
    const match = FOOTNOTE_REFERENCE.exec(slice);
    const label = match && match[1];

    if (!match || !this.#state.footnoteDefinitions.has(label)) {
      return false;
    }

    const { footnoteOrder, footnoteRefCounts } = this.#state;
    let order = footnoteOrder.indexOf(label);
    let anchorId;

    if (order < 0) {
      footnoteOrder.push(label);
      order = footnoteOrder.length - 1;
      anchorId = `fnref-${order + 1}`;
    } else {
      const count = (footnoteRefCounts[label] || 1) + 1;

      footnoteRefCounts[label] = count;
      anchorId = `fnref-${order + 1}-${count}`;
    }

    const number = order + 1;
    this.#pushHTML(
      '<sup class="fn-ref">' +
        `<a href="#fn-${number}" id="${anchorId}">${number}</a></sup>`,
    );
    this.#position += match[0].length;

    return true;
  }

  #parseBracketOpen() {
    if (this.#features.footnotes && this.#parseFootnoteReference()) {
      return true;
    }

    this.#flush();
    this.#brackets.push({
      nodeIndex: this.#nodes.length,
      isImage: false,
      isActive: true,
      position: this.#position,
    });
    this.#nodes.push({ kind: 'text', value: '[' });
    this.#position++;

    return true;
  }

  /** Looks up a `[label]` or `[text][label]` reference after the closer. */
  #findReference(bracket, closePosition) {
    const labelStart = bracket.position + (bracket.isImage ? 2 : 1);
    const labelText = this.#text.slice(labelStart, closePosition);
    const afterClose = closePosition + 1;
    const explicit = REFERENCE_LABEL.exec(this.#text.slice(afterClose));
    const { linkReferences } = this.#state;

    if (explicit) {
      const label = normalizeLabel(explicit[1] || labelText);
      const reference = linkReferences.get(label);

      return reference && {
        ...reference,
        end: afterClose + explicit[0].length,
      };
    }

    const reference = linkReferences.get(normalizeLabel(labelText));

    return reference && { ...reference, end: afterClose };
  }

  #parseBracketClose() {
    const bracket = this.#brackets.pop();
    if (!bracket || !bracket.isActive) {
      this.#buffer += ']';
      this.#position++;

      return true;
    }

    this.#flush();

    const afterClose = this.#position + 1;
    let target = null;

    if (this.#text[afterClose] === '(') {
      target = parseLinkTail(this.#text, afterClose + 1);
    }

    if (!target) {
      target = this.#findReference(bracket, this.#position);
    }

    if (!target) {
      this.#buffer += ']';
      this.#position++;

      return true;
    }

    // Everything after the opener becomes the link text (or image alt text).
    const innerNodes = this.#nodes.splice(bracket.nodeIndex + 1);
    this.#nodes.pop();
    const innerHTML = renderNodes(innerNodes, this.#state);
    const title = target.title ? ` title="${escapeHTML(target.title)}"` : '';

    if (bracket.isImage) {
      const alt = innerHTML.replace(/<[^>]*>/g, '');
      const src = escapeHTML(safeURL(target.href, true));

      const image = `<img src="${src}" alt="${alt}"${title}>`;

      this.#nodes.push({ kind: 'html', value: image });
    } else {
      const href = escapeHTML(safeURL(target.href));

      const link = `<a href="${href}"${title}>${innerHTML}</a>`;

      this.#nodes.push({ kind: 'html', value: link });

      // Links cannot contain other links.
      for (const outer of this.#brackets) {
        if (!outer.isImage) {
          outer.isActive = false;
        }
      }
    }

    this.#position = target.end;

    return true;
  }

  #parseDelimiterRun(char) {
    const text = this.#text;
    let runEnd = this.#position;

    while (text[runEnd] === char) {
      runEnd++;
    }

    const before = this.#position > 0 ? text[this.#position - 1] : undefined;
    const after = runEnd < text.length ? text[runEnd] : undefined;
    const flanking = this.#flanking(char, before, after);
    const count = runEnd - this.#position;

    this.#flush();
    this.#nodes.push({
      kind: 'delimiter',
      char,
      count,
      originalCount: count,
      canOpen: flanking.canOpen,
      canClose: flanking.canClose,
    });
    this.#position = runEnd;

    return true;
  }

  /** Decides whether a delimiter run can open and/or close emphasis. */
  #flanking(char, before, after) {
    if (char !== '*' && char !== '_') {
      return { canOpen: !isWhitespace(after), canClose: !isWhitespace(before) };
    }

    const isLeft =
      !isWhitespace(after) &&
      (!isPunctuation(after) || isWhitespace(before) || isPunctuation(before));
    const isRight =
      !isWhitespace(before) &&
      (!isPunctuation(before) || isWhitespace(after) || isPunctuation(after));

    if (char === '*') {
      return { canOpen: isLeft, canClose: isRight };
    }

    // Underscores inside words do not create emphasis.
    return {
      canOpen: isLeft && (!isRight || isPunctuation(before)),
      canClose: isRight && (!isLeft || isPunctuation(after)),
    };
  }

  #parseEmoji() {
    if (!this.#features.emoji) {
      return false;
    }

    const slice = this.#text.slice(this.#position, this.#position + 40);
    const match = EMOJI_SHORTCODE.exec(slice);
    if (!match || !EMOJI[match[1]]) {
      return false;
    }

    this.#pushHTML(EMOJI[match[1]]);
    this.#position += match[0].length;

    return true;
  }

  #parseLiteralURL() {
    const previous = this.#text[this.#position - 1];
    const isWordStart = this.#position === 0 || !/[\w/@.]/.test(previous);
    const isInLink = this.#brackets.length > 0;

    if (!this.#features.autolink || !isWordStart || isInLink) {
      return false;
    }

    const match = LITERAL_URL.exec(this.#rest());
    if (!match) {
      return false;
    }

    const url = trimLiteralURL(match[0]);
    if (url.length <= 4 || !/[.:]/.test(url)) {
      return false;
    }

    const href = /^www\./i.test(url) ? `http://${url}` : url;

    const safeHref = escapeHTML(safeURL(href));

    this.#pushHTML(`<a href="${safeHref}">${escapeHTML(url)}</a>`);
    this.#position += url.length;

    return true;
  }

  #parseNewline() {
    const trailing = /[ ]*$/.exec(this.#buffer)[0].length;

    if (trailing > 0) {
      this.#buffer = this.#buffer.slice(0, this.#buffer.length - trailing);
    }

    // Two or more trailing spaces make a hard line break.
    this.#pushHTML(trailing >= 2 ? '<br>\n' : '\n');
    this.#position++;
    this.#skipSpaces();

    return true;
  }
}

// ---------- Public API ----------

/** Renders the inline Markdown in `text` to HTML. */
export function renderInline(text, state) {
  return new InlineParser(text, state).run();
}
