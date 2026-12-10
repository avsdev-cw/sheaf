// searchpanel.js: "Find in files". A panel along the bottom of the window that
// searches the Markdown and text files under a folder and lists the matches.

import { describeMatches, findAll, DEFAULT_FIND_OPTIONS } from './find.js';
import { createLineText } from './findpanel.js';
import { baseName } from './filetree.js';
import { iconSVG } from './icons.js';
import { findTextFiles, readFile } from './platform.js';

const MAX_FILES = 5000;
const MAX_RESULTS = 2000;
const MAX_MATCHES_PER_FILE = 200;
const PARALLEL_READS = 8;

function createElement(tag, className, text) {
  const element = document.createElement(tag);

  element.className = className;

  if (text !== undefined) {
    element.textContent = text;
  }

  return element;
}

/** The path of a file relative to the folder that was searched. */
function relativeTo(folder, path) {
  const trimmed = folder.replace(/[\\/]+$/, '');

  return path.startsWith(trimmed) ? path.slice(trimmed.length + 1) : path;
}

export class SearchPanel {
  #root;
  #title;
  #input;
  #status;
  #list;
  #options = { ...DEFAULT_FIND_OPTIONS };
  #folder = '';
  #runId = 0;
  #handlers;

  /**
   * `handlers.onOpenResult({ path, start, end })` opens a match;
   * `handlers.getOpenText(path)` returns the text of a file that is open in
   * a tab (which may have unsaved changes), or null.
   */
  constructor(handlers) {
    this.#handlers = handlers;
    this.#root = createElement('section', 'findpanel searchpanel');
    this.#root.setAttribute('aria-label', 'Find in files');
    this.#root.hidden = true;
    this.#build();
  }

  get element() {
    return this.#root;
  }

  get isOpen() {
    return !this.#root.hidden;
  }

  #build() {
    const header = createElement('div', 'findpanel-header searchpanel-header');

    this.#title = createElement('span', 'findpanel-title');

    this.#input = createElement('input', 'find-input searchpanel-input');
    this.#input.type = 'text';
    this.#input.placeholder = 'Find in files';
    this.#input.setAttribute('aria-label', 'Find in files');
    this.#input.spellcheck = false;
    this.#input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.search();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
      }
    });

    const toggles = [
      ['matchCase', 'Aa', 'Match case'],
      ['wholeWord', 'ab', 'Whole word'],
      ['useRegex', '.*', 'Regular expression'],
    ];
    const controls = createElement('div', 'searchpanel-controls');

    controls.append(this.#input);

    for (const [name, label, title] of toggles) {
      const button = createElement('button', 'find-button find-toggle', label);

      button.type = 'button';
      button.title = title;
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        this.#options[name] = !this.#options[name];
        button.setAttribute('aria-pressed', String(this.#options[name]));
        this.search();
      });
      controls.append(button);
    }

    const go = createElement('button', 'find-button find-text-button');

    go.textContent = 'Search';
    go.type = 'button';
    go.addEventListener('click', () => this.search());
    controls.append(go);

    this.#status = createElement('span', 'searchpanel-status');

    const close = createElement('button', 'icon-button');

    close.type = 'button';
    close.title = 'Close';
    close.setAttribute('aria-label', 'Close');
    close.innerHTML = iconSVG('close');
    close.addEventListener('click', () => this.close());

    header.append(this.#title, controls, this.#status, close);

    this.#list = createElement('div', 'findpanel-list');
    this.#root.append(header, this.#list);
  }

  /** Shows the panel for a folder, optionally starting a search at once. */
  open(folder, query = '') {
    this.#folder = folder;
    this.#title.textContent = `Find in ${baseName(folder)}`;
    this.#root.hidden = false;

    if (query !== '') {
      this.#input.value = query;
    }

    this.#input.focus();
    this.#input.select();

    if (query !== '') {
      this.search();
    }
  }

  close() {
    this.#runId++;
    this.#root.hidden = true;
  }

  // ---------- Searching ----------

  async search() {
    const query = this.#input.value;
    const runId = ++this.#runId;

    this.#list.replaceChildren();

    if (query === '') {
      this.#status.textContent = '';

      return;
    }

    this.#status.textContent = 'Searching…';

    const paths = await findTextFiles(this.#folder, MAX_FILES);
    const found = [];
    let total = 0;
    let isFull = false;
    let next = 0;

    const worker = async () => {
      while (next < paths.length && runId === this.#runId && !isFull) {
        const path = paths[next++];
        const result = await this.#searchFile(path, query);

        if (runId !== this.#runId) {
          return;
        }

        if (result.error) {
          this.#status.textContent = 'Invalid pattern';
          isFull = true;

          return;
        }

        if (result.items.length > 0) {
          found.push(result);
          total += result.items.length;
          isFull = total >= MAX_RESULTS;
        }
      }
    };

    await Promise.all(Array.from({ length: PARALLEL_READS }, worker));

    const isInvalid = this.#status.textContent === 'Invalid pattern';

    if (runId !== this.#runId || isInvalid) {
      return;
    }

    found.sort((first, second) => first.path.localeCompare(second.path));
    this.#showResults(found, total, paths.length, isFull);
  }

  async #searchFile(path, query) {
    let text = this.#handlers.getOpenText(path);

    if (text === null) {
      try {
        text = (await readFile(path)).content;
      } catch (err) {
        // Unreadable (for example a binary file): nothing to search.
        return { path, items: [] };
      }
    }

    // The editor works with "\n" line endings, so offsets must too.
    const normalized = text.replace(/\r\n?/g, '\n');
    const { matches, error } = findAll(
      normalized,
      query,
      this.#options,
      MAX_MATCHES_PER_FILE,
    );

    if (error) {
      return { path, error, items: [] };
    }

    return { path, items: describeMatches(normalized, matches) };
  }

  #showResults(found, total, fileCount, isFull) {
    const more = isFull ? '+' : '';
    const noun = total === 1 ? 'result' : 'results';

    this.#status.textContent =
      `${total}${more} ${noun} in ${found.length} of ${fileCount} files`;

    if (found.length === 0) {
      this.#list.append(createElement('div', 'findpanel-empty', 'No results'));

      return;
    }

    for (const file of found) {
      const heading = createElement('div', 'search-file');
      const name = baseName(file.path);
      const relative = relativeTo(this.#folder, file.path);

      heading.title = file.path;
      heading.append(
        createElement('span', 'search-file-name', name),
        createElement(
          'span',
          'search-file-folder',
          relative.slice(0, relative.length - name.length),
        ),
        createElement('span', 'search-count', String(file.items.length)),
      );
      this.#list.append(heading);

      for (const item of file.items) {
        this.#list.append(this.#createResultRow(file.path, item));
      }
    }
  }

  #createResultRow(path, item) {
    const row = createElement('button', 'result');
    const place = `${item.line}:${item.column}`;
    const position = createElement('span', 'result-position', place);

    row.type = 'button';
    row.append(position, createLineText(item));
    row.addEventListener('click', () => {
      this.#handlers.onOpenResult({ path, start: item.start, end: item.end });
    });

    return row;
  }
}
