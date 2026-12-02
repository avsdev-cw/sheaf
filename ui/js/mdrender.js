// mdrender.js: turns block nodes (from mdblocks.js) into HTML.

import { highlightCode } from './codehl.js';
import { renderInline } from './mdinline.js';
import { escapeHTML } from './mdutil.js';

const ALERT_PATTERN =
  /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i;

const ALERT_TITLES = {
  NOTE: 'Note',
  TIP: 'Tip',
  IMPORTANT: 'Important',
  WARNING: 'Warning',
  CAUTION: 'Caution',
};

// ---------- Containers ----------

function renderQuote(node, state) {
  const children = node.children;
  const first = children[0];
  const alert = state.features.alerts && first && first.type === 'paragraph'
    ? ALERT_PATTERN.exec(first.text)
    : null;

  if (!alert) {
    return `<blockquote>\n${renderBlocks(children, state)}\n</blockquote>`;
  }

  const kind = alert[1].toUpperCase();
  const rest = children.slice();
  rest[0] = { ...first, text: first.text.slice(alert[0].length) };
  if (rest[0].text === '') {
    rest.shift();
  }

  return (
    `<div class="alert alert-${kind.toLowerCase()}">` +
    `<p class="alert-title">${ALERT_TITLES[kind]}</p>\n` +
    `${renderBlocks(rest, state)}\n</div>`
  );
}

function renderListItem(item, isLoose, state) {
  // The line number lets the preview tell the editor which item was ticked.
  const checkbox = item.task === null
    ? ''
    : `<input type="checkbox" data-task-line="${item.line}"` +
      `${item.task ? ' checked' : ''}> `;
  const className = item.task === null ? '' : ' class="task-list-item"';
  const open = `<li data-line="${item.line}"${className}>`;
  const body = renderBlocks(item.children, state, !isLoose);

  if (isLoose) {
    return `${open}\n${checkbox}${body}\n</li>`;
  }

  // A tight item only needs line breaks around blocks that are not text.
  const first = item.children[0];
  const last = item.children[item.children.length - 1];
  const before = first && first.type !== 'paragraph' ? '\n' : '';
  const after = last && last.type !== 'paragraph' ? '\n' : '';

  return `${open}${checkbox}${before}${body}${after}</li>`;
}

function renderList(node, state) {
  const tag = node.isOrdered ? 'ol' : 'ul';
  const hasTasks = node.items.some((item) => item.task !== null);
  const startAttribute = node.isOrdered && node.start !== 1
    ? ` start="${node.start}"`
    : '';
  const classAttribute = hasTasks ? ' class="contains-task-list"' : '';
  const items = node.items.map(
    (item) => renderListItem(item, node.isLoose, state),
  );

  const open = `<${tag}${startAttribute}${classAttribute}>`;

  return `${open}\n${items.join('\n')}\n</${tag}>`;
}

function renderTable(node, state) {
  const renderCell = (tag, text, column) => {
    const alignment = node.alignments[column];
    const style = alignment ? ` style="text-align:${alignment}"` : '';

    return `<${tag}${style}>${renderInline(text, state)}</${tag}>`;
  };

  const headerCells = node.header.map(
    (text, column) => renderCell('th', text, column),
  );
  // Rows are one line each: the header, then the divider, then the body.
  const rows = node.rows.map((row, index) => {
    const cells = row.map((text, column) => renderCell('td', text, column));
    const line = node.line + 2 + index;

    return `<tr data-line="${line}">${cells.join('')}</tr>`;
  });

  const headerRow = `<tr data-line="${node.line}">${headerCells.join('')}</tr>`;
  const head = `<thead>\n${headerRow}\n</thead>`;
  const body = rows.length > 0 ? `\n<tbody>\n${rows.join('\n')}\n</tbody>` : '';

  return `<table>\n${head}${body}\n</table>`;
}

function renderDefinitionList(node, state) {
  const parts = [];

  for (const item of node.items) {
    for (const term of item.terms) {
      parts.push(`<dt>${renderInline(term, state)}</dt>`);
    }

    for (const children of item.definitions) {
      const isSingleParagraph =
        children.length === 1 && children[0].type === 'paragraph';
      const body = renderBlocks(children, state, isSingleParagraph);

      parts.push(`<dd>${body}</dd>`);
    }
  }

  return `<dl>\n${parts.join('\n')}\n</dl>`;
}

function renderContents(state) {
  const headings = state.headings.filter(
    (heading) => heading.level <= 4 && heading.id !== '',
  );
  if (headings.length === 0) {
    return '';
  }

  const topLevel = Math.min(...headings.map((heading) => heading.level));
  const items = headings.map((heading) => {
    const depth = heading.level - topLevel + 1;
    const href = escapeHTML(heading.id);
    const text = renderInline(heading.text, state);
    const link = `<a href="#${href}">${text}</a>`;

    return `<li class="toc-l${depth}">${link}</li>`;
  });

  return `<nav class="toc"><ul>\n${items.join('\n')}\n</ul></nav>`;
}

// ---------- Blocks ----------

function renderCode(node) {
  const language = escapeHTML(node.language);
  const className = node.language ? ` class="language-${language}"` : '';
  const code = highlightCode(node.text, node.language);

  return `<pre><code${className}>${code}\n</code></pre>`;
}

function renderBlock(node, state, isTight) {
  switch (node.type) {
    case 'paragraph': {
      const html = renderInline(node.text, state);

      return isTight ? html : `<p>${html}</p>`;
    }

    case 'heading': {
      const id = node.id ? ` id="${escapeHTML(node.id)}"` : '';
      const html = renderInline(node.text, state);

      return `<h${node.level}${id}>${html}</h${node.level}>`;
    }

    case 'rule':
      return '<hr>';

    case 'code':
      return renderCode(node);

    case 'html':
      return node.text;

    case 'frontmatter':
      return (
        '<details class="frontmatter"><summary>Front matter</summary>' +
        `<pre>${escapeHTML(node.text)}</pre></details>`
      );

    case 'quote':
      return renderQuote(node, state);

    case 'list':
      return renderList(node, state);

    case 'table':
      return renderTable(node, state);

    case 'definitionList':
      return renderDefinitionList(node, state);

    case 'contents':
      return renderContents(state);

    default:
      return '';
  }
}

/**
 * Renders a list of block nodes. A "tight" render drops the <p> around
 * paragraphs (used inside tight list items). Every block's opening tag gets
 * a data-line attribute, for scroll syncing.
 */
export function renderBlocks(nodes, state, isTight = false) {
  const parts = [];

  for (const node of nodes) {
    let html = renderBlock(node, state, isTight);
    if (html === '') {
      continue;
    }

    if (node.line !== undefined && node.type !== 'frontmatter') {
      const attribute = ` data-line="${node.line}"`;

      html = html.replace(/^<([a-z][a-z0-9]*)/i, `<$1${attribute}`);
    }

    parts.push(html);
  }

  return parts.join('\n');
}

// ---------- Footnotes ----------

/** Renders the footnotes section, in the order the notes were first cited. */
export function renderFootnotes(state) {
  if (state.footnoteOrder.length === 0) {
    return '';
  }

  const items = [];

  // Rendering a note can cite further notes, which extends footnoteOrder.
  for (let idx = 0; idx < state.footnoteOrder.length; idx++) {
    const definition = state.footnoteDefinitions.get(state.footnoteOrder[idx]);
    const backlink = ` <a href="#fnref-${idx + 1}" class="fn-back">↩</a>`;
    let body = renderBlocks(definition, state);

    if (/<\/p>\s*$/.test(body)) {
      body = body.replace(/<\/p>\s*$/, `${backlink}</p>`);
    } else {
      body += backlink;
    }

    items.push(`<li id="fn-${idx + 1}">\n${body}\n</li>`);
  }

  return (
    '\n<section class="footnotes">\n<hr>\n<ol>\n' +
    `${items.join('\n')}\n</ol>\n</section>`
  );
}
