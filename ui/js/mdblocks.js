// mdblocks.js: the block-level Markdown parser.
//
// `parseBlocks` turns lines of text into a list of block nodes (paragraphs,
// headings, lists, tables, ...). Container blocks (quotes, list items,
// footnotes) parse their contents by calling `parseBlocks` again on the lines
// with the container's prefix removed.
//
// Each block kind has a `parse…` function with the same shape:
//
//   parseX(source, index, state) -> { node, next } | null
//
// It returns null when the line at `index` does not start that kind of block.
// `node` may be null when the lines were consumed but produce no output (for
// example a link reference definition).

import {
  HTML_ATTRIBUTE,
  indentWidth,
  isBlank,
  normalizeLabel,
  slugify,
  unescapeMarkdown,
} from './mdutil.js';

// ---------- Line patterns ----------

const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)(.*)$/;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const BLOCK_QUOTE = /^ {0,3}>/;
const SETEXT_UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const FOOTNOTE_DEFINITION = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/;
const ABBREVIATION_DEFINITION = /^\*\[([^\]]+)\]:[ \t]*(.+)$/;
const DEFINITION_MARKER = /^ {0,3}:[ \t]+/;
const DEFINITION_START = /^ {0,3}:[ \t]+\S/;
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const FRONT_MATTER_END = /^(---|\.\.\.)\s*$/;
const CONTENTS_MARKER = /^(?:\[TOC\]|\[\[toc\]\])$/i;
const TASK_MARKER = /^\[([ xX])\](?:[ \t]+|$)/;

const LINK_DEFINITION = new RegExp(
  [
    '^ {0,3}\\[((?:[^\\]\\\\]|\\\\.)+)\\]:[ \\t]*',
    '(?:<([^>]*)>|(\\S+))',
    '(?:[ \\t]+(?:"([^"]*)"|\'([^\']*)\'|\\(([^)]*)\\)))?[ \\t]*$',
  ].join(''),
);

// ---------- HTML block detection ----------

const BLOCK_TAGS = [
  'address|article|aside|base|basefont|blockquote|body|caption|center|col',
  'colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer',
  'form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li',
  'link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|section',
  'source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul',
].join('|');

const RAW_TEXT_START = /^ {0,3}<(script|pre|style|textarea)(\s|>|$)/i;
const RAW_TEXT_END = /<\/(script|pre|style|textarea)>/i;
const COMMENT_START = /^ {0,3}<!--/;
const BLOCK_TAG_START = new RegExp(
  `^ {0,3}</?(?:${BLOCK_TAGS})(?:\\s|/?>|$)`,
  'i',
);

const COMPLETE_TAG_LINE = new RegExp(
  `^ {0,3}(?:<[A-Za-z][A-Za-z0-9-]*(?:${HTML_ATTRIBUTE})*\\s*/?>` +
    '|</[A-Za-z][A-Za-z0-9-]*\\s*>)\\s*$',
);

// The kinds follow the CommonMark spec: 1 raw text, 2 comment, 6 block tag,
// 7 a complete tag alone on a line (which cannot interrupt a paragraph).
function htmlBlockKind(line, isInParagraph) {
  if (RAW_TEXT_START.test(line)) {
    return 1;
  }

  if (COMMENT_START.test(line)) {
    return 2;
  }

  if (BLOCK_TAG_START.test(line)) {
    return 6;
  }

  if (!isInParagraph && COMPLETE_TAG_LINE.test(line)) {
    return 7;
  }

  return 0;
}

// ---------- Line classifiers ----------

/**
 * Describes a list marker at the start of a line, or returns null. `indent`
 * is the column where the item's content starts.
 */
function listMarker(line) {
  const match = /^( {0,3})(?:([-*+])|(\d{1,9})([.)]))(?= |\t|$)/.exec(line);
  if (!match) {
    return null;
  }

  const markerEnd = match[0].length;
  const rest = line.slice(markerEnd);
  const spaces = /^[ \t]*/.exec(rest)[0].length;
  const isEmpty = rest.trim() === '';

  // Five or more spaces after the marker means the content is indented code.
  const hasCodeIndent = isEmpty || spaces > 4;
  const contentIndent = hasCodeIndent ? markerEnd + 1 : markerEnd + spaces;

  return {
    isOrdered: match[3] !== undefined,
    number: match[3] !== undefined ? Number(match[3]) : 0,
    delimiter: match[4] || match[2],
    indent: contentIndent,
    isEmpty,
  };
}

function isSameListKind(marker, firstMarker) {
  return (
    marker.isOrdered === firstMarker.isOrdered &&
    marker.delimiter === firstMarker.delimiter
  );
}

function fenceOpening(line) {
  const match = FENCE_OPEN.exec(line);
  if (!match) {
    return null;
  }

  const [, indent, fence, info] = match;
  if (fence[0] === '`' && info.includes('`')) {
    return null;
  }

  return {
    indent: indent.length,
    char: fence[0],
    length: fence.length,
    info: info.trim(),
  };
}

function splitTableRow(line) {
  let text = line.trim();

  if (text.startsWith('|')) {
    text = text.slice(1);
  }

  if (text.endsWith('|') && !text.endsWith('\\|')) {
    text = text.slice(0, -1);
  }

  const cells = [];
  let current = '';

  for (let idx = 0; idx < text.length; idx++) {
    const char = text[idx];

    if (char === '\\' && text[idx + 1] === '|') {
      current += '\\|';
      idx++;
    } else if (char === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }

  cells.push(current.trim());

  return cells;
}

function isTableDelimiter(line) {
  return (
    line !== undefined &&
    line.includes('|') &&
    line.includes('-') &&
    TABLE_DELIMITER.test(line)
  );
}

function startsTable(lines, index) {
  if (index + 1 >= lines.length || !lines[index].includes('|')) {
    return false;
  }

  if (!isTableDelimiter(lines[index + 1])) {
    return false;
  }

  const headerCells = splitTableRow(lines[index]);
  const delimiterCells = splitTableRow(lines[index + 1]);

  return headerCells.length === delimiterCells.length;
}

/**
 * Reports whether the line at `index` starts a block that may interrupt a
 * paragraph (or a lazy continuation line). Pass `lines` as null to skip the
 * checks that need a look at the following line.
 */
function interruptsParagraph(line, lines, index, state) {
  if (isBlank(line)) {
    return true;
  }

  if (ATX_HEADING.test(line) || THEMATIC_BREAK.test(line)) {
    return true;
  }

  if (BLOCK_QUOTE.test(line) || fenceOpening(line)) {
    return true;
  }

  const marker = listMarker(line);
  const startsList =
    marker && !marker.isEmpty && (!marker.isOrdered || marker.number === 1);
  if (startsList || htmlBlockKind(line, true)) {
    return true;
  }

  return Boolean(state.features.tables && lines && startsTable(lines, index));
}

// ---------- Block parsers ----------

function parseFrontMatter(source, index, state) {
  const { lines } = source;

  if (!source.isTopLevel || index !== 0 || !state.features.frontmatter) {
    return null;
  }

  if (lines[0].trimEnd() !== '---') {
    return null;
  }

  let end = 1;
  while (end < lines.length && !FRONT_MATTER_END.test(lines[end])) {
    end++;
  }

  if (end >= lines.length) {
    return null;
  }

  return {
    node: { type: 'frontmatter', text: lines.slice(1, end).join('\n') },
    next: end + 1,
  };
}

function parseFencedCode(source, index) {
  const { lines } = source;
  const opening = fenceOpening(lines[index]);
  if (!opening) {
    return null;
  }

  const stripIndent = new RegExp(`^ {0,${opening.indent}}`);
  const body = [];
  let next = index + 1;

  while (next < lines.length) {
    const closing = FENCE_CLOSE.exec(lines[next]);
    const closes =
      closing &&
      closing[1][0] === opening.char &&
      closing[1].length >= opening.length;

    if (closes) {
      next++;
      break;
    }

    body.push(lines[next].replace(stripIndent, ''));
    next++;
  }

  return {
    node: {
      type: 'code',
      text: body.join('\n'),
      language: opening.info.split(/\s+/)[0] || '',
    },
    next,
  };
}

function parseIndentedCode(source, index) {
  const { lines } = source;
  if (indentWidth(lines[index]) < 4) {
    return null;
  }

  const body = [];
  let lastContentIndex = index;
  let next = index;

  while (next < lines.length) {
    const line = lines[next];
    if (!isBlank(line) && indentWidth(line) < 4) {
      break;
    }

    body.push(line.slice(4));
    if (!isBlank(line)) {
      lastContentIndex = next;
    }

    next++;
  }

  return {
    node: {
      type: 'code',
      text: body.slice(0, lastContentIndex - index + 1).join('\n'),
      language: '',
    },
    next: lastContentIndex + 1,
  };
}

function createHeading(level, text, state) {
  let id = '';

  if (state.features.headingIds) {
    const base = slugify(text) || 'section';
    const seen = state.slugCounts.get(base) || 0;

    state.slugCounts.set(base, seen + 1);
    id = seen > 0 ? `${base}-${seen}` : base;
  }

  const node = { type: 'heading', level, text, id };
  state.headings.push(node);

  return node;
}

function parseATXHeading(source, index, state) {
  const match = ATX_HEADING.exec(source.lines[index]);
  if (!match) {
    return null;
  }

  // An optional closing run of #s, after a space, is not part of the text.
  const text = match[2].replace(/(?:^|[ \t]+)#+[ \t]*$/, '').trim();

  return {
    node: createHeading(match[1].length, text, state),
    next: index + 1,
  };
}

function parseThematicBreak(source, index) {
  if (!THEMATIC_BREAK.test(source.lines[index])) {
    return null;
  }

  return { node: { type: 'rule' }, next: index + 1 };
}

function parseBlockQuote(source, index, state) {
  const { lines, lineNumbers } = source;
  if (!BLOCK_QUOTE.test(lines[index])) {
    return null;
  }

  const quoteLines = [];
  const quoteNumbers = [];
  let next = index;

  while (next < lines.length) {
    const line = lines[next];
    const isQuoted = BLOCK_QUOTE.test(line);
    const previous = quoteLines[quoteLines.length - 1];

    // A non-quoted line continues the quote's open paragraph ("lazy").
    const isLazy =
      !isQuoted &&
      previous !== undefined &&
      !isBlank(previous) &&
      !interruptsParagraph(line, lines, next, state);

    if (!isQuoted && !isLazy) {
      break;
    }

    const quotePrefix = /^ {0,3}> ?/;
    const content = isQuoted ? line.replace(quotePrefix, '') : line.trimStart();

    quoteLines.push(content);
    quoteNumbers.push(lineNumbers[next]);
    next++;
  }

  return {
    node: {
      type: 'quote',
      children: parseBlocks(quoteLines, quoteNumbers, state, false),
    },
    next,
  };
}

/** Collects the lines of one list item, starting after its marker. */
function collectListItem(source, index, marker, state) {
  const { lines, lineNumbers } = source;
  const itemLines = [marker.isEmpty ? '' : lines[index].slice(marker.indent)];
  const itemNumbers = [lineNumbers[index]];
  let next = index + 1;

  while (next < lines.length) {
    const line = lines[next];

    if (isBlank(line)) {
      let after = next;
      while (after < lines.length && isBlank(lines[after])) {
        after++;
      }

      if (after >= lines.length) {
        return { itemLines, itemNumbers, next: after };
      }

      // Blank lines belong to the item only if more indented content follows.
      const isEmptyStart = marker.isEmpty && itemLines.length === 1;
      if (indentWidth(lines[after]) < marker.indent || isEmptyStart) {
        break;
      }

      for (; next < after; next++) {
        itemLines.push('');
        itemNumbers.push(lineNumbers[next]);
      }
      continue;
    }

    if (indentWidth(line) >= marker.indent) {
      itemLines.push(line.slice(marker.indent));
      itemNumbers.push(lineNumbers[next]);
      next++;
      continue;
    }

    const afterBlank = itemLines[itemLines.length - 1] === '';
    const isLazy =
      !afterBlank &&
      !interruptsParagraph(line, lines, next, state) &&
      !listMarker(line);

    if (!isLazy) {
      break;
    }

    itemLines.push(line.trimStart());
    itemNumbers.push(lineNumbers[next]);
    next++;
  }

  return { itemLines, itemNumbers, next };
}

function hasBlankBetweenChildren(children) {
  for (let idx = 0; idx + 1 < children.length; idx++) {
    if (children[idx + 1].startIndex > children[idx].endIndex) {
      return true;
    }
  }

  return false;
}

/** Recognises `[ ]` / `[x]` at the start of an item and removes it. */
function extractTaskState(children, state) {
  const first = children[0];
  if (!state.features.tasks || !first || first.type !== 'paragraph') {
    return null;
  }

  const match = TASK_MARKER.exec(first.text);
  if (!match) {
    return null;
  }

  first.text = first.text.slice(match[0].length);

  return { isChecked: match[1] !== ' ' };
}

function parseList(source, index, state) {
  const { lines } = source;
  const firstMarker = listMarker(lines[index]);
  if (!firstMarker) {
    return null;
  }

  const items = [];
  let isLoose = false;
  let next = index;

  while (next < lines.length) {
    const marker = listMarker(lines[next]);
    const isSibling = marker && isSameListKind(marker, firstMarker);
    const isRule = items.length > 0 && THEMATIC_BREAK.test(lines[next]);
    if (!isSibling || isRule) {
      break;
    }

    const collected = collectListItem(source, next, marker, state);
    const children = parseBlocks(
      collected.itemLines,
      collected.itemNumbers,
      state,
      false,
    );
    const task = extractTaskState(children, state);
    const isItemLoose = hasBlankBetweenChildren(children);

    items.push({
      children,
      task: task === null ? null : task.isChecked,
      line: source.lineNumbers[next],
    });
    isLoose = isLoose || isItemLoose;
    next = collected.next;

    // Is the next non-blank line another item of this list?
    let after = next;
    while (after < lines.length && isBlank(lines[after])) {
      after++;
    }

    const nextMarker = after < lines.length ? listMarker(lines[after]) : null;
    const continues =
      nextMarker &&
      isSameListKind(nextMarker, firstMarker) &&
      !THEMATIC_BREAK.test(lines[after]);
    if (!continues) {
      break;
    }

    if (after > next) {
      isLoose = true;
    }
    next = after;
  }

  return {
    node: {
      type: 'list',
      isOrdered: firstMarker.isOrdered,
      start: firstMarker.number,
      items,
      isLoose,
    },
    next,
  };
}

function parseHTMLBlock(source, index) {
  const { lines } = source;
  const kind = htmlBlockKind(lines[index], false);
  if (kind === 0) {
    return null;
  }

  const body = [];
  let next = index;

  while (next < lines.length) {
    const line = lines[next];
    if (kind >= 6 && isBlank(line)) {
      break;
    }

    body.push(line);
    next++;

    if (kind === 1 && RAW_TEXT_END.test(line)) {
      break;
    }

    if (kind === 2 && line.includes('-->')) {
      break;
    }
  }

  return { node: { type: 'html', text: body.join('\n') }, next };
}

function parseFootnoteDefinition(source, index, state) {
  const { lines, lineNumbers } = source;
  const match = FOOTNOTE_DEFINITION.exec(lines[index]);
  if (!state.features.footnotes || !match) {
    return null;
  }

  const bodyLines = [match[2]];
  const bodyNumbers = [lineNumbers[index]];
  let next = index + 1;

  while (next < lines.length) {
    const line = lines[next];

    if (isBlank(line)) {
      let after = next;
      while (after < lines.length && isBlank(lines[after])) {
        after++;
      }

      if (after >= lines.length || indentWidth(lines[after]) < 4) {
        break;
      }

      for (; next < after; next++) {
        bodyLines.push('');
        bodyNumbers.push(lineNumbers[next]);
      }
      continue;
    }

    const isIndented = indentWidth(line) >= 4;
    const previous = bodyLines[bodyLines.length - 1];
    const isLazy =
      !isIndented &&
      !isBlank(previous) &&
      !interruptsParagraph(line, lines, next, state) &&
      !FOOTNOTE_DEFINITION.test(line);

    if (!isIndented && !isLazy) {
      break;
    }

    bodyLines.push(isIndented ? line.slice(4) : line.trim());
    bodyNumbers.push(lineNumbers[next]);
    next++;
  }

  const label = match[1];
  if (!state.footnoteDefinitions.has(label)) {
    state.footnoteDefinitions.set(
      label,
      parseBlocks(bodyLines, bodyNumbers, state, false),
    );
  }

  return { node: null, next };
}

function parseAbbreviationDefinition(source, index, state) {
  const match = ABBREVIATION_DEFINITION.exec(source.lines[index]);
  if (!state.features.abbr || !match) {
    return null;
  }

  state.abbreviations[match[1]] = match[2].trim();

  return { node: null, next: index + 1 };
}

function parseTable(source, index, state) {
  const { lines } = source;
  if (!state.features.tables || !startsTable(lines, index)) {
    return null;
  }

  const header = splitTableRow(lines[index]);
  const alignments = splitTableRow(lines[index + 1]).map((cell) => {
    if (cell.startsWith(':')) {
      return cell.endsWith(':') ? 'center' : 'left';
    }

    return cell.endsWith(':') ? 'right' : '';
  });

  const rows = [];
  let next = index + 2;

  while (next < lines.length && !isBlank(lines[next])) {
    if (interruptsParagraph(lines[next], null, next, state)) {
      break;
    }

    const cells = splitTableRow(lines[next]);
    while (cells.length < header.length) {
      cells.push('');
    }

    rows.push(cells.slice(0, header.length));
    next++;
  }

  return { node: { type: 'table', header, alignments, rows }, next };
}

/** Collects one definition (a `: text` line plus its continuation lines). */
function collectDefinition(source, index, state) {
  const { lines, lineNumbers } = source;
  const definitionLines = [lines[index].replace(DEFINITION_MARKER, '')];
  const definitionNumbers = [lineNumbers[index]];
  let next = index + 1;

  while (next < lines.length) {
    const line = lines[next];

    if (isBlank(line)) {
      let after = next;
      while (after < lines.length && isBlank(lines[after])) {
        after++;
      }

      if (after >= lines.length || indentWidth(lines[after]) < 4) {
        break;
      }

      for (; next < after; next++) {
        definitionLines.push('');
        definitionNumbers.push(lineNumbers[next]);
      }
      continue;
    }

    const isIndented = indentWidth(line) >= 4;
    const previous = definitionLines[definitionLines.length - 1];
    const isLazy =
      !isIndented &&
      !DEFINITION_MARKER.test(line) &&
      !isBlank(previous) &&
      !interruptsParagraph(line, lines, next, state);

    if (!isIndented && !isLazy) {
      break;
    }

    definitionLines.push(isIndented ? line.slice(4) : line.trim());
    definitionNumbers.push(lineNumbers[next]);
    next++;
  }

  return {
    children: parseBlocks(definitionLines, definitionNumbers, state, false),
    next,
  };
}

function parseDefinitionList(source, index, state) {
  const { lines } = source;
  const line = lines[index];
  const hasDefinitionBelow =
    index + 1 < lines.length && DEFINITION_START.test(lines[index + 1]);

  if (!state.features.deflist || !hasDefinitionBelow) {
    return null;
  }

  if (interruptsParagraph(line, lines, index, state)) {
    return null;
  }

  const items = [];
  let next = index;

  while (next < lines.length) {
    const terms = [];
    while (
      next < lines.length &&
      !isBlank(lines[next]) &&
      !DEFINITION_MARKER.test(lines[next])
    ) {
      terms.push(lines[next].trim());
      next++;
    }

    const definitions = [];
    while (next < lines.length && DEFINITION_MARKER.test(lines[next])) {
      const collected = collectDefinition(source, next, state);
      definitions.push(collected.children);
      next = collected.next;
    }

    if (terms.length === 0 || definitions.length === 0) {
      break;
    }

    items.push({ terms, definitions });

    // Another term group may follow after blank lines.
    let after = next;
    while (after < lines.length && isBlank(lines[after])) {
      after++;
    }

    const startsAnotherTerm =
      after + 1 < lines.length &&
      DEFINITION_START.test(lines[after + 1]) &&
      !interruptsParagraph(lines[after], lines, after, state);
    if (!startsAnotherTerm) {
      break;
    }

    next = after;
  }

  return { node: { type: 'definitionList', items }, next };
}

function registerLinkDefinitions(paragraphLines, state) {
  let match = LINK_DEFINITION.exec(paragraphLines[0]);

  while (paragraphLines.length > 0 && match) {
    const isFootnote =
      state.features.footnotes && paragraphLines[0].startsWith('[^');
    if (isFootnote) {
      return;
    }

    const label = normalizeLabel(match[1]);
    if (!state.linkReferences.has(label)) {
      state.linkReferences.set(label, {
        href: unescapeMarkdown(match[2] ?? match[3] ?? ''),
        title: match[4] ?? match[5] ?? match[6] ?? null,
      });
    }

    paragraphLines.shift();
    match = paragraphLines.length > 0
      ? LINK_DEFINITION.exec(paragraphLines[0])
      : null;
  }
}

function parseParagraph(source, index, state) {
  const { lines } = source;
  const paragraphLines = [lines[index].trimStart()];
  let next = index + 1;
  let setextLevel = 0;

  while (next < lines.length) {
    const line = lines[next];
    if (isBlank(line)) {
      break;
    }

    const underline = SETEXT_UNDERLINE.exec(line);
    if (underline) {
      setextLevel = underline[1][0] === '=' ? 1 : 2;
      next++;
      break;
    }

    if (interruptsParagraph(line, lines, next, state)) {
      break;
    }

    paragraphLines.push(line.trimStart());
    next++;
  }

  registerLinkDefinitions(paragraphLines, state);
  if (paragraphLines.length === 0) {
    return { node: null, next };
  }

  const text = paragraphLines.join('\n').replace(/[ \t]+$/, '');

  if (setextLevel > 0) {
    const headingText = text.replace(/\n[ \t]*/g, ' ');
    return { node: createHeading(setextLevel, headingText, state), next };
  }

  if (state.features.toc && CONTENTS_MARKER.test(text)) {
    return { node: { type: 'contents' }, next };
  }

  return { node: { type: 'paragraph', text }, next };
}

// ---------- Block dispatch ----------

// Tried in order; the paragraph parser always succeeds, so it comes last.
const BLOCK_PARSERS = [
  parseFrontMatter,
  parseFencedCode,
  parseIndentedCode,
  parseATXHeading,
  parseThematicBreak,
  parseBlockQuote,
  parseList,
  parseHTMLBlock,
  parseFootnoteDefinition,
  parseAbbreviationDefinition,
  parseTable,
  parseDefinitionList,
  parseParagraph,
];

/**
 * Parses lines into block nodes.
 *
 * `lineNumbers` holds each line's number in the original document, so that
 * top-level blocks can be mapped back to the source for scroll syncing.
 * Every node records `startIndex`/`endIndex` (into `lines`) and `line`.
 */
export function parseBlocks(lines, lineNumbers, state, isTopLevel) {
  const source = { lines, lineNumbers, isTopLevel };
  const nodes = [];
  let index = 0;

  while (index < lines.length) {
    if (isBlank(lines[index])) {
      index++;
      continue;
    }

    let result = null;
    for (const parser of BLOCK_PARSERS) {
      result = parser(source, index, state);
      if (result) {
        break;
      }
    }

    const { node, next } = result;
    if (node) {
      node.startIndex = index;
      node.endIndex = next;
      node.line = lineNumbers[index];
      nodes.push(node);
    }

    index = next;
  }

  return nodes;
}
