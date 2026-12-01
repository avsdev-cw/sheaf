// workspace.js: the folder ("workspace") feature. It owns the sidebar and the
// Find in files panel, and does the file work they ask for: creating,
// renaming, moving and deleting files, and keeping open tabs in step.

import { askQuestion, showToast } from './dialogs.js';
import { baseName, joinPath, parentPath } from './filetree.js';
import {
  createFile,
  createFolder,
  pickFolder,
  renamePath,
  revealPath,
  trashPath,
} from './platform.js';
import { addRecent } from './recent.js';
import { SearchPanel } from './searchpanel.js';
import { getSetting, setSetting } from './settings.js';
import { Sidebar } from './sidebar.js';

const MIN_SIDEBAR_WIDTH = 160;
const MAX_SIDEBAR_FRACTION = 0.6;
const RECENT_FOLDER_LIMIT = 10;

function messageOf(err) {
  return String(err?.message || err).replace(/^Error: /, '');
}

/**
 * Creates the workspace.
 *
 * `app` supplies what only the application knows: `openPath(path)`,
 * `openPathAt({ path, start, end })`, `relocateTabs(from, to)`,
 * `getOpenText(path)`, `unsavedUnder(path)` (names of open documents with
 * unsaved changes at or below a path) and `getActivePath()`.
 */
export function createWorkspace(app) {
  const sidebar = new Sidebar({
    onOpenFile: (path, options) => app.openPath(path, options),
    onCreate: (details) => createItem(details),
    onRename: (path, name) => renameItem(path, name),
    onDelete: (path) => deleteItem(path),
    onMove: (path, folder) => moveItem(path, folder),
    onReveal: (path) => reveal(path),
    onFindInFolder: (folder) => findInFolder(folder),
    onOpenFolder: () => chooseFolder(),
    onCloseFolder: () => closeFolder(),
    onShowAllChange: (showAll) => setSetting('showAllFiles', showAll),
  });

  const search = new SearchPanel({
    onOpenResult: (result) => app.openPathAt(result),
    getOpenText: (path) => app.getOpenText(path),
  });

  const splitter = document.createElement('div');

  splitter.className = 'splitter sidebar-splitter';
  splitter.setAttribute('role', 'separator');
  splitter.setAttribute('aria-orientation', 'vertical');
  splitter.setAttribute('aria-label', 'Resize the folder pane');
  splitter.tabIndex = 0;

  // ---------- Showing and hiding ----------

  function applyLayout() {
    const isOpen = getSetting('sidebarOpen');

    sidebar.element.hidden = !isOpen;
    splitter.hidden = !isOpen;
    sidebar.element.style.width = `${getSetting('sidebarWidth')}px`;
  }

  /** Shows or hides the sidebar. */
  function toggle() {
    setSetting('sidebarOpen', !getSetting('sidebarOpen'));
    applyLayout();

    if (getSetting('sidebarOpen') && sidebar.root === '') {
      chooseFolder();
    }
  }

  // ---------- Choosing the folder ----------

  /** Makes `path` the folder shown in the sidebar. */
  async function openFolder(path) {
    setSetting('workspaceFolder', path);
    setSetting('sidebarOpen', true);
    setSetting(
      'recentFolders',
      addRecent(getSetting('recentFolders'), path, RECENT_FOLDER_LIMIT),
    );

    applyLayout();
    await sidebar.setRoot(path);

    if (app.getActivePath()) {
      sidebar.setActivePath(app.getActivePath());
    }
  }

  async function chooseFolder() {
    const path = await pickFolder();

    if (path) {
      await openFolder(path);
    }
  }

  function closeFolder() {
    setSetting('workspaceFolder', '');
    search.close();
    sidebar.setRoot('');
  }

  /** Reopens the folder from the last session. */
  async function restore() {
    applyLayout();
    sidebar.setShowAll(getSetting('showAllFiles'));

    const folder = getSetting('workspaceFolder');

    if (folder === '') {
      await sidebar.setRoot('');

      return;
    }

    await sidebar.setRoot(folder);

    if (app.getActivePath()) {
      sidebar.setActivePath(app.getActivePath());
    }
  }

  // ---------- Changing files and folders ----------

  async function createItem({ folder, name, isDir }) {
    const path = joinPath(folder, name);

    try {
      await (isDir ? createFolder(path) : createFile(path));
    } catch (err) {
      return messageOf(err);
    }

    await sidebar.refreshFolder(folder);
    sidebar.select(path);

    if (!isDir) {
      app.openPath(path);
    }

    return '';
  }

  async function renameItem(path, name) {
    const target = joinPath(parentPath(path), name);

    try {
      await renamePath(path, target);
    } catch (err) {
      return messageOf(err);
    }

    app.relocateTabs(path, target);
    await sidebar.refreshFolder(parentPath(path));
    sidebar.select(target);

    return '';
  }

  async function moveItem(path, folder) {
    const target = joinPath(folder, baseName(path));

    try {
      await renamePath(path, target);
    } catch (err) {
      showToast(`Could not move ${baseName(path)}: ${messageOf(err)}`);

      return messageOf(err);
    }

    app.relocateTabs(path, target);
    await sidebar.expand(folder);
    await sidebar.refreshFolder(parentPath(path));
    sidebar.select(target);

    return '';
  }

  async function deleteItem(path) {
    const unsaved = app.unsavedUnder(path);
    const warning = unsaved.length > 0
      ? ` It is open with unsaved changes (${unsaved.join(', ')}); ` +
        'the open document is kept.'
      : '';

    const answer = await askQuestion({
      title: 'Move to the trash?',
      message: `Move "${baseName(path)}" to the trash?${warning}`,
      buttons: [
        { label: 'Move to trash', value: true, isDanger: true },
        { label: 'Cancel', value: false },
      ],
      cancelValue: false,
    });

    if (!answer) {
      return '';
    }

    try {
      await trashPath(path);
    } catch (err) {
      showToast(messageOf(err));

      return messageOf(err);
    }

    await sidebar.refreshFolder(parentPath(path));
    showToast(`Moved ${baseName(path)} to the trash`);

    return '';
  }

  async function reveal(path) {
    try {
      await revealPath(path);
    } catch (err) {
      showToast(messageOf(err));
    }
  }

  // ---------- Find in files ----------

  function findInFolder(folder, query = '') {
    const root = folder || sidebar.root;

    if (root !== '') {
      search.open(root, query);
    }
  }

  // ---------- Resizing the sidebar ----------

  splitter.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    splitter.setPointerCapture(event.pointerId);
    splitter.classList.add('is-dragging');

    const left = sidebar.element.getBoundingClientRect().left;
    const maximum = window.innerWidth * MAX_SIDEBAR_FRACTION;

    const onMove = (moveEvent) => {
      const width = Math.round(moveEvent.clientX - left);

      setSetting(
        'sidebarWidth',
        Math.min(Math.max(width, MIN_SIDEBAR_WIDTH), maximum),
      );
      applyLayout();
    };
    const onUp = () => {
      splitter.classList.remove('is-dragging');
      splitter.removeEventListener('pointermove', onMove);
      splitter.removeEventListener('pointerup', onUp);
    };

    splitter.addEventListener('pointermove', onMove);
    splitter.addEventListener('pointerup', onUp);
  });

  const KEY_STEPS = { ArrowLeft: -20, ArrowRight: 20 };

  splitter.addEventListener('keydown', (event) => {
    const step = KEY_STEPS[event.key];

    if (step === undefined) {
      return;
    }

    const width = getSetting('sidebarWidth') + step;

    event.preventDefault();
    setSetting('sidebarWidth', Math.max(width, MIN_SIDEBAR_WIDTH));
    applyLayout();
  });

  return {
    elements: {
      sidebar: sidebar.element,
      splitter,
      search: search.element,
    },
    openFolder,
    chooseFolder,
    closeFolder,
    toggle,
    restore,
    findInFolder,
    setActivePath: (path) => sidebar.setActivePath(path),
    reveal: (path) => sidebar.reveal(path),
    get hasFolder() {
      return sidebar.root !== '';
    },
    get folder() {
      return sidebar.root;
    },
  };
}
