// findbar.js: the Find and Replace bar that floats over the editor.
//
// It only holds the controls and reports what the user did through the
// callbacks it is given; finder.js decides what that means.

import { DEFAULT_FIND_OPTIONS } from './find.js';
import { iconSVG } from './icons.js';
import { MOD_LABEL } from './toolbar.js';

// ---------- Building blocks ----------

function createButton({ className, title, html, text }) {
  const button = document.createElement('button');

  button.type = 'button';
  button.className = className;
  button.title = title;
  button.setAttribute('aria-label', title);

  if (html) {
    button.innerHTML = html;
  } else {
    button.textContent = text;
  }

  // Do not take the focus from the text boxes while clicking.
  button.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });

  return button;
}

function createInput(placeholder, label) {
  const input = document.createElement('input');

  input.type = 'text';
  input.className = 'find-input';
  input.placeholder = placeholder;
  input.setAttribute('aria-label', label);
  input.spellcheck = false;
  input.autocomplete = 'off';

  return input;
}

// ---------- Find bar ----------

export class FindBar {
  #root;
  #findInput;
  #replaceInput;
  #replaceRow;
  #replaceToggle;
  #count;
  #toggles = {};
  #options = { ...DEFAULT_FIND_OPTIONS };
  #handlers;

  /**
   * `handlers` has: `onQueryChange()`, `onStep(direction)`, `onReplace()`,
   * `onReplaceAll()`, `onFindAll()` and `onClose()`.
   */
  constructor(handlers) {
    this.#handlers = handlers;

    this.#root = document.createElement('div');
    this.#root.className = 'findbar';
    this.#root.setAttribute('role', 'search');
    this.#root.hidden = true;

    this.#root.append(this.#buildFindRow(), this.#buildReplaceRow());
    this.#root.addEventListener('keydown', (event) => {
      this.#onKeyDown(event);
    });
  }

  get element() {
    return this.#root;
  }

  get isOpen() {
    return !this.#root.hidden;
  }

  get query() {
    return this.#findInput.value;
  }

  get replacement() {
    return this.#replaceInput.value;
  }

  get options() {
    return { ...this.#options };
  }

  // ---------- Building ----------

  #buildFindRow() {
    const row = document.createElement('div');
    row.className = 'find-row';

    this.#replaceToggle = createButton({
      className: 'find-button find-expand',
      title: 'Show replace',
      html: iconSVG('chevronRight'),
    });
    this.#replaceToggle.addEventListener('click', () => {
      this.#showReplace(this.#replaceRow.hidden);
    });

    this.#findInput = createInput('Find', 'Find');
    this.#findInput.addEventListener('input', () => {
      this.#handlers.onQueryChange();
    });

    const toggles = [
      ['matchCase', 'Aa', 'Match case', 'C'],
      ['wholeWord', 'ab', 'Whole word', 'W'],
      ['useRegex', '.*', 'Regular expression', 'R'],
    ];

    row.append(this.#replaceToggle, this.#findInput);

    for (const [name, label, title, key] of toggles) {
      const button = createButton({
        className: `find-button find-toggle find-toggle-${name}`,
        title: `${title} (Alt+${key})`,
        text: label,
      });

      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        this.#toggle(name);
      });
      this.#toggles[name] = { button, key };
      row.append(button);
    }

    this.#count = document.createElement('span');
    this.#count.className = 'find-count';
    this.#count.setAttribute('aria-live', 'polite');

    const previous = createButton({
      className: 'find-button',
      title: 'Previous match (Shift+Enter)',
      html: iconSVG('arrowUp'),
    });
    const next = createButton({
      className: 'find-button',
      title: 'Next match (Enter)',
      html: iconSVG('arrowDown'),
    });
    const all = createButton({
      className: 'find-button',
      title: `Find all (${MOD_LABEL}Shift+F)`,
      html: iconSVG('bullet'),
    });
    const close = createButton({
      className: 'find-button',
      title: 'Close (Esc)',
      html: iconSVG('close'),
    });

    previous.addEventListener('click', () => this.#handlers.onStep(-1));
    next.addEventListener('click', () => this.#handlers.onStep(1));
    all.addEventListener('click', () => this.#handlers.onFindAll());
    close.addEventListener('click', () => this.#handlers.onClose());

    row.append(this.#count, previous, next, all, close);

    return row;
  }

  #buildReplaceRow() {
    this.#replaceRow = document.createElement('div');
    this.#replaceRow.className = 'find-row find-replace-row';
    this.#replaceRow.hidden = true;

    this.#replaceInput = createInput('Replace', 'Replace with');

    const replace = createButton({
      className: 'find-button find-text-button',
      title: 'Replace this match (Enter)',
      text: 'Replace',
    });
    const replaceAll = createButton({
      className: 'find-button find-text-button',
      title: `Replace all (${MOD_LABEL}Alt+Enter)`,
      text: 'Replace all',
    });

    replace.addEventListener('click', () => this.#handlers.onReplace());
    replaceAll.addEventListener('click', () => this.#handlers.onReplaceAll());

    this.#replaceRow.append(this.#replaceInput, replace, replaceAll);

    return this.#replaceRow;
  }

  // ---------- Behaviour ----------

  #showReplace(isShown) {
    this.#replaceRow.hidden = !isShown;
    const icon = isShown ? 'chevronDown' : 'chevronRight';

    this.#replaceToggle.innerHTML = iconSVG(icon);
    this.#replaceToggle.title = isShown ? 'Hide replace' : 'Show replace';
  }

  #toggle(name) {
    this.#options[name] = !this.#options[name];
    this.#toggles[name].button.setAttribute(
      'aria-pressed',
      String(this.#options[name]),
    );
    this.#handlers.onQueryChange();
  }

  #onKeyDown(event) {
    const { key, shiftKey, altKey } = event;
    const hasModifier = event.ctrlKey || event.metaKey;

    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.#handlers.onClose();

      return;
    }

    if (altKey && !hasModifier) {
      const entry = Object.entries(this.#toggles).find(
        ([, toggle]) => toggle.key.toLowerCase() === key.toLowerCase(),
      );

      if (entry) {
        event.preventDefault();
        this.#toggle(entry[0]);
      }

      return;
    }

    if (key !== 'Enter') {
      return;
    }

    event.preventDefault();

    if (event.target === this.#replaceInput) {
      if (hasModifier && altKey) {
        this.#handlers.onReplaceAll();
      } else {
        this.#handlers.onReplace();
      }

      return;
    }

    this.#handlers.onStep(shiftKey ? -1 : 1);
  }

  // ---------- Public ----------

  /** Shows the bar. `query` (if not null) replaces the search text. */
  open({ showReplace, query = null }) {
    this.#root.hidden = false;

    if (showReplace) {
      this.#showReplace(true);
    }

    if (query !== null) {
      this.#findInput.value = query;
    }

    this.focusFind();
  }

  close() {
    this.#root.hidden = true;
  }

  focusFind() {
    this.#findInput.focus();
    this.#findInput.select();
  }

  focusReplace() {
    this.#replaceInput.focus();
  }

  /** Shows how many matches there are and which one is current. */
  setResult({ count, currentIndex, error, isTruncated }) {
    const hasQuery = this.#findInput.value !== '';
    let text = '';

    if (error) {
      text = 'Invalid';
    } else if (hasQuery && count === 0) {
      text = 'No results';
    } else if (count > 0) {
      const total = isTruncated ? `${count}+` : String(count);

      text = currentIndex >= 0 ? `${currentIndex + 1} of ${total}` : total;
    }

    this.#count.textContent = text;
    this.#count.title = error;
    this.#count.classList.toggle('is-error', Boolean(error));

    const hasNoResults = hasQuery && count === 0;

    const isError = Boolean(error) || hasNoResults;

    this.#findInput.classList.toggle('is-error', isError);
  }
}
