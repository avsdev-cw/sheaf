// filetree.js: the logic behind the folder tree. No DOM and no file access,
// so it can be tested on its own.
//
// Paths are plain strings. Both "/" and "\" are accepted as separators, and a
// path made by `joinPath` uses the separator its folder already uses.

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdown', 'mkd', 'txt']);
const HIDDEN_FOLDERS = new Set(['node_modules', 'target', 'dist']);

// Characters Windows does not allow in a name; they are avoided everywhere
// so that a folder made on one system can be opened on another.
const FORBIDDEN_CHARACTERS = /[<>:"|?*\u0000-\u001f]/;

const MAX_NAME_LENGTH = 255;

// ---------- Paths ----------

function separatorOf(path) {
  return path.includes('\\') && !path.includes('/') ? '\\' : '/';
}

function lastSeparator(path) {
  return Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
}

/** The last part of a path. */
export function baseName(path) {
  return path.slice(lastSeparator(path) + 1);
}

/** Everything before the last part of a path ("/" for a top-level item). */
export function parentPath(path) {
  const index = lastSeparator(path);

  if (index <= 0) {
    return path.slice(0, index + 1) || '/';
  }

  return path.slice(0, index);
}

/** Puts a name inside a folder. */
export function joinPath(folder, name) {
  const separator = separatorOf(folder);
  const trimmed = folder.replace(/[\\/]+$/, '');

  return `${trimmed}${separator}${name}`;
}

/** Whether `path` is `folder` itself or something below it. */
export function isAtOrInside(path, folder) {
  return path === folder || isInside(path, folder);
}

/** Whether `path` is something below `folder`. */
export function isInside(path, folder) {
  const trimmed = folder.replace(/[\\/]+$/, '');

  return (
    path.length > trimmed.length + 1 &&
    path.startsWith(trimmed) &&
    /[\\/]/.test(path[trimmed.length])
  );
}

/**
 * Where a path ends up when `from` is renamed or moved to `to`: paths at or
 * below `from` move with it; others are unchanged.
 */
export function renamedPath(path, from, to) {
  if (path === from) {
    return to;
  }

  return isInside(path, from) ? to + path.slice(from.length) : path;
}

/**
 * Whether `path` may be moved into `folder`: not where it already is, and
 * never into itself or one of its own subfolders.
 */
export function canMoveInto(path, folder) {
  return parentPath(path) !== folder && !isAtOrInside(folder, path);
}

// ---------- Listing ----------

/** Folders first, then files; each group by name, ignoring case. */
export function sortEntries(entries) {
  const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: 'base',
  });

  return [...entries].sort((first, second) => {
    if (first.isDir !== second.isDir) {
      return first.isDir ? -1 : 1;
    }

    return collator.compare(first.name, second.name);
  });
}

function extensionOf(name) {
  const dot = name.lastIndexOf('.');

  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/**
 * Whether the tree shows an entry. Unless `showAll`, hidden files, build
 * folders and files that are not Markdown or text are left out.
 */
export function isShown(entry, showAll) {
  if (showAll) {
    return true;
  }

  if (entry.name.startsWith('.')) {
    return false;
  }

  if (entry.isDir) {
    return !HIDDEN_FOLDERS.has(entry.name);
  }

  return MARKDOWN_EXTENSIONS.has(extensionOf(entry.name));
}

/** Whether a name is a Markdown file (so that a new file can be given .md). */
export function hasTextExtension(name) {
  return MARKDOWN_EXTENSIONS.has(extensionOf(name));
}

// ---------- Names ----------

/**
 * Checks a name typed for a new or renamed file or folder. Returns an
 * explanation of what is wrong, or '' if the name is fine.
 */
export function validateName(name) {
  if (name.trim() === '') {
    return 'The name cannot be empty.';
  }

  if (name === '.' || name === '..') {
    return 'That is not a valid name.';
  }

  if (/[\\/]/.test(name)) {
    return 'A name cannot contain / or \\.';
  }

  if (FORBIDDEN_CHARACTERS.test(name)) {
    return 'A name cannot contain < > : " | ? * or control characters.';
  }

  if (/[. ]$/.test(name)) {
    return 'A name cannot end with a dot or a space.';
  }

  if (name.length > MAX_NAME_LENGTH) {
    return `A name can have at most ${MAX_NAME_LENGTH} characters.`;
  }

  return '';
}
