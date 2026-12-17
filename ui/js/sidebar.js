// sidebar.js: the folder tree shown on the left.
//
// This file is only the view. It lists folders when they are opened, draws the
// tree, and reports what the user asks for through the `handlers` it is given;
// workspace.js decides what those requests mean and does the file work.

import {
  baseName,
  canMoveInto,
  hasTextExtension,
  isShown,
  joinPath,
  parentPath,
  sortEntries,
  validateName,
} from './filetree.js';
import { iconSVG } from './icons.js';
import { openContextMenu, openMenu } from './menus.js';
import { listDir } from './platform.js';

const INDENT_PX = 14;
const DRAG_THRESHOLD_PX = 5;
const REFRESH_INTERVAL_MS = 2000;

// ---------- Small helpers ----------

function createElement(tag, className, text) {
  const element = document.createElement(tag);

  element.className = className;

  if (text !== undefined) {
    element.textContent = text;
  }

  return element;
}

function createToolButton(icon, title, onClick) {
  const button = createElement('button', 'icon-button');

  button.type = 'button';
  button.title = title;
  button.setAttribute('aria-label', title);
  button.innerHTML = iconSVG(icon);
  button.addEventListener('click', onClick);

  return button;
}

/** A listing as plain text, to tell whether a folder has changed. */
function signatureOf(entries) {
  return entries
    .map((entry) => `${entry.isDir ? 'd' : 'f'}${entry.name}`)
    .sort()
    .join('\n');
}

// ---------- Sidebar ----------

export class Sidebar {
  #handlers;
  #root = '';
  #showAll = false;
  #listings = new Map();
  #expanded = new Set();
  #selected = '';
  #activePath = '';
  #editing = null;
  #rows = [];
  #errors = new Map();
  #refreshTimer = null;
  #drag = null;
  #wasDragged = false;

  #element;
  #title;
  #tree;
  #empty;

  /**
   * `handlers`: `onOpenFile(path, { shouldFocus })`,
   * `onCreate({ folder, name, isDir })`, `onRename(path, name)`,
   * `onDelete(path)`, `onMove(path, folder)`,
   * `onReveal(path)`, `onFindInFolder(folder)`, `onOpenFolder()`,
   * `onCloseFolder()` and `onShowAllChange(showAll)`. Those that change
   * something return an error message, or '' when they worked.
   */
  constructor(handlers) {
    this.#handlers = handlers;
    this.#element = createElement('aside', 'sidebar');
    this.#element.setAttribute('aria-label', 'Folder');
    this.#build();

    window.addEventListener('focus', () => this.refresh());
  }

  get element() {
    return this.#element;
  }

  get root() {
    return this.#root;
  }

  // ---------- Building ----------

  #build() {
    const header = createElement('div', 'sidebar-header');

    this.#title = createElement('span', 'sidebar-title');

    const buttons = createElement('div', 'sidebar-buttons');

    buttons.append(
      createToolButton('filePlus', 'New file', () => {
        this.beginCreate(this.#targetFolder(), false);
      }),
      createToolButton('folderPlus', 'New folder', () => {
        this.beginCreate(this.#targetFolder(), true);
      }),
      createToolButton('search', 'Find in files', () => {
        this.#handlers.onFindInFolder(this.#targetFolder());
      }),
      createToolButton('refresh', 'Refresh', () => this.refresh()),
    );

    const more = createToolButton('more', 'More', () => {
      openMenu(more, this.#moreMenuItems(), 'right');
    });

    buttons.append(more);
    header.append(this.#title, buttons);

    this.#tree = createElement('div', 'sidebar-tree');
    this.#tree.setAttribute('role', 'tree');
    this.#tree.setAttribute('aria-label', 'Files');
    this.#tree.tabIndex = 0;

    this.#empty = createElement('div', 'sidebar-empty');

    const message = createElement('p', '', 'No folder is open.');
    const open = createElement('button', 'button', 'Open folder…');

    open.type = 'button';
    open.addEventListener('click', () => this.#handlers.onOpenFolder());
    this.#empty.append(message, open);

    this.#element.append(header, this.#tree, this.#empty);

    this.#tree.addEventListener('keydown', (event) => this.#onKeyDown(event));
    this.#tree.addEventListener('contextmenu', (event) => {
      this.#onContextMenu(event);
    });
    this.#tree.addEventListener('pointerdown', (event) => {
      this.#onPointerDown(event);
    });
    this.#tree.addEventListener('click', (event) => this.#onClick(event));
  }

  #moreMenuItems() {
    return [
      {
        label: 'Show all files',
        isChecked: this.#showAll,
        action: () => this.setShowAll(!this.#showAll, { shouldNotify: true }),
      },
      { separator: true },
      {
        label: 'Reveal folder in file manager',
        action: () => this.#handlers.onReveal(this.#root),
        isDisabled: this.#root === '',
      },
      {
        label: 'Close folder',
        action: () => this.#handlers.onCloseFolder(),
        isDisabled: this.#root === '',
      },
    ];
  }

  // ---------- Public ----------

  /** Shows a folder as the root of the tree ('' for none). */
  async setRoot(path) {
    this.#root = path;
    this.#listings.clear();
    this.#errors.clear();
    this.#expanded.clear();
    this.#selected = '';
    this.#editing = null;

    this.#title.textContent = path === '' ? 'Folder' : baseName(path);
    this.#title.title = path;
    this.#tree.hidden = path === '';
    this.#empty.hidden = path !== '';

    clearInterval(this.#refreshTimer);

    if (path === '') {
      return;
    }

    await this.#load(path);
    this.#render();
    this.#refreshTimer = setInterval(() => this.refresh(), REFRESH_INTERVAL_MS);
  }

  setShowAll(showAll, { shouldNotify = false } = {}) {
    this.#showAll = showAll;
    this.#render();

    if (shouldNotify) {
      this.#handlers.onShowAllChange(showAll);
    }
  }

  /** Marks the file that is open in the editor. */
  setActivePath(path) {
    this.#activePath = path;
    this.#render();
  }

  /** Opens the folders above a path and selects it, if it is in the tree. */
  async reveal(path) {
    if (this.#root === '' || !path.startsWith(this.#root)) {
      return;
    }

    let folder = parentPath(path);
    const chain = [];

    while (folder.length > this.#root.length && folder !== parentPath(folder)) {
      chain.unshift(folder);
      folder = parentPath(folder);
    }

    for (const ancestor of chain) {
      this.#expanded.add(ancestor);
      await this.#load(ancestor);
    }

    this.#selected = path;
    this.#render();
    this.#scrollToSelection();
  }

  /** Reloads every folder that is showing, and redraws if anything changed. */
  async refresh() {
    if (this.#root === '' || this.#editing || this.#drag) {
      return;
    }

    const folders = [this.#root, ...this.#expanded];
    let hasChanged = false;

    for (const folder of folders) {
      hasChanged = (await this.#load(folder)) || hasChanged;
    }

    if (hasChanged) {
      this.#render();
    }
  }

  /** Reloads one folder at once (after the app changed it). */
  async refreshFolder(folder) {
    await this.#load(folder);
    this.#render();
  }

  /** Selects a path in the tree. */
  select(path) {
    this.#selected = path;
    this.#render();
    this.#scrollToSelection();
  }

  /** Opens a folder in the tree (and shows its contents). */
  async expand(folder) {
    this.#expanded.add(folder);
    await this.#load(folder);
    this.#render();
  }

  /** Starts typing the name of a new file or folder inside `folder`. */
  async beginCreate(folder, isDir) {
    if (this.#root === '') {
      return;
    }

    if (folder !== this.#root) {
      this.#expanded.add(folder);
    }

    await this.#load(folder);
    this.#editing = { kind: 'create', folder, isDir };
    this.#render();
  }

  /** Starts editing the name of an existing file or folder. */
  beginRename(path) {
    if (path === this.#root) {
      return;
    }

    this.#selected = path;
    this.#editing = { kind: 'rename', path };
    this.#render();
  }

  // ---------- Loading ----------

  /** Lists one folder. Returns true if what is shown for it changed. */
  async #load(folder) {
    const before = this.#listings.get(folder);

    try {
      const entries = await listDir(folder);

      this.#errors.delete(folder);
      this.#listings.set(folder, entries);

      return !before || signatureOf(before) !== signatureOf(entries);
    } catch (err) {
      const hadError = this.#errors.has(folder);

      this.#errors.set(folder, String(err));
      this.#listings.set(folder, []);
      this.#expanded.delete(folder);

      return !hadError || Boolean(before && before.length);
    }
  }

  // ---------- Drawing ----------

  /** The folders and files to show, in order, as a flat list of rows. */
  #collectRows() {
    const rows = [];

    const addFolder = (folder, depth) => {
      if (this.#editing?.kind === 'create' && this.#editing.folder === folder) {
        rows.push({ type: 'create', folder, depth });
      }

      const entries = this.#listings.get(folder) || [];
      const visible = sortEntries(
        entries.filter((entry) => isShown(entry, this.#showAll)),
      );

      for (const entry of visible) {
        const path = joinPath(folder, entry.name);
        const isExpanded = entry.isDir && this.#expanded.has(path);

        rows.push({ type: 'entry', path, entry, depth, isExpanded });

        if (isExpanded) {
          addFolder(path, depth + 1);
        }
      }
    };

    addFolder(this.#root, 0);

    return rows;
  }

  #render() {
    if (this.#root === '') {
      return;
    }

    const hadFocus = this.#tree.contains(document.activeElement);

    this.#rows = this.#collectRows();
    this.#tree.replaceChildren();

    if (this.#errors.has(this.#root)) {
      this.#tree.append(
        createElement('div', 'sidebar-message', 'This folder cannot be read.'),
      );

      return;
    }

    for (const row of this.#rows) {
      const element =
        row.type === 'create'
          ? this.#createInputRow(row)
          : this.#createRow(row);

      this.#tree.append(element);
    }

    if (this.#rows.length === 0) {
      this.#tree.append(
        createElement('div', 'sidebar-message', 'This folder is empty.'),
      );
    }

    const input = this.#tree.querySelector('.tree-input');

    if (input) {
      input.focus();
      this.#selectNamePart(input);
    } else if (hadFocus) {
      this.#tree.focus({ preventScroll: true });
    }
  }

  #createRow(row) {
    const { path, entry, depth, isExpanded } = row;
    const element = createElement('div', 'tree-row');

    element.dataset.path = path;
    element.dataset.isDir = String(entry.isDir);
    element.setAttribute('role', 'treeitem');
    element.setAttribute('aria-level', String(depth + 1));
    element.style.paddingLeft = `${depth * INDENT_PX + 6}px`;
    element.classList.toggle('is-selected', path === this.#selected);
    element.classList.toggle('is-active', path === this.#activePath);

    if (entry.isDir) {
      element.setAttribute('aria-expanded', String(isExpanded));
    }

    const twisty = createElement('span', 'tree-twisty');

    if (entry.isDir) {
      twisty.innerHTML = iconSVG(isExpanded ? 'chevronDown' : 'chevronRight');
    }

    const icon = createElement('span', 'tree-icon');

    icon.innerHTML = iconSVG(entry.isDir ? 'folder' : 'file');
    element.append(twisty, icon);

    if (this.#editing?.kind === 'rename' && this.#editing.path === path) {
      element.append(this.#createInput(entry.name));
    } else {
      const label = createElement('span', 'tree-label', entry.name);

      element.title = path;
      element.append(label);
    }

    return element;
  }

  #createInputRow({ folder, depth }) {
    const element = createElement('div', 'tree-row is-editing');
    const { isDir } = this.#editing;
    const icon = createElement('span', 'tree-icon');

    element.style.paddingLeft = `${depth * INDENT_PX + 6}px`;
    element.dataset.createIn = folder;
    icon.innerHTML = iconSVG(isDir ? 'folder' : 'file');
    element.append(createElement('span', 'tree-twisty'), icon);
    element.append(this.#createInput(''));

    return element;
  }

  // ---------- Typing a name ----------

  #createInput(value) {
    const wrapper = createElement('span', 'tree-edit');
    const input = createElement('input', 'tree-input');
    const message = createElement('span', 'tree-error');

    input.type = 'text';
    input.value = value;
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Name');
    message.setAttribute('role', 'alert');

    input.addEventListener('keydown', (event) => {
      event.stopPropagation();

      if (event.key === 'Enter') {
        event.preventDefault();
        this.#commitName(input, message);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.#cancelEditing();
      }
    });

    input.addEventListener('input', () => {
      message.textContent = '';
    });

    input.addEventListener('blur', () => {
      // A short delay lets a click elsewhere in the tree finish first.
      setTimeout(() => {
        if (this.#editing && !input.isConnected) {
          return;
        }

        if (this.#editing && document.activeElement !== input) {
          this.#cancelEditing();
        }
      }, 100);
    });

    wrapper.append(input, message);

    return wrapper;
  }

  /** Selects the name without its extension, as most file managers do. */
  #selectNamePart(input) {
    const dot = input.value.lastIndexOf('.');
    const end = dot > 0 ? dot : input.value.length;

    input.setSelectionRange(0, end);
  }

  async #commitName(input, message) {
    const editing = this.#editing;
    let name = input.value.trim();
    const problem = validateName(name);

    if (problem) {
      message.textContent = problem;

      return;
    }

    let error = '';

    if (editing.kind === 'create') {
      if (!editing.isDir && !name.includes('.')) {
        name = `${name}.md`;
      }

      error = await this.#handlers.onCreate({
        folder: editing.folder,
        name,
        isDir: editing.isDir,
      });
    } else if (name !== baseName(editing.path)) {
      error = await this.#handlers.onRename(editing.path, name);
    }

    if (error) {
      message.textContent = error;
      input.focus();

      return;
    }

    this.#editing = null;
    this.#render();
  }

  #cancelEditing() {
    if (!this.#editing) {
      return;
    }

    this.#editing = null;
    this.#render();
    this.#tree.focus({ preventScroll: true });
  }

  // ---------- Selection and keyboard ----------

  #targetFolder() {
    const path = this.#selected;

    if (path === '') {
      return this.#root;
    }

    const row = this.#rows.find((candidate) => candidate.path === path);

    if (row && row.entry.isDir) {
      return path;
    }

    return parentPath(path);
  }

  #scrollToSelection() {
    const rows = this.#tree.querySelectorAll('.tree-row.is-selected');

    rows[0]?.scrollIntoView({ block: 'nearest' });
  }

  #selectedRow() {
    return this.#rows.find((row) => row.path === this.#selected);
  }

  #moveSelection(offset) {
    const entries = this.#rows.filter((row) => row.type === 'entry');

    if (entries.length === 0) {
      return;
    }

    const index = entries.findIndex((row) => row.path === this.#selected);
    const next = Math.min(Math.max(index + offset, 0), entries.length - 1);

    this.select(entries[index < 0 ? 0 : next].path);
  }

  async #toggleFolder(path) {
    if (this.#expanded.has(path)) {
      this.#expanded.delete(path);
    } else {
      this.#expanded.add(path);
      await this.#load(path);
    }

    this.#render();
  }

  #onKeyDown(event) {
    const row = this.#selectedRow();

    switch (event.key) {
      case 'ArrowDown':
        this.#moveSelection(1);
        break;

      case 'ArrowUp':
        this.#moveSelection(-1);
        break;

      case 'Home':
        this.#moveSelection(-Infinity);
        break;

      case 'End':
        this.#moveSelection(Infinity);
        break;

      case 'ArrowRight':
        if (row?.entry.isDir && !row.isExpanded) {
          this.#toggleFolder(row.path);
        } else if (row?.isExpanded) {
          this.#moveSelection(1);
        }

        break;

      case 'ArrowLeft':
        if (row?.isExpanded) {
          this.#toggleFolder(row.path);
        } else if (row && parentPath(row.path) !== this.#root) {
          this.select(parentPath(row.path));
        }

        break;

      case 'Enter':
        if (row?.entry.isDir) {
          this.#toggleFolder(row.path);
        } else if (row) {
          this.#handlers.onOpenFile(row.path, { shouldFocus: true });
        }

        break;

      case 'F2':
        if (row) {
          this.beginRename(row.path);
        }

        break;

      case 'Delete':
        if (row) {
          this.#handlers.onDelete(row.path);
        }

        break;

      default:
        return;
    }

    event.preventDefault();
  }

  // ---------- Mouse ----------

  #rowOf(event) {
    const element = event.target.closest('.tree-row');

    if (!element || element.classList.contains('is-editing')) {
      return null;
    }

    return this.#rows.find((row) => row.path === element.dataset.path) || null;
  }

  #onClick(event) {
    if (this.#wasDragged) {
      this.#wasDragged = false;

      return;
    }

    if (event.target.closest('.tree-input')) {
      return;
    }

    const row = this.#rowOf(event);

    if (!row) {
      this.#selected = '';
      this.#render();

      return;
    }

    this.select(row.path);
    this.#tree.focus({ preventScroll: true });

    if (row.entry.isDir) {
      this.#toggleFolder(row.path);
    } else {
      // A single click only looks at the file, in a temporary tab, and the
      // focus stays in the tree so that the keyboard keeps working there. A
      // double click opens it properly. (The click count is used rather than
      // a `dblclick` event, as the tree is redrawn between the two clicks.)
      const isDoubleClick = event.detail >= 2;

      this.#handlers.onOpenFile(row.path, {
        shouldFocus: isDoubleClick,
        isPreview: !isDoubleClick,
      });
    }
  }

  #onContextMenu(event) {
    event.preventDefault();

    const row = this.#rowOf(event);

    if (row) {
      this.#selected = row.path;
      this.#render();
    }

    openContextMenu(event.clientX, event.clientY, this.#contextItems(row));
  }

  #contextItems(row) {
    const handlers = this.#handlers;
    const isFolder = !row || row.entry.isDir;
    const folder = isFolder ? row?.path || this.#root : parentPath(row.path);
    const path = row ? row.path : this.#root;

    const newFile = {
      label: 'New file',
      action: () => this.beginCreate(folder, false),
    };
    const newFolder = {
      label: 'New folder',
      action: () => this.beginCreate(folder, true),
    };
    const open = {
      label: 'Open',
      action: () => handlers.onOpenFile(path, { shouldFocus: true }),
    };
    const rename = {
      label: 'Rename',
      shortcut: 'F2',
      action: () => this.beginRename(path),
    };
    const remove = {
      label: 'Delete',
      shortcut: 'Del',
      action: () => handlers.onDelete(path),
    };
    const find = {
      label: 'Find in files',
      action: () => handlers.onFindInFolder(folder),
    };
    const reveal = {
      label: 'Reveal in file manager',
      action: () => handlers.onReveal(path),
    };
    const rule = { separator: true };

    if (!row) {
      return [newFile, newFolder, rule, find, reveal];
    }

    if (row.entry.isDir) {
      return [newFile, newFolder, rule, rename, remove, rule, find, reveal];
    }

    return [open, rule, rename, remove, rule, reveal];
  }

  // ---------- Dragging to move ----------

  #onPointerDown(event) {
    if (event.button !== 0 || event.target.closest('.tree-input')) {
      return;
    }

    const row = this.#rowOf(event);

    if (!row) {
      return;
    }

    this.#drag = {
      path: row.path,
      startX: event.clientX,
      startY: event.clientY,
      isActive: false,
      target: '',
      ghost: null,
    };

    const onMove = (moveEvent) => this.#onDragMove(moveEvent);
    const onUp = (upEvent) => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      this.#finishDrag(upEvent.type === 'pointerup');
    };

    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  }

  #onDragMove(event) {
    const drag = this.#drag;

    if (!drag) {
      return;
    }

    const distance = Math.hypot(
      event.clientX - drag.startX,
      event.clientY - drag.startY,
    );

    if (!drag.isActive && distance < DRAG_THRESHOLD_PX) {
      return;
    }

    if (!drag.isActive) {
      drag.isActive = true;
      drag.ghost = createElement('div', 'tree-ghost', baseName(drag.path));
      document.body.append(drag.ghost);
    }

    drag.ghost.style.left = `${event.clientX + 12}px`;
    drag.ghost.style.top = `${event.clientY + 8}px`;

    this.#setDropTarget(this.#dropFolderAt(event.clientX, event.clientY));
  }

  /** The folder a drop at this point would go into, or '' for none. */
  #dropFolderAt(x, y) {
    const element = document.elementFromPoint(x, y);

    if (!element || !this.#tree.contains(element)) {
      return '';
    }

    const rowElement = element.closest('.tree-row');
    let folder = this.#root;

    if (rowElement) {
      const row = this.#rows.find((r) => r.path === rowElement.dataset.path);

      if (!row) {
        return '';
      }

      folder = row.entry.isDir ? row.path : parentPath(row.path);
    }

    return canMoveInto(this.#drag.path, folder) ? folder : '';
  }

  #setDropTarget(folder) {
    this.#drag.target = folder;

    for (const element of this.#tree.querySelectorAll('.is-drop-target')) {
      element.classList.remove('is-drop-target');
    }

    this.#tree.classList.toggle('is-drop-root', folder === this.#root);

    if (folder && folder !== this.#root) {
      const target = [...this.#tree.querySelectorAll('.tree-row')].find(
        (element) => element.dataset.path === folder,
      );

      target?.classList.add('is-drop-target');
    }
  }

  async #finishDrag(isDrop) {
    const drag = this.#drag;

    this.#drag = null;
    this.#tree.classList.remove('is-drop-root');
    drag?.ghost?.remove();

    if (!drag?.isActive) {
      return;
    }

    // The click that follows a drag must not open or toggle anything.
    this.#wasDragged = true;
    setTimeout(() => {
      this.#wasDragged = false;
    }, 0);

    for (const element of this.#tree.querySelectorAll('.is-drop-target')) {
      element.classList.remove('is-drop-target');
    }

    if (isDrop && drag.target) {
      await this.#handlers.onMove(drag.path, drag.target);
    }
  }
}
