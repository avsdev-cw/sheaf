// preview.js: the rendered-Markdown pane.
//
// Events: 'scroll', 'openurl' (a web link was clicked; `detail` is the URL),
// 'openfile' (a link to a local file was clicked; `detail` is the path) and
// 'toggletask' (a task checkbox was clicked; `detail` is `{ line, isChecked }`
// with the zero-based source line of the item).

import { localFileURL } from './platform.js';
import { parse } from './markdown.js';
import { sanitizeHTML } from './sanitize.js';

// ---------- Paths ----------

const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const WEB_SCHEME = /^(https?|mailto|tel|ftp):/i;

/** Joins a relative path to a directory, resolving `.` and `..` parts. */
function resolvePath(directory, relative) {
  if (relative.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(relative)) {
    return relative;
  }

  const parts = directory.split('/');

  for (const part of relative.split('/')) {
    if (part === '..') {
      parts.pop();
    } else if (part !== '.' && part !== '') {
      parts.push(part);
    }
  }

  return parts.join('/');
}

function decodePath(path) {
  try {
    return decodeURIComponent(path);
  } catch (err) {
    // Not valid percent-encoding: use the text as written.
    return path;
  }
}

// ---------- Preview ----------

export class Preview extends EventTarget {
  #root;
  #scroller;
  #article;
  #anchors = [];
  #lineCount = 1;
  #directory = '';

  constructor() {
    super();

    this.#root = document.createElement('div');
    this.#root.className = 'preview';

    this.#scroller = document.createElement('div');
    this.#scroller.className = 'preview-scroller';

    this.#article = document.createElement('article');
    this.#article.className = 'markdown-body';

    this.#scroller.append(this.#article);
    this.#root.append(this.#scroller);

    this.#scroller.addEventListener('scroll', () => {
      this.dispatchEvent(new CustomEvent('scroll'));
    });

    this.#article.addEventListener('click', (event) => {
      this.#onClick(event);
    });

    this.#article.addEventListener('change', (event) => {
      this.#onChange(event);
    });
  }

  get element() {
    return this.#root;
  }

  /** The rendered, sanitised HTML (for "copy as HTML"). */
  get html() {
    return this.#article.innerHTML;
  }

  /**
   * Renders Markdown. `directory` is the folder of the document, used to
   * find relative images and links; it is '' for an unsaved document.
   */
  render(markdown, flavor, directory) {
    const { html } = parse(markdown, flavor);
    const scrollTop = this.#scroller.scrollTop;

    this.#directory = directory;
    this.#lineCount = markdown.split('\n').length;
    this.#article.innerHTML = sanitizeHTML(html);

    this.#resolveImages();
    this.#markLinks();
    this.#collectAnchors();

    // Re-rendering resets the scroll position in some browsers.
    this.#scroller.scrollTop = scrollTop;
  }

  // ---------- Images and links ----------

  #resolveImages() {
    if (this.#directory === '') {
      return;
    }

    for (const image of this.#article.querySelectorAll('img')) {
      const source = image.getAttribute('src') || '';

      if (!HAS_SCHEME.test(source)) {
        const path = resolvePath(this.#directory, decodePath(source));

        image.setAttribute('src', localFileURL(path));
      }
    }
  }

  /** Links that leave the document need Ctrl+click, and say so. */
  #markLinks() {
    const hint = /Mac|iPhone|iPad/.test(navigator.platform)
      ? 'Cmd+click to open'
      : 'Ctrl+click to open';

    for (const link of this.#article.querySelectorAll('a[href]')) {
      if (!link.getAttribute('href').startsWith('#')) {
        link.setAttribute('title', hint);
      }
    }
  }

  #onChange(event) {
    const box = event.target;
    const line = box.getAttribute('data-task-line');

    if (box.tagName !== 'INPUT' || line === null) {
      return;
    }

    // The editor text is the truth: the preview is redrawn from it, so the
    // box is put back until then in case the edit is refused.
    const isChecked = box.checked;

    box.checked = !isChecked;
    this.dispatchEvent(new CustomEvent('toggletask', {
      detail: { line: Number(line), isChecked },
    }));
  }

  #onClick(event) {
    const link = event.target.closest('a[href]');
    if (!link) {
      return;
    }

    event.preventDefault();
    const href = link.getAttribute('href');

    if (href.startsWith('#')) {
      const target = document.getElementById(href.slice(1));

      if (target && this.#article.contains(target)) {
        target.scrollIntoView({ block: 'start' });
      }

      return;
    }

    // A plain click only selects or places the caret; Ctrl/Cmd+click opens.
    if (!event.ctrlKey && !event.metaKey) {
      return;
    }

    if (WEB_SCHEME.test(href)) {
      this.dispatchEvent(new CustomEvent('openurl', { detail: href }));

      return;
    }

    if (this.#directory !== '' && !HAS_SCHEME.test(href)) {
      const path = decodePath(href.split('#')[0]);

      const detail = resolvePath(this.#directory, path);

      this.dispatchEvent(new CustomEvent('openfile', { detail }));
    }
  }

  // ---------- Scroll syncing ----------

  /** Remembers the block elements that map to source lines. */
  #collectAnchors() {
    const blocks = this.#article.querySelectorAll(':scope > [data-line]');

    this.#anchors = [...blocks].map((element) => ({
      line: Number(element.dataset.line),
      element,
    }));
  }

  /** The anchors with an end marker, as `{ line, top }` pairs. */
  #positions() {
    const positions = this.#anchors.map(({ line, element }) => ({
      line,
      top: element.offsetTop,
    }));
    const end = this.#article.offsetTop + this.#article.offsetHeight;

    positions.push({ line: this.#lineCount, top: end });

    return positions;
  }

  /** The (fractional) source line at the top of the view. */
  getScrollLine() {
    const positions = this.#positions();
    const scrollTop = this.#scroller.scrollTop;

    if (positions.length < 2 || scrollTop <= positions[0].top) {
      return 0;
    }

    let index = 0;
    const lastIndex = positions.length - 2;

    while (index < lastIndex && positions[index + 1].top <= scrollTop) {
      index++;
    }

    const from = positions[index];
    const to = positions[index + 1];
    const span = Math.max(to.top - from.top, 1);
    const fraction = Math.min(Math.max((scrollTop - from.top) / span, 0), 1);

    return from.line + fraction * (to.line - from.line);
  }

  /** Scrolls so that the given (fractional) source line is at the top. */
  setScrollLine(line) {
    const positions = this.#positions();

    if (positions.length < 2) {
      return;
    }

    let index = 0;
    while (index + 2 < positions.length && positions[index + 1].line <= line) {
      index++;
    }

    const from = positions[index];
    const to = positions[index + 1];
    const span = Math.max(to.line - from.line, 1);
    const fraction = Math.min(Math.max((line - from.line) / span, 0), 1);

    this.#scroller.scrollTop = from.top + fraction * (to.top - from.top);
  }
}
