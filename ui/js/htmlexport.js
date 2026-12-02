// htmlexport.js: builds a standalone HTML page from rendered Markdown.
//
// This file does not touch the page, so it can be tested on its own. The
// caller supplies the stylesheet text and the colour values; see
// `exportHtml()` in app.js.

/** Escapes text for use inside an HTML element or a quoted attribute. */
export function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Removes the attributes the preview uses to find its way back to the
 * source (`data-line`, `data-task-line`), which mean nothing outside it.
 */
export function stripSourceMarks(html) {
  return html.replace(/ data-(?:task-)?line="\d+"/g, '');
}

/** The names of the CSS variables a stylesheet reads, e.g. `--border`. */
export function usedVariables(css) {
  const names = new Set();

  for (const match of css.matchAll(/var\(\s*(--[\w-]+)/g)) {
    names.add(match[1]);
  }

  return [...names].sort();
}

/**
 * Builds the page.
 *
 * - `title`: the document title.
 * - `body`: the sanitised HTML of the rendered document.
 * - `css`: the preview stylesheet.
 * - `variables`: a map of CSS variable name to value, for the colours.
 */
export function buildHtmlDocument({ title, body, css, variables }) {
  const declarations = Object.entries(variables)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root {
${declarations}
  --pane-max-width: 794px;
}
body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
}
${css}
</style>
</head>
<body>
<article class="markdown-body">
${body}
</article>
</body>
</html>
`;
}
