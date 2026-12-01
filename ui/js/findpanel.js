// findpanel.js: the Find All results panel along the bottom of the window.

import { iconSVG } from './icons.js';

const MAX_SHOWN = 2000;
const MAX_LINE_CHARS = 240;

/** A line of text with the matched part highlighted. */
export function createLineText(item) {
  const line = document.createElement('span');
  line.className = 'result-text';

  // Show the match even if it is far along a very long line.
  const column = item.column - 1;
  const from = Math.max(0, column - 40);
  const text = item.lineText.slice(from, from + MAX_LINE_CHARS);
  const matchStart = column - from;
  const matchEnd = Math.min(matchStart + (item.end - item.start), text.length);

  const prefix = from > 0 ? '…' : '';

  line.append(prefix + text.slice(0, matchStart));

  const mark = document.createElement('mark');
  mark.textContent = text.slice(matchStart, matchEnd);
  line.append(mark, text.slice(matchEnd));

  return line;
}

export class FindPanel {
  #root;
  #title;
  #list;
  #onSelect;
  #onClose;

  /** `onSelect(item)` is called when a result is chosen. */
  constructor({ onSelect, onClose }) {
    this.#onSelect = onSelect;
    this.#onClose = onClose;

    this.#root = document.createElement('section');
    this.#root.className = 'findpanel';
    this.#root.setAttribute('aria-label', 'Find all results');
    this.#root.hidden = true;

    const header = document.createElement('div');
    header.className = 'findpanel-header';

    this.#title = document.createElement('span');
    this.#title.className = 'findpanel-title';

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-button';
    close.title = 'Close results';
    close.setAttribute('aria-label', 'Close results');
    close.innerHTML = iconSVG('close');
    close.addEventListener('click', () => {
      this.#onClose();
    });

    header.append(this.#title, close);

    this.#list = document.createElement('div');
    this.#list.className = 'findpanel-list';
    this.#list.setAttribute('role', 'listbox');

    this.#root.append(header, this.#list);
  }

  get element() {
    return this.#root;
  }

  get isOpen() {
    return !this.#root.hidden;
  }

  hide() {
    this.#root.hidden = true;
  }

  /**
   * Shows results. `items` come from `describeMatches`; `heading` describes the
   * search; `currentIndex` is highlighted.
   */
  show({ items, heading, currentIndex, isTruncated }) {
    const shown = items.slice(0, MAX_SHOWN);
    const more = items.length > shown.length || isTruncated;

    this.#root.hidden = false;
    const total = `${items.length}${more ? '+' : ''}`;

    this.#title.textContent = `${heading}: ${total} results`;
    this.#list.replaceChildren();

    if (shown.length === 0) {
      const empty = document.createElement('div');

      empty.className = 'findpanel-empty';
      empty.textContent = 'No results';
      this.#list.append(empty);

      return;
    }

    shown.forEach((item, index) => {
      const row = document.createElement('button');
      const position = document.createElement('span');

      row.type = 'button';
      row.className = 'result';
      row.setAttribute('role', 'option');
      row.classList.toggle('is-current', index === currentIndex);

      position.className = 'result-position';
      position.textContent = `${item.line}:${item.column}`;

      row.append(position, createLineText(item));
      row.addEventListener('click', () => {
        this.#onSelect(index);
      });
      this.#list.append(row);
    });

    const current = this.#list.querySelector('.is-current');
    if (current) {
      current.scrollIntoView({ block: 'nearest' });
    }
  }
}
