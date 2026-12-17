// spellcheck.js: finds the misspelt words in a document, with no DOM.

import { findWords } from './spellwords.js';

/** The most misspellings reported for one document. */
export const MAX_MISSPELLINGS = 2000;

/**
 * Returns the misspelt words of `text` as `{ word, start, end }`.
 *
 * `dictionary` needs a `check(word)` method. Words whose lower case form is
 * in `ignored` are accepted. Each different word is only looked up once.
 */
export function findMisspellings(text, dictionary, ignored = new Set()) {
  const verdicts = new Map();
  const found = [];

  for (const entry of findWords(text)) {
    let isCorrect = verdicts.get(entry.word);

    if (isCorrect === undefined) {
      isCorrect =
        ignored.has(entry.word.toLowerCase()) || dictionary.check(entry.word);
      verdicts.set(entry.word, isCorrect);
    }

    if (!isCorrect) {
      found.push(entry);

      if (found.length >= MAX_MISSPELLINGS) {
        break;
      }
    }
  }

  return found;
}
