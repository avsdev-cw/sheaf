// encodings.js: the text encodings Sheaf can read and write, with no DOM.
//
// The decoding and encoding itself is done in Rust (see encodings.rs). This
// file holds the list, so the menus and the saved state agree on the names.

export const UTF8 = 'utf-8';

/**
 * The supported encodings, in the order they are listed. Writing UTF-16
 * always includes a byte order mark.
 */
export const ENCODINGS = [
  { id: 'utf-8', label: 'UTF-8' },
  { id: 'utf-8-bom', label: 'UTF-8 with BOM' },
  { id: 'utf-16le', label: 'UTF-16 LE' },
  { id: 'utf-16be', label: 'UTF-16 BE' },
  { id: 'windows-1252', label: 'Windows-1252 (Western)' },
  { id: 'iso-8859-1', label: 'ISO-8859-1 (Latin 1)' },
];

/** True for the id of a supported encoding. */
export function isEncoding(id) {
  return ENCODINGS.some((encoding) => encoding.id === id);
}

/** The id to use for `value`: itself if supported, else UTF-8. */
export function toEncoding(value) {
  return isEncoding(value) ? value : UTF8;
}

/** The name to show for an encoding id. */
export function encodingLabel(id) {
  const found = ENCODINGS.find((encoding) => encoding.id === id);

  return found ? found.label : 'UTF-8';
}

/**
 * The part of an error from the Rust side that names a character the chosen
 * encoding cannot hold, or null for any other error. The error text starts
 * with "unmappable:" followed by the character.
 */
export function unmappableCharacter(error) {
  const text = error instanceof Error ? error.message : String(error);
  const marker = 'unmappable:';

  if (!text.startsWith(marker)) {
    return null;
  }

  const [character] = [...text.slice(marker.length)];

  return character || '?';
}
