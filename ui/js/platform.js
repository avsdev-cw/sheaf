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
// before the page's scripts run.
const memoryFiles = new Map(
  Object.entries(window.__SHEAF_FILES__ || {}).map(([path, content]) => [
    path,
    { content, modified: Date.now() },
  ]),
);

function memoryRead(path) {
  const file = memoryFiles.get(path);
  if (!file) {
    throw new Error(`cannot read ${path}: file not found`);
  }

  return {
    content: file.content,
    modified: file.modified,
    size: file.content.length,
  };
}

function memoryWrite(path, content) {
  const modified = Date.now();
  memoryFiles.set(path, { content, modified });

  return modified;
}

/** For tests in a browser: create or change a file in the fake file system. */
export function setMemoryFile(path, content) {
  return memoryWrite(path, content);
}

// ---------- Files ----------

/** Reads a text file: `{ content, modified, size }` (modified is in ms). */
export async function readFile(path) {
  if (!isNative) {
    return memoryRead(path);
  }

  return tauri.core.invoke('read_file', { path });
}

/** Writes a text file and returns its new modified time in ms. */
export async function writeFile(path, content) {
  if (!isNative) {
    return memoryWrite(path, content);
  }

  return tauri.core.invoke('write_file', { path, content });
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

/** Registers a function called with the paths of files dropped on the app. */
export async function onFilesDropped(handler) {
  if (!isNative) {
    return;
  }

  await tauri.webview.getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type === 'drop') {
      handler(event.payload.paths);
    }
  });
}
