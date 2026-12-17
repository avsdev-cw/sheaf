// settings.js: user preferences, saved in the webview's local storage.

const STORAGE_KEY = 'sheaf.settings';

/** The defaults, and the full list of settings. */
const DEFAULTS = {
  // 'split', 'editor' or 'preview'
  viewMode: 'split',
  // 'auto', 'light' or 'dark'
  theme: 'auto',
  // flavour id for new documents
  flavor: 'gfm',
  wordWrap: true,
  lineNumbers: true,
  gitMargin: true,
  // columns at which to draw vertical rulers
  rulers: [80, 120],
  fontSize: 14,
  // width of the editor pane in split view, as a fraction
  splitRatio: 0.5,
  syncScroll: true,
  // underline misspelt words (British English)
  spellCheck: true,
  // 'lf', 'crlf' or 'cr': the line ending for new documents
  defaultLineEnding: 'lf',
  // an encoding id from encodings.js, for new documents
  defaultEncoding: 'utf-8',
  // 'a4', 'wide' or 'full': how wide the text column may grow (see below)
  paneWidth: 'a4',
  // the folder shown in the sidebar ('' for none), and the sidebar's state
  workspaceFolder: '',
  sidebarOpen: false,
  sidebarView: 'files',
  sidebarWidth: 260,
  showAllFiles: false,
  // recently opened folders, newest first
  recentFolders: [],
  // recently opened or saved files, newest first
  recentFiles: [],
  // paths of the documents that were open when the app last closed
  openFiles: [],
  activeFile: '',
};

export const FONT_SIZE_RANGE = { min: 10, max: 28 };

/**
 * The choices for the text column's maximum width. An A4 page is 210 mm wide,
 * which is about 794 CSS pixels; `width` is null for no limit.
 */
export const PANE_WIDTHS = {
  a4: { label: 'A4 page width', width: 794 },
  wide: { label: 'Wide', width: 1200 },
  full: { label: 'Full width', width: null },
};

let current = { ...DEFAULTS };
const listeners = new Set();

function load() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');

    current = { ...DEFAULTS, ...stored };
  } catch (err) {
    // A corrupt value is not worth failing for: start from the defaults.
    current = { ...DEFAULTS };
  }
}

/** The settings as stored by any window, or {} if there are none. */
function readStored() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch (err) {
    return {};
  }
}

/**
 * Saves one setting. Several windows (separate processes) share the stored
 * settings, so only this setting is written over what is stored, instead of
 * all of them, which would undo changes made in another window.
 */
function save(name) {
  try {
    const stored = { ...readStored(), [name]: current[name] };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch (err) {
    // Storage may be unavailable or full; settings then last for the session.
  }
}

load();

/** Returns one setting's current value. */
export function getSetting(name) {
  return current[name];
}

/** Changes one setting, saves it and tells the listeners. */
export function setSetting(name, value) {
  current = { ...current, [name]: value };
  save(name);

  for (const listener of listeners) {
    listener(name, value);
  }
}

/** Calls `listener(name, value)` whenever a setting changes. */
export function onSettingChange(listener) {
  listeners.add(listener);
}
