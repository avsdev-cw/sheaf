// statusbar.js: the bar along the bottom of the window.

import { FLAVORS } from './markdown.js';

function createItem(className) {
  const element = document.createElement('span');
  element.className = `status-item ${className}`;

  return element;
}

/** Builds the status bar inside `container`. */
export class StatusBar {
  #position;
  #selection;
  #counts;
  #git;
  #lineEnding;
  #flavor;

  /** `onFlavorChange(id)` is called when the user picks another flavour. */
  constructor(container, onFlavorChange) {
    const left = document.createElement('div');
    left.className = 'status-group';

    const right = document.createElement('div');
    right.className = 'status-group';

    this.#position = createItem('status-position');
    this.#selection = createItem('status-selection');
    this.#counts = createItem('status-counts');
    this.#git = createItem('status-git');
    this.#lineEnding = createItem('status-line-ending');

    const encoding = createItem('status-encoding');
    encoding.textContent = 'UTF-8';

    this.#flavor = document.createElement('select');
    this.#flavor.className = 'status-select';
    this.#flavor.title = 'Markdown flavour';
    this.#flavor.setAttribute('aria-label', 'Markdown flavour');

    for (const [id, flavor] of Object.entries(FLAVORS)) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = flavor.label;
      this.#flavor.append(option);
    }

    this.#flavor.addEventListener('change', () => {
      onFlavorChange(this.#flavor.value);
    });

    left.append(this.#position, this.#selection, this.#counts);
    right.append(this.#git, this.#lineEnding, encoding, this.#flavor);
    container.append(left, right);
  }

  /** Updates the bar from the editor's statistics and the tab's settings. */
  update({ stats, gitSummary, lineEnding, flavor }) {
    this.#position.textContent =
      `Ln ${stats.line}, Col ${stats.column}  ·  Char ${stats.offset}`;
    this.#position.title = 'Line, column and character offset of the caret';

    this.#selection.textContent =
      stats.selectedLength > 0 ? `${stats.selectedLength} selected` : '';

    this.#counts.textContent =
      `${stats.lineCount} lines  ·  ${stats.wordCount} words  ·  ` +
      `${stats.characterCount} chars`;

    this.#lineEnding.textContent = lineEnding === '\r\n' ? 'CRLF' : 'LF';
    this.#flavor.value = flavor;

    if (gitSummary) {
      const { added, modified, deleted } = gitSummary;

      this.#git.textContent = `Git: +${added} ~${modified} -${deleted}`;
      this.#git.title = 'Lines added, modified, deleted since the last commit';
    } else {
      this.#git.textContent = '';
    }
  }
}
