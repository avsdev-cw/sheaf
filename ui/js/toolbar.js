// toolbar.js: the Markdown formatting toolbar.

import { iconSVG } from './icons.js';

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

/** The modifier key as shown to the user: Ctrl+ or the Command symbol. */
export const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl+';

// Each group is separated from the next by a divider. A button has either an
// `icon` or a text `label`; `shortcut` is only shown in the tooltip.
const GROUPS = [
  [
    { command: 'undo', icon: 'undo', title: 'Undo', shortcut: 'Z' },
    { command: 'redo', icon: 'redo', title: 'Redo', shortcut: 'Shift+Z' },
  ],
  [
    { command: 'bold', label: 'B', title: 'Bold', shortcut: 'B' },
    {
      command: 'italic',
      label: 'I',
      title: 'Italic',
      shortcut: 'I',
      className: 'is-italic',
    },
    {
      command: 'strike',
      label: 'S',
      title: 'Strikethrough',
      className: 'is-strike',
    },
    { command: 'code', icon: 'code', title: 'Inline code' },
  ],
  [
    { command: 'h1', label: 'H1', title: 'Heading 1' },
    { command: 'h2', label: 'H2', title: 'Heading 2' },
    { command: 'h3', label: 'H3', title: 'Heading 3' },
  ],
  [
    { command: 'bullet', icon: 'bullet', title: 'Bulleted list' },
    { command: 'numbered', label: '1.', title: 'Numbered list' },
    { command: 'task', icon: 'task', title: 'Task list' },
    { command: 'quote', icon: 'quote', title: 'Quote' },
  ],
  [
    { command: 'link', icon: 'link', title: 'Link', shortcut: 'K' },
    { command: 'image', icon: 'image', title: 'Image' },
    { command: 'table', icon: 'table', title: 'Table' },
    { command: 'codeblock', icon: 'codeblock', title: 'Code block' },
    { command: 'rule', icon: 'rule', title: 'Horizontal rule' },
  ],
];

/** The formatting actions on the toolbar, for the command palette. */
export const FORMAT_ACTIONS = GROUPS.flat()
  .filter((definition) => !['undo', 'redo'].includes(definition.command))
  .map(({ command, title, shortcut }) => ({ command, title, shortcut }));

function createButton(definition, onCommand) {
  const button = document.createElement('button');
  const shortcut = definition.shortcut
    ? ` (${MOD_LABEL}${definition.shortcut})`
    : '';

  button.type = 'button';
  button.className = 'tool-button';
  button.title = definition.title + shortcut;
  button.setAttribute('aria-label', definition.title);
  button.dataset.command = definition.command;

  if (definition.className) {
    button.classList.add(definition.className);
  }

  if (definition.icon) {
    button.innerHTML = iconSVG(definition.icon);
  } else {
    button.textContent = definition.label;
  }

  // Keep the focus (and the selection) in the editor while clicking.
  button.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });

  button.addEventListener('click', () => {
    onCommand(definition.command);
  });

  return button;
}

/** Fills `container` with the toolbar; `onCommand(name)` runs a command. */
export function buildToolbar(container, onCommand) {
  container.setAttribute('role', 'toolbar');
  container.setAttribute('aria-label', 'Formatting');

  GROUPS.forEach((group, idx) => {
    if (idx > 0) {
      const divider = document.createElement('span');
      divider.className = 'tool-divider';
      container.append(divider);
    }

    for (const definition of group) {
      container.append(createButton(definition, onCommand));
    }
  });
}
