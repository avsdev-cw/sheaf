// spellservice.js: loads the spelling dictionary and answers questions about
// it for the rest of the program.
//
// The dictionary is fetched the first time spell checking is needed, so a
// session with spell checking off never pays for it.

import { Dictionary } from './dictionary.js';
import { spellAddWord, spellUserWords } from './platform.js';
import { findMisspellings } from './spellcheck.js';

const LANGUAGE = 'en-GB';

/** Creates the spelling service. */
export function createSpellService() {
  let dictionary = null;
  let loading = null;
  const ignored = new Set();

  async function fetchText(name) {
    const response = await fetch(`dict/${LANGUAGE}.${name}`);

    if (!response.ok) {
      throw new Error(`cannot load the ${LANGUAGE} dictionary (${name})`);
    }

    return response.text();
  }

  async function load() {
    const [affixes, words, mine] = await Promise.all([
      fetchText('aff'),
      fetchText('dic'),
      spellUserWords().catch(() => []),
    ]);

    const loaded = new Dictionary(affixes, words);

    for (const word of mine) {
      loaded.addWord(word);
    }

    dictionary = loaded;
  }

  return {
    /**
     * Loads the dictionary if that has not happened. Resolves to true when
     * it is ready, or false (after one failed attempt) when it is not.
     */
    async ready() {
      if (dictionary) {
        return true;
      }

      loading ||= load().catch((error) => {
        console.error(error);
      });
      await loading;

      return dictionary !== null;
    },

    /** The misspelt words of `text`, as `{ word, start, end }`. */
    check(text) {
      return dictionary ? findMisspellings(text, dictionary, ignored) : [];
    },

    /** Likely corrections for `word`. */
    suggest(word) {
      return dictionary ? dictionary.suggest(word) : [];
    },

    /** Accepts `word` from now on, and in every later session. */
    async addWord(word) {
      if (dictionary) {
        dictionary.addWord(word);
      }

      await spellAddWord(word);
    },

    /** Accepts `word` until the program closes. */
    ignoreWord(word) {
      ignored.add(word.toLowerCase());
    },
  };
}
