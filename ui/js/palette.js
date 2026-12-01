// palette.js: the command palette (Ctrl+Shift+P) and "Go to line" (Ctrl+G).
//
// The matching is pure and tested on its own; `openPalette` draws the box.
//
// Typing `:` and a number goes to that line instead of searching commands.

// ---------- Matching ----------

/**
 * Scores how well `query` matches `label`: higher is better, null is no
 * match. The query letters must appear in order; matches at the start of a
 * word, or in a run, score more.
 */
export function scoreMatch(label, query) {
  const text = label.toLowerCase();
  const wanted = query.toLowerCase().replace(/\s+/g, '');

  if (wanted === '') {
    return 0;
  }

  let score = 0;
  let position = 0;
  let previous = -2;

  for (const letter of wanted) {
    const found = text.indexOf(letter, position);

    if (found < 0) {
      return null;
    }

    const isWordStart = found === 0 || /[\s:/-]/.test(text[found - 1]);

    score += 1;
    score += isWordStart ? 5 : 0;
    score += found === previous + 1 ? 3 : 0;
    previous = found;
    position = found + 1;
  }

  // Shorter labels win ties: "Save" beats "Save as…" for "save".
  return score - text.length / 100;
}

/**
 * The commands that match `query`, best first. With no query, all of them
 * in their original order. Each command is `{ label, ... }`.
 */
export function filterCommands(commands, query) {
  if (query.trim() === '') {
    return commands;
  }

  return commands
    .map((command) => ({ command, score: scoreMatch(command.label, query) }))
    .filter((entry) => entry.score !== null)
    .sort((first, second) => second.score - first.score)
    .map((entry) => entry.command);
}

/**
 * Reads a "go to line" query such as `:42` or `: 42`. Returns the line
 * number, 0 for a bare `:` (still typing), or null if it is not one.
 */
export function parseLineQuery(query) {
  const match = /^:\s*(\d*)$/.exec(query.trim());

  if (!match) {
    return null;
  }

  return match[1] === '' ? 0 : Number(match[1]);
}

// ---------- The box ----------

/**
 * Opens the palette. `commands` is a list of `{ label, shortcut, action }`;
 * `onGoToLine(number)` handles `:42`. `initial` pre-fills the box.
 */
export function openPalette({ commands, onGoToLine, initial = '' }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'palette-backdrop';

  const box = document.createElement('div');
  box.className = 'palette';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Command palette');

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'palette-input';
  input.placeholder = 'Type a command, or : and a line number';
  input.value = initial;
  input.spellcheck = false;

  const list = document.createElement('ul');
  list.className = 'palette-list';
  list.setAttribute('role', 'listbox');

  box.append(input, list);
  backdrop.append(box);

  let shown = [];
  let selected = 0;

  const close = () => {
    backdrop.remove();
  };

  const run = (command) => {
    close();
    command.action();
  };

  const paint = () => {
    list.replaceChildren();

    const lineNumber = parseLineQuery(input.value);

    if (lineNumber !== null) {
      const hint = document.createElement('li');
      hint.className = 'palette-hint';
      hint.textContent =
        lineNumber === 0 ? 'Type a line number' : `Go to line ${lineNumber}`;
      list.append(hint);

      return;
    }

    shown.forEach((command, index) => {
      const row = document.createElement('li');
      row.className = 'palette-row';
      row.setAttribute('role', 'option');
      row.classList.toggle('is-selected', index === selected);

      const label = document.createElement('span');
      label.textContent = command.label;
      row.append(label);

      if (command.shortcut) {
        const keys = document.createElement('span');
        keys.className = 'palette-keys';
        keys.textContent = command.shortcut;
        row.append(keys);
      }

      row.addEventListener('mousedown', (event) => {
        event.preventDefault();
        run(command);
      });

      list.append(row);
    });

    list.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' });
  };

  const refresh = () => {
    shown = filterCommands(commands, input.value);
    selected = 0;
    paint();
  };

  const move = (step) => {
    if (shown.length > 0) {
      selected = (selected + step + shown.length) % shown.length;
      paint();
    }
  };

  const accept = () => {
    const lineNumber = parseLineQuery(input.value);

    if (lineNumber !== null) {
      if (lineNumber > 0) {
        close();
        onGoToLine(lineNumber);
      }

      return;
    }

    if (shown[selected]) {
      run(shown[selected]);
    }
  };

  input.addEventListener('input', refresh);

  input.addEventListener('keydown', (event) => {
    const actions = {
      Escape: close,
      Enter: accept,
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
    };
    const action = actions[event.key];

    if (action) {
      event.preventDefault();
      event.stopPropagation();
      action();
    }
  });

  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) {
      close();
    }
  });

  document.body.append(backdrop);
  refresh();
  input.focus();
}
