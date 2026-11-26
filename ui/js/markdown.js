// markdown.js: Sheaf's own Markdown engine. No dependencies, no DOM.
//
//   render(source, flavor) -> HTML string
//   parse(source, flavor)  -> { html, headings }
//
// The work is split over a few modules:
//
//   mdblocks.js   block structure (paragraphs, lists, tables, ...)
//   mdinline.js   inline structure (emphasis, links, code spans, ...)
//   mdrender.js   block nodes to HTML
//   mdflavors.js  which extensions each flavour enables
//
// Raw HTML in the source passes through untouched, so the result MUST be
// sanitised (see sanitize.js) before it is placed in a page.

import { parseBlocks } from './mdblocks.js';
import { DEFAULT_FLAVOR, FLAVORS, featuresFor } from './mdflavors.js';
import { renderBlocks, renderFootnotes } from './mdrender.js';
import { expandLeadingTabs } from './mdutil.js';

export { DEFAULT_FLAVOR, FLAVORS };

function createState(flavor) {
  return {
    features: featuresFor(flavor),
    linkReferences: new Map(),
    footnoteDefinitions: new Map(),
    footnoteOrder: [],
    footnoteRefCounts: {},
    abbreviations: {},
    abbreviationPattern: null,
    headings: [],
    slugCounts: new Map(),
  };
}

/** Builds one pattern matching every defined abbreviation as a whole word. */
function abbreviationPattern(abbreviations) {
  const names = Object.keys(abbreviations);
  if (names.length === 0) {
    return null;
  }

  // Longest first, so "HTML5" wins over "HTML".
  const escaped = names
    .sort((first, second) => second.length - first.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  return new RegExp(`(?<![\\w])(?:${escaped.join('|')})(?![\\w])`, 'g');
}

/**
 * Parses Markdown into HTML. Returns the HTML plus the document's headings
 * (`{ level, text, id }`), which an outline or table of contents can use.
 */
export function parse(source, flavor = DEFAULT_FLAVOR) {
  const state = createState(flavor);
  const lines = String(source)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(expandLeadingTabs);
  const lineNumbers = lines.map((line, idx) => idx);

  const nodes = parseBlocks(lines, lineNumbers, state, true);
  state.abbreviationPattern = abbreviationPattern(state.abbreviations);

  const html = renderBlocks(nodes, state, false, true) + renderFootnotes(state);
  const headings = state.headings.map(({ level, text, id }) => {
    return { level, text, id };
  });

  return { html, headings };
}

/** Renders Markdown to an HTML string. See the note about sanitising above. */
export function render(source, flavor = DEFAULT_FLAVOR) {
  return parse(source, flavor).html;
}
