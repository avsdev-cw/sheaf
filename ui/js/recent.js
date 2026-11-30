// recent.js: the list of recently opened or saved files. Pure functions on a
// list of paths, newest first; the list itself is kept in the settings.

/** How many recent files are remembered. */
export const MAX_RECENT_FILES = 10;

/** Returns the list with `path` moved (or added) to the front. */
export function addRecent(list, path, limit = MAX_RECENT_FILES) {
  if (path === '') {
    return list;
  }

  return [path, ...list.filter((entry) => entry !== path)].slice(0, limit);
}

/** Returns the list without `path`. */
export function removeRecent(list, path) {
  return list.filter((entry) => entry !== path);
}
