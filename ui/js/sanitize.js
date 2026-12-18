// sanitize.js: makes the HTML from the Markdown engine safe to display.
//
// Markdown allows raw HTML, so the engine's output can contain anything,
// including scripts and event handlers. This module parses the HTML into an
// inert document, keeps only a list of known-safe elements and attributes,
// and returns the cleaned HTML. The page's Content-Security-Policy is a second
// line of defence, not the first.

import { safeURL } from './mdutil.js';

// ---------- Allow lists ----------

const ALLOWED_TAGS = new Set(`
  a abbr b blockquote br caption code col colgroup dd del details div dl dt em
  figcaption figure h1 h2 h3 h4 h5 h6 hr i img input ins kbd li mark nav ol p
  pre q s samp section small span strong sub summary sup table tbody td tfoot th
  thead tr u ul var
`.split(/\s+/).filter(Boolean));

// Elements that are removed together with everything inside them.
const DROPPED_WITH_CONTENT = new Set(`
  script style iframe object embed link meta base form textarea select button
  svg math template noscript
`.split(/\s+/).filter(Boolean));

const ALLOWED_ATTRIBUTES = new Set(`
  alt align class colspan data-line data-task-line height href id open rowspan
  src start style
  title type width checked disabled
`.split(/\s+/).filter(Boolean));

// The only classes a document may use: the ones the renderer itself writes.
// Any other class could borrow the look of the application's own windows and
// buttons, so that a document could draw a fake dialog.
const ALLOWED_CLASSES = new Set(`
  alert alert-note alert-tip alert-important alert-warning alert-caution
  alert-title contains-task-list footnotes fn-back fn-ref frontmatter
  task-list-item toc
`.split(/\s+/).filter(Boolean));

const ALLOWED_CLASS_PATTERN = /^(?:language-\S+|toc-l[1-6]|tok-[a-z]+)$/;

const URL_ATTRIBUTES = new Set(['href', 'src']);
const SAFE_STYLE = /^(?:text-align:\s*(?:left|right|center))?;?$/;

/** Prefix for every id, so page content cannot clash with the app's own ids. */
export const ID_PREFIX = 'md-';

// ---------- Cleaning ----------

/** True if a document may use this class name. */
export function isAllowedClass(name) {
  return ALLOWED_CLASSES.has(name) || ALLOWED_CLASS_PATTERN.test(name);
}

/** Keeps the allowed names in a `class` attribute, or removes it. */
function cleanClasses(element, value) {
  const kept = value.split(/\s+/).filter(isAllowedClass);

  if (kept.length === 0) {
    element.removeAttribute('class');
  } else {
    element.setAttribute('class', kept.join(' '));
  }
}

function cleanAttributes(element) {
  for (const attribute of [...element.attributes]) {
    const name = attribute.name.toLowerCase();
    const value = attribute.value;

    if (!ALLOWED_ATTRIBUTES.has(name)) {
      element.removeAttribute(attribute.name);
      continue;
    }

    if (URL_ATTRIBUTES.has(name)) {
      const isFragment = value.startsWith('#');
      const isImage = element.tagName === 'IMG';
      const url = isFragment ? value : safeURL(value, isImage);

      if (url === '') {
        element.removeAttribute(attribute.name);
      } else if (isFragment) {
        element.setAttribute(attribute.name, `#${ID_PREFIX}${value.slice(1)}`);
      } else {
        element.setAttribute(attribute.name, url);
      }
      continue;
    }

    if (name === 'class') {
      cleanClasses(element, value);
    } else if (name === 'id') {
      element.setAttribute('id', ID_PREFIX + value);
    } else if (name === 'style' && !SAFE_STYLE.test(value.trim())) {
      element.removeAttribute('style');
    }
  }

  // Only checkboxes are allowed as inputs. The ones that belong to a task
  // list item (they carry its line number) can be ticked; others cannot.
  if (element.tagName === 'INPUT') {
    const hasLine = /^\d+$/.test(element.getAttribute('data-task-line') || '');

    element.setAttribute('type', 'checkbox');
    element.removeAttribute('disabled');

    if (!hasLine) {
      element.removeAttribute('data-task-line');
      element.setAttribute('disabled', '');
    }
  }
}

function cleanChildren(parent) {
  for (const child of [...parent.childNodes]) {
    if (child.nodeType === Node.COMMENT_NODE) {
      child.remove();
      continue;
    }

    if (child.nodeType !== Node.ELEMENT_NODE) {
      continue;
    }

    const tag = child.tagName.toLowerCase();

    if (DROPPED_WITH_CONTENT.has(tag)) {
      child.remove();
      continue;
    }

    cleanChildren(child);

    if (ALLOWED_TAGS.has(tag)) {
      cleanAttributes(child);
    } else {
      // Unknown element: keep its (already cleaned) content, drop the tag.
      child.replaceWith(...child.childNodes);
    }
  }
}

/** Returns a sanitised copy of an HTML string. */
export function sanitizeHTML(html) {
  const parsed = new DOMParser().parseFromString(`<body>${html}`, 'text/html');

  cleanChildren(parsed.body);

  return parsed.body.innerHTML;
}
