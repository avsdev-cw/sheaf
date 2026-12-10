// statusbar.js: the bar along the bottom of the window.

import { encodingLabel } from './encodings.js';
import { lineEndingLabel, describeCounts } from './lineending.js';
import { FLAVORS } from './markdown.js';

function createItem(className) {
  const element = document.createElement('span');
  element.className = `status-item ${className}`;

  return element;
}

function createButton(className, title, onClick) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = `status-item status-button ${className}`;
  element.title = title;
  element.addEventListener('click', () => onClick(element));

  return element;
}

/** Builds the status bar inside `container`. */
export class StatusBar {
  #position;
  #selection;
  #counts;
  #git;
  #lineEnding;
  #encoding;
  #flavor;

  /**
   * `onFlavorChange(id)` is called when the user picks another flavour.
   * `onLineEndingClick(button)` and `onEncodingClick(button)` are called when
   * those items are clicked; they should open a menu above `button`.
   */
  constructor(container, handlers) {
    const { onFlavorChange, onLineEndingClick, onEncodingClick } = handlers;

    const left = document.createElement('div');
    left.className = 'status-group';

    const right = document.createElement('div');
    right.className = 'status-group';

    this.#position = createItem('status-position');
    this.#selection = createItem('status-selection');
    this.#counts = createItem('status-counts');
    this.#git = createItem('status-git');
    this.#lineEnding = createButton(
      'status-line-ending',
      'Line ending: click to change',
      onLineEndingClick,
    );
    this.#encoding = createButton(
      'status-encoding',
      'Encoding: click to change',
      onEncodingClick,
    );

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
    right.append(this.#git, this.#lineEnding, this.#encoding, this.#flavor);
    container.append(left, right);
  }

  /** Updates the bar from the editor's statistics and the tab's settings. */
  update({ stats, gitSummary, lineEnding, lineEndingInfo, encoding, flavor }) {
    this.#position.textContent =
      `Ln ${stats.line}, Col ${stats.column}  ·  Char ${stats.offset}`;
    this.#position.title = 'Line, column and character offset of the caret';

    this.#selection.textContent =
      stats.selectedLength > 0 ? `${stats.selectedLength} selected` : '';

    this.#counts.textContent =
      `${stats.lineCount} lines  ·  ${stats.wordCount} words  ·  ` +
      `${stats.characterCount} chars`;

    this.#showLineEnding(lineEnding, lineEndingInfo);
    this.#encoding.textContent = encodingLabel(encoding);
    this.#flavor.value = flavor;

    if (gitSummary) {
      const { added, modified, deleted } = gitSummary;

      this.#git.textContent = `Git: +${added} ~${modified} -${deleted}`;
      this.#git.title = 'Lines added, modified, deleted since the last commit';
    } else {
      this.#git.textContent = '';
    }
  }

  /** Shows the line ending, and says so when the file mixes several. */
  #showLineEnding(lineEnding, info) {
    const label = lineEndingLabel(lineEnding);

    if (info && info.isMixed) {
      this.#lineEnding.textContent = `${label} (mixed)`;
      this.#lineEnding.title =
        `This file mixes line endings (${describeCounts(info.counts)}). ` +
        'Saving makes them all the same. Click to choose.';

      return;
    }

    this.#lineEnding.textContent = label;
    this.#lineEnding.title = 'Line ending: click to change';
  }
}
