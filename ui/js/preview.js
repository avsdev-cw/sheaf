// preview.js: the rendered-Markdown pane.
//
// Events: 'scroll', 'layout' (the page changed height, e.g. an image
// loaded), 'openurl' (a web link was clicked; `detail` is the URL),
// 'openfile' (a link to a local file was clicked; `detail` is the path) and
// 'toggletask' (a task checkbox was clicked; `detail` is `{ line, isChecked }`
// with the zero-based source line of the item).

import { localFileURL } from './platform.js';
import { parse } from './markdown.js';
import { sanitizeHTML } from './sanitize.js';
import {
  cleanAnchors,
  easeToEnd,
  lineToTop,
  scrollRatio,
  topToLine,
} from './scrollsync.js';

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
    this.#watchImages();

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

  /** Images change the height of the page when they load: say so. */
  #watchImages() {
    for (const image of this.#article.querySelectorAll('img')) {
      if (!image.complete) {
        image.addEventListener('load', () => {
          this.dispatchEvent(new CustomEvent('layout'));
        }, { once: true });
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

  /**
   * Remembers where each source line is drawn: every element with a
   * `data-line` (blocks, list items, table rows), plus the end of the text.
   */
  #collectAnchors() {
    const scrollerTop = this.#scroller.getBoundingClientRect().top;
    const scrollTop = this.#scroller.scrollTop;
    const elements = this.#article.querySelectorAll('[data-line]');

    const anchors = [...elements].map((element) => ({
      line: Number(element.dataset.line),
      top: element.getBoundingClientRect().top - scrollerTop + scrollTop,
    }));

    const articleBox = this.#article.getBoundingClientRect();

    anchors.push({
      line: this.#lineCount,
      top: articleBox.bottom - scrollerTop + scrollTop,
    });

    return cleanAnchors(anchors);
  }

  /** The furthest the preview can scroll. */
  get #maxScroll() {
    return this.#scroller.scrollHeight - this.#scroller.clientHeight;
  }

  /** How far the preview has scrolled: 0 at the top, 1 at the bottom. */
  getScrollRatio() {
    return scrollRatio(this.#scroller.scrollTop, this.#maxScroll);
  }

  /** The (fractional) source line at the top of the view. */
  getScrollLine() {
    return topToLine(this.#collectAnchors(), this.#scroller.scrollTop);
  }

  /**
   * Scrolls so that the given (fractional) source line is at the top.
   * `otherRatio` is how far the other pane has scrolled, so that both
   * reach their ends together.
   */
  setScrollLine(line, otherRatio = 0) {
    const top = lineToTop(this.#collectAnchors(), line);

    this.#scroller.scrollTop = easeToEnd(top, otherRatio, this.#maxScroll);
  }
}
