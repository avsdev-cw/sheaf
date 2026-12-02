// outline.js: the outline of a document (its headings) and the panel that
// shows it in the sidebar.
//
// `extractHeadings` and `currentHeading` are pure and tested on their own.

// ---------- Finding the headings ----------

const ATX_HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const SETEXT_UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Removes the Markdown markers from a heading so it reads as plain text. */
function plainText(source) {
  return source
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`=]+/g, '')
    .trim();
}

/** The number of lines taken by a front matter block at the top, or 0. */
function frontMatterLength(lines) {
  if (lines[0] !== '---') {
    return 0;
  }

  for (let index = 1; index < lines.length; index++) {
    if (lines[index] === '---' || lines[index] === '...') {
      return index + 1;
    }
  }

  return 0;
}

/**
 * Lists the headings of a document as `{ level, text, line }`, where `line`
 * counts from 1. Headings inside code fences and front matter are ignored.
 */
export function extractHeadings(text) {
  const lines = text.split('\n');
  const headings = [];
  let fence = '';

  for (let index = frontMatterLength(lines); index < lines.length; index++) {
    const line = lines[index].replace(/\r$/, '');
    const fenceMatch = FENCE.exec(line);

    if (fenceMatch) {
      const marker = fenceMatch[1];

      if (fence === '') {
        fence = marker[0];
      } else if (marker[0] === fence) {
        fence = '';
      }

      continue;
    }

    if (fence !== '') {
      continue;
    }

    const atx = ATX_HEADING.exec(line);

    if (atx) {
      const label = plainText(atx[2]);

      if (label !== '') {
        headings.push({ level: atx[1].length, text: label, line: index + 1 });
      }

      continue;
    }

    const underline = SETEXT_UNDERLINE.exec(lines[index + 1] ?? '');
    const isParagraphLine =
      line.trim() !== '' && !/^\s*([-*+>]|\d+[.)])/.test(line);

    if (underline && isParagraphLine) {
      const level = underline[1][0] === '=' ? 1 : 2;

      headings.push({ level, text: plainText(line), line: index + 1 });
      index++;
    }
  }

  return headings;
}

/**
 * The index of the heading the caret is under (the last one at or above
 * `line`), or -1 if the caret is before the first heading.
 */
export function currentHeading(headings, line) {
  let found = -1;

  headings.forEach((heading, index) => {
    if (heading.line <= line) {
      found = index;
    }
  });

  return found;
}

// ---------- The panel ----------

/** The outline list. `onSelect(line)` is called when a heading is clicked. */
export class OutlinePanel {
  #element;
  #list;
  #empty;
  #onSelect;
  #headings = [];
  #current = -1;

  constructor({ onSelect }) {
    this.#onSelect = onSelect;

    this.#element = document.createElement('div');
    this.#element.className = 'outline';

    this.#list = document.createElement('ul');
    this.#list.className = 'outline-list';

    this.#empty = document.createElement('p');
    this.#empty.className = 'outline-empty';
    this.#empty.textContent = 'This document has no headings.';

    this.#element.append(this.#list, this.#empty);

    this.#list.addEventListener('click', (event) => {
      const item = event.target.closest('li[data-line]');

      if (item) {
        this.#onSelect(Number(item.dataset.line));
      }
    });
  }

  get element() {
    return this.#element;
  }

  /** Shows a new list of headings, with `current` marked. */
  setHeadings(headings, current) {
    const isSame = JSON.stringify(headings) === JSON.stringify(this.#headings);

    if (!isSame) {
      this.#headings = headings;
      this.#render();
    }

    this.setCurrent(current);
  }

  /** Marks the heading the caret is under. */
  setCurrent(index) {
    this.#current = index;

    [...this.#list.children].forEach((item, position) => {
      item.classList.toggle('is-current', position === index);
    });

    this.#list.children[index]?.scrollIntoView({ block: 'nearest' });
  }

  #render() {
    const top = Math.min(...this.#headings.map((heading) => heading.level));

    this.#list.replaceChildren(
      ...this.#headings.map((heading) => {
        const item = document.createElement('li');

        item.textContent = heading.text;
        item.title = heading.text;
        item.dataset.line = String(heading.line);
        item.style.paddingLeft = `${12 + (heading.level - top) * 14}px`;

        return item;
      }),
    );

    this.#list.hidden = this.#headings.length === 0;
    this.#empty.hidden = this.#headings.length > 0;
  }
}
