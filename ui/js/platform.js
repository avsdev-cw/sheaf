// platform.js: everything that talks to the operating system.
//
// In the desktop app these calls go to the Rust side through Tauri. When the
// UI is opened in a plain browser (for development and automated checks) they
// fall back to an in-memory file system, so the rest of the code never has to
// care which one it is running on.

const tauri = window.__TAURI__;

/** True when running inside the Tauri desktop shell. */
export const isNative = Boolean(tauri);

// ---------- Paths ----------

/** The last part of a path: `/a/b/notes.md` becomes `notes.md`. */
export function fileName(path) {
  return path.split(/[\\/]/).pop();
}

/** Everything before the last part of a path. */
export function directoryName(path) {
  const parts = path.split(/[\\/]/);
  parts.pop();

  return parts.join('/') || '/';
}

// ---------- Browser fallback ----------

// A tiny in-memory file system, so the UI can be exercised without Tauri.
// A test can pre-load it by defining `window.__SHEAF_FILES__` ({ path: text })
// before the page's scripts run. A value may also be `{ content, encoding,
// guessed }` to pretend a file was read in another encoding.
const memoryFiles = new Map(
  Object.entries(window.__SHEAF_FILES__ || {}).map(([path, value]) => {
    const file = typeof value === 'string' ? { content: value } : value;

    return [path, { encoding: 'utf-8', guessed: false, ...file, modified: Date.now() }];
  }),
);

// The characters Windows-1252 has beyond Latin 1 (the real check is in Rust).
const WINDOWS_1252_EXTRAS = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

/** Mirrors the Rust side: throws `unmappable:X` for a character that is lost. */
function memoryCheckEncodable(content, encoding) {
  const isLimited = encoding === 'iso-8859-1' || encoding === 'windows-1252';

  if (!isLimited) {
    return;
  }

  for (const character of content) {
    const isExtra =
      encoding === 'windows-1252' && WINDOWS_1252_EXTRAS.includes(character);

    if (character.codePointAt(0) > 0xff && !isExtra) {
      throw new Error(`unmappable:${character}`);
    }
  }
}

function memoryRead(path) {
  const file = memoryFiles.get(path);
  if (!file) {
    throw new Error(`cannot read ${path}: file not found`);
  }

  return {
    content: file.content,
    encoding: file.encoding,
    guessed: file.guessed,
    modified: file.modified,
    size: file.content.length,
  };
}

function memoryWrite(path, content, encoding = 'utf-8') {
  memoryCheckEncodable(content, encoding);

  const modified = Date.now();
  memoryFiles.set(path, { content, modified, encoding, guessed: false });

  return modified;
}

// Folders in the fake file system: every folder that holds a file exists, and
// empty folders are remembered here.
const memoryFolders = new Set();

function memoryChildren(folder) {
  const prefix = folder.endsWith('/') ? folder : `${folder}/`;
  const children = new Map();

  const note = (path, isFolder, modified) => {
    if (!path.startsWith(prefix) || path === prefix) {
      return;
    }

    const rest = path.slice(prefix.length);
    const [name] = rest.split('/');
    const isDir = isFolder || rest.includes('/');

    if (!children.has(name) || isDir) {
      children.set(name, { name, isDir, modified });
    }
  };

  for (const [path, file] of memoryFiles) {
    note(path, false, file.modified);
  }

  for (const path of memoryFolders) {
    note(path, true, 0);
  }

  return [...children.values()];
}

function memoryExists(path) {
  return memoryFiles.has(path) || memoryIsFolder(path);
}

function memoryIsFolder(path) {
  return memoryFolders.has(path) || memoryChildren(path).length > 0;
}

/** Moves every file and folder at or under `from` to `to` (null: delete). */
function memoryMove(from, to) {
  for (const [path, file] of [...memoryFiles]) {
    if (path === from || path.startsWith(`${from}/`)) {
      memoryFiles.delete(path);

      if (to !== null) {
        memoryFiles.set(to + path.slice(from.length), file);
      }
    }
  }

  for (const path of [...memoryFolders]) {
    if (path === from || path.startsWith(`${from}/`)) {
      memoryFolders.delete(path);

      if (to !== null) {
        memoryFolders.add(to + path.slice(from.length));
      }
    }
  }
}

/** For tests in a browser: create or change a file in the fake file system. */
export function setMemoryFile(path, content, encoding = 'utf-8') {
  return memoryWrite(path, content, encoding);
}

/** For tests in a browser: the encoding a fake file was last written in. */
export function memoryFileEncoding(path) {
  return memoryFiles.get(path)?.encoding ?? null;
}

// ---------- Files ----------

/**
 * Reads a text file, working out its encoding:
 * `{ content, encoding, guessed, modified, size }` (modified is in ms).
 * `guessed` is true when the encoding was a fallback.
 */
export async function readFile(path) {
  if (!isNative) {
    return memoryRead(path);
  }

  return tauri.core.invoke('read_file', { path });
}

/** Reads a text file as the given encoding. The result is as for readFile. */
export async function readFileAs(path, encoding) {
  if (!isNative) {
    return { ...memoryRead(path), encoding, guessed: false };
  }

  return tauri.core.invoke('read_file_as', { path, encoding });
}

/**
 * Writes a text file and returns its new modified time in ms. It fails with
 * an error starting "unmappable:" if `encoding` cannot hold a character.
 */
export async function writeFile(path, content, encoding = 'utf-8') {
  if (!isNative) {
    return memoryWrite(path, content, encoding);
  }

  return tauri.core.invoke('write_file', { path, content, encoding });
}

/** Returns `{ modified, size }`, or null if the file no longer exists. */
export async function statFile(path) {
  if (!isNative) {
    const file = memoryFiles.get(path);

    return file ? { modified: file.modified, size: file.content.length } : null;
  }

  return tauri.core.invoke('stat_file', { path });
}

/** The committed (HEAD) text of a file, or null when it is not in git. */
export async function gitHeadContent(path) {
  if (!isNative) {
    return null;
  }

  return tauri.core.invoke('git_head_content', { path });
}

// ---------- Spelling words ----------

const USER_WORDS_KEY = 'sheaf.userWords';

/** The words the user has added to the spelling dictionary. */
export async function spellUserWords() {
  if (!isNative) {
    return JSON.parse(localStorage.getItem(USER_WORDS_KEY) || '[]');
  }

  return tauri.core.invoke('spell_user_words');
}

/** Adds a word to the user's spelling dictionary, for good. */
export async function spellAddWord(word) {
  if (!isNative) {
    const words = await spellUserWords();

    if (!words.some((known) => known.toLowerCase() === word.toLowerCase())) {
      words.push(word);
      localStorage.setItem(USER_WORDS_KEY, JSON.stringify(words));
    }

    return;
  }

  await tauri.core.invoke('spell_add_word', { word });
}

// ---------- Dialogs and system ----------

/** Shows the Open dialog and returns the chosen paths (possibly none). */
export async function pickOpenFiles() {
  if (!isNative) {
    return [];
  }

  return tauri.core.invoke('pick_open_files');
}

/** Shows the Save dialog and returns the chosen path, or null if cancelled. */
export async function pickSaveFile(suggestedName) {
  if (!isNative) {
    return `/memory/${suggestedName}`;
  }

  return tauri.core.invoke('pick_save_file', { suggestedName });
}

/** Opens a web address in the user's browser. */
export async function openExternal(url) {
  if (!isNative) {
    window.open(url, '_blank', 'noopener');

    return;
  }

  await tauri.core.invoke('open_external', { url });
}

/** Files named on the command line when the app was started. */
export async function startupFiles() {
  if (!isNative) {
    return [];
  }

  return tauri.core.invoke('startup_files');
}

/** A URL the webview can load for a local file (used for images). */
export function localFileURL(path) {
  if (!isNative) {
    return '';
  }

  return tauri.core.convertFileSrc(path);
}

// ---------- Window ----------

export async function setWindowTitle(title) {
  document.title = title;

  if (isNative) {
    await tauri.window.getCurrentWindow().setTitle(title);
  }
}

/**
 * Registers a function that is asked before the window closes. It returns a
 * promise of true to allow the close, or false to keep the window open.
 */
export async function onCloseRequested(canClose) {
  if (!isNative) {
    return;
  }

  const appWindow = tauri.window.getCurrentWindow();

  await appWindow.onCloseRequested(async (event) => {
    event.preventDefault();

    if (await canClose()) {
      await appWindow.destroy();
    }
  });
}

/** Asks the window to close, as its close button does (see above). */
export async function closeWindow() {
  if (isNative) {
    await tauri.window.getCurrentWindow().close();
  }
}

/**
 * Registers what happens when files are dragged onto the app: `onDrop` is
 * called with the dropped paths, and `onHover(isOver)` when a drag enters or
 * leaves the window (for a "drop here" hint).
 */
export async function onFilesDropped(onDrop, onHover = () => {}) {
  if (!isNative) {
    return;
  }

  await tauri.webview.getCurrentWebview().onDragDropEvent((event) => {
    const { type } = event.payload;

    if (type === 'enter' || type === 'over') {
      onHover(true);

      return;
    }

    onHover(false);

    if (type === 'drop') {
      onDrop(event.payload.paths);
    }
  });
}

// ---------- Folders ----------

/** Lists a folder: `[{ name, isDir, modified }]`, in no particular order. */
export async function listDir(path) {
  if (!isNative) {
    if (!memoryIsFolder(path)) {
      throw new Error(`cannot list ${path}: no such folder`);
    }

    return memoryChildren(path);
  }

  return tauri.core.invoke('list_dir', { path });
}

/** True if `path` is a folder that can be listed. */
export async function isFolder(path) {
  try {
    await listDir(path);

    return true;
  } catch (err) {
    return false;
  }
}

/** Creates a new empty file; fails if something is already there. */
export async function createFile(path) {
  if (!isNative) {
    if (memoryExists(path)) {
      throw new Error(`cannot create ${path}: it already exists`);
    }

    memoryWrite(path, '');

    return;
  }

  await tauri.core.invoke('create_file', { path });
}

/** Creates a new folder; fails if something is already there. */
export async function createFolder(path) {
  if (!isNative) {
    if (memoryExists(path)) {
      throw new Error(`cannot create ${path}: it already exists`);
    }

    memoryFolders.add(path);

    return;
  }

  await tauri.core.invoke('create_dir', { path });
}

/** Renames or moves a file or folder; never replaces an existing one. */
export async function renamePath(from, to) {
  if (!isNative) {
    if (memoryExists(to)) {
      throw new Error(`${to} already exists`);
    }

    memoryMove(from, to);

    return;
  }

  await tauri.core.invoke('rename_path', { from, to });
}

/** Moves a file or folder to the trash. */
export async function trashPath(path) {
  if (!isNative) {
    memoryMove(path, null);

    return;
  }

  await tauri.core.invoke('trash_path', { path });
}

/** The Markdown and text files under a folder, for searching them. */
export async function findTextFiles(root, limit) {
  if (!isNative) {
    const pattern = /\.(md|markdown|mdown|mkd|txt)$/i;
    const skipped = ['node_modules', 'target', 'dist'];
    const isSkipped = (name) => name.startsWith('.') || skipped.includes(name);

    return [...memoryFiles.keys()]
      .filter((path) => path.startsWith(`${root}/`) && pattern.test(path))
      .filter((path) => {
        const folders = path.slice(root.length + 1).split('/').slice(0, -1);

        return !folders.some(isSkipped);
      })
      .sort()
      .slice(0, limit);
  }

  return tauri.core.invoke('find_text_files', { root, limit });
}

/** Shows the Open Folder dialog; null if cancelled. */
export async function pickFolder() {
  if (!isNative) {
    return window.__SHEAF_FOLDER__ || null;
  }

  return tauri.core.invoke('pick_folder');
}

/** Shows a file or folder in the system file manager. */
export async function revealPath(path) {
  if (!isNative) {
    return;
  }

  await tauri.core.invoke('reveal_path', { path });
}

// ---------- Windows ----------

/** True if this instance was started by "New window" and should start empty. */
export async function isNewWindow() {
  if (!isNative) {
    return new URLSearchParams(window.location.search).has('new');
  }

  return tauri.core.invoke('is_new_window');
}

/** Starts another, independent copy of the application. */
export async function openNewWindow() {
  if (!isNative) {
    window.open('?new', '_blank');

    return;
  }

  await tauri.core.invoke('new_window');
}

// ---------- Crash recovery ----------

// In the browser (tests) the copies are kept in memory, and the leftovers of
// a "crashed" window can be supplied as `window.__SHEAF_ORPHANS__`.
const memoryRecovery = new Map();

/** Starts this window's recovery session. */
export async function recoveryStart() {
  if (isNative) {
    await tauri.core.invoke('recovery_start');
  }

  window.__SHEAF_RECOVERY__ = memoryRecovery;
}

/** Keeps a copy of one document's unsaved state under `name`. */
export async function recoveryWrite(name, content) {
  if (!isNative) {
    memoryRecovery.set(name, content);

    return;
  }

  await tauri.core.invoke('recovery_write', { name, content });
}

/** Forgets a document's copy. */
export async function recoveryRemove(name) {
  if (!isNative) {
    memoryRecovery.delete(name);

    return;
  }

  await tauri.core.invoke('recovery_remove', { name });
}

/** The copies left by windows that crashed: `[{ name, entries }]`. */
export async function recoveryOrphans() {
  if (!isNative) {
    return window.__SHEAF_ORPHANS__ ?? [];
  }

  return tauri.core.invoke('recovery_orphans');
}

/** Deletes a crashed window's leftovers, once they have been recovered. */
export async function recoveryDiscard(name) {
  if (!isNative) {
    window.__SHEAF_ORPHANS__ = (window.__SHEAF_ORPHANS__ ?? []).filter(
      (orphan) => orphan.name !== name,
    );

    return;
  }

  await tauri.core.invoke('recovery_discard', { name });
}

/** Ends this window's session: closing normally, nothing to recover. */
export async function recoveryEnd() {
  if (!isNative) {
    memoryRecovery.clear();

    return;
  }

  await tauri.core.invoke('recovery_end');
}
