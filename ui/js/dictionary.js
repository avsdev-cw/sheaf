// dictionary.js: a spelling dictionary, with no DOM.
//
// It reads the common Hunspell format (a `.aff` file of affix rules and a
// `.dic` file of words with flags) and answers two questions: is this word
// spelt correctly, and what might the writer have meant?
//
// Only the parts of the format that the bundled dictionary uses are
// understood: single-letter flags, prefix and suffix rules (with their
// conditions and cross products), ICONV, REP, TRY, NOSUGGEST and
// ONLYINCOMPOUND. Everything else in the files is ignored. Every form of
// every word is worked out when the dictionary is loaded, so a lookup is a
// single set test.

const DEFAULT_ALPHABET = "abcdefghijklmnopqrstuvwxyz'";
const MAX_EDIT_TWO_LENGTH = 10;

// ---------- Reading the affix file ----------

/** Splits a line of the affix file into its words, ignoring comments. */
function fields(line) {
  const text = line.replace(/\s#.*$/, '').trim();

  return text === '' || text.startsWith('#') ? [] : text.split(/\s+/);
}

/** Makes one prefix or suffix rule from the parts of its line. */
function makeRule(kind, [, flag, strip, add, condition]) {
  const root = condition === undefined || condition === '.' ? '' : condition;
  const pattern = kind === 'prefix' ? `^${root}` : `${root}$`;

  return {
    kind,
    flag,
    strip: strip === '0' ? '' : strip,
    // A continuation after a slash would allow a second affix; not supported.
    add: add === '0' ? '' : add.split('/')[0],
    condition: new RegExp(pattern, 'u'),
  };
}

/** Reads the affix file into the settings the dictionary needs. */
function parseAffixes(text) {
  const affixes = {
    rules: new Map(),
    isCross: new Map(),
    replacements: [],
    conversions: [],
    alphabet: DEFAULT_ALPHABET,
    noSuggestFlag: '',
    onlyInCompoundFlag: '',
  };

  for (const line of text.split(/\r?\n/)) {
    const parts = fields(line);
    const [keyword] = parts;

    if (keyword === 'PFX' || keyword === 'SFX') {
      readAffixLine(affixes, keyword === 'PFX' ? 'prefix' : 'suffix', parts);
    } else if (keyword === 'REP' && parts.length === 3) {
      affixes.replacements.push([parts[1], parts[2].replace(/_/g, ' ')]);
    } else if (keyword === 'ICONV' && parts.length === 3) {
      affixes.conversions.push([parts[1], parts[2]]);
    } else if (keyword === 'TRY') {
      affixes.alphabet = readAlphabet(parts[1]);
    } else if (keyword === 'NOSUGGEST') {
      affixes.noSuggestFlag = parts[1];
    } else if (keyword === 'ONLYINCOMPOUND') {
      affixes.onlyInCompoundFlag = parts[1];
    } else if (keyword === 'FLAG' && parts[1] !== 'UTF-8') {
      throw new Error(`unsupported flag format "${parts[1]}"`);
    }
  }

  return affixes;
}

function readAffixLine(affixes, kind, parts) {
  // A header is "SFX D Y 4" (flag, cross product, number of rules).
  const isHeader =
    parts.length === 4 && /^[YN]$/.test(parts[2]) && /^\d+$/.test(parts[3]);

  if (isHeader) {
    affixes.isCross.set(`${kind}:${parts[1]}`, parts[2] === 'Y');

    return;
  }

  const rule = makeRule(kind, parts);
  const key = `${kind}:${rule.flag}`;

  rule.isCross = affixes.isCross.get(key) === true;

  if (!affixes.rules.has(rule.flag)) {
    affixes.rules.set(rule.flag, []);
  }

  affixes.rules.get(rule.flag).push(rule);
}

/** The lower case letters to try when suggesting, from the TRY line. */
function readAlphabet(letters = '') {
  const lower = [...new Set(letters.toLowerCase())].join('');

  return lower === '' ? DEFAULT_ALPHABET : lower;
}

// ---------- Working out every form of a word ----------

/** The word with a suffix rule applied, or null if it does not apply. */
function withSuffix(word, rule) {
  const fits = rule.condition.test(word) && word.endsWith(rule.strip);

  return fits ? word.slice(0, word.length - rule.strip.length) + rule.add : null;
}

/** The word with a prefix rule applied, or null if it does not apply. */
function withPrefix(word, rule) {
  const fits = rule.condition.test(word) && word.startsWith(rule.strip);

  return fits ? rule.add + word.slice(rule.strip.length) : null;
}

/** Every form of `word` that its flags allow, including itself. */
function expand(word, flags, affixes) {
  const forms = new Set([word]);
  const suffixed = [];
  const prefixes = [];

  for (const flag of flags) {
    for (const rule of affixes.rules.get(flag) || []) {
      if (rule.kind === 'suffix') {
        const form = withSuffix(word, rule);

        if (form !== null) {
          forms.add(form);
          suffixed.push({ form, rule });
        }
      } else {
        const form = withPrefix(word, rule);

        if (form !== null) {
          prefixes.push(rule);
          forms.add(form);
        }
      }
    }
  }

  // A prefix and a suffix that both allow it can be used together.
  for (const prefix of prefixes.filter((rule) => rule.isCross)) {
    for (const { form, rule } of suffixed) {
      if (rule.isCross) {
        forms.add(prefix.add + form.slice(prefix.strip.length));
      }
    }
  }

  return forms;
}

// ---------- Capital letters ----------

function capitalise(word) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function isAllUpper(word) {
  const isUpper = word === word.toUpperCase();

  return word.length > 1 && isUpper && word !== word.toLowerCase();
}

function isCapitalised(word) {
  return word.length > 0 && word === capitalise(word.toLowerCase());
}

/**
 * Gives a suggestion the same style of capitals as the word it replaces. A
 * suggestion that already has a capital (a proper noun) keeps it.
 */
function matchCase(original, suggestion) {
  if (isAllUpper(original)) {
    return suggestion.toUpperCase();
  }

  return isCapitalised(original) ? capitalise(suggestion) : suggestion;
}

// ---------- The dictionary ----------

/** A loaded spelling dictionary. */
export class Dictionary {
  #affixes;
  #words = new Set();
  #noSuggest = new Set();
  #personal = new Set();

  /** Builds a dictionary from the text of a `.aff` and a `.dic` file. */
  constructor(affixText, wordText) {
    this.#affixes = parseAffixes(affixText);
    this.#load(wordText);
  }

  #load(wordText) {
    const { onlyInCompoundFlag, noSuggestFlag } = this.#affixes;
    const lines = wordText.split(/\r?\n/);

    // The first line is a count of the words, which is not needed.
    const start = /^\d+$/.test(lines[0].trim()) ? 1 : 0;

    for (const line of lines.slice(start)) {
      const [entry] = line.trim().split(/\s+/);

      if (!entry) {
        continue;
      }

      const slash = entry.indexOf('/');
      const word = slash === -1 ? entry : entry.slice(0, slash);
      const flags = slash === -1 ? '' : entry.slice(slash + 1);

      if (onlyInCompoundFlag && flags.includes(onlyInCompoundFlag)) {
        continue;
      }

      const isHidden = noSuggestFlag && flags.includes(noSuggestFlag);

      for (const form of expand(word, flags, this.#affixes)) {
        this.#words.add(form);

        if (isHidden) {
          this.#noSuggest.add(form);
        }
      }
    }
  }

  /** The word with the dictionary's character conversions applied. */
  #convert(word) {
    let result = word;

    for (const [from, to] of this.#affixes.conversions) {
      result = result.split(from).join(to);
    }

    return result;
  }

  /** True if `word` is spelt correctly. */
  check(word) {
    const text = this.#convert(word);
    const lower = text.toLowerCase();

    if (this.#words.has(text) || this.#personal.has(lower)) {
      return true;
    }

    if (isAllUpper(text)) {
      return this.#words.has(lower) || this.#words.has(capitalise(lower));
    }

    return isCapitalised(text) && this.#words.has(lower);
  }

  /** Adds a word to this session's own list, so it is no longer flagged. */
  addWord(word) {
    this.#personal.add(this.#convert(word).toLowerCase());
  }

  /**
   * The form of `candidate` that the dictionary holds (as it is, or with a
   * capital for a proper noun), or null if it is unknown or never suggested.
   */
  #knownForm(candidate) {
    const forms = [candidate, capitalise(candidate)];
    const known = forms.find((form) => this.#words.has(form));

    return known === undefined || this.#noSuggest.has(known) ? null : known;
  }

  /** Whole-word replacements from the REP table, e.g. "alot" to "a lot". */
  #replacements(word) {
    const found = [];

    for (const [from, to] of this.#affixes.replacements) {
      let at = word.indexOf(from);

      while (at !== -1) {
        found.push(word.slice(0, at) + to + word.slice(at + from.length));
        at = word.indexOf(from, at + 1);
      }
    }

    return found;
  }

  /** Every string one edit away from `word`. */
  #editsOne(word) {
    const letters = [...this.#affixes.alphabet];
    const edits = new Set();

    for (let at = 0; at <= word.length; at++) {
      const before = word.slice(0, at);
      const after = word.slice(at);

      if (after !== '') {
        edits.add(before + after.slice(1));
      }

      if (after.length > 1) {
        edits.add(before + after[1] + after[0] + after.slice(2));
      }

      for (const letter of letters) {
        if (after !== '') {
          edits.add(before + letter + after.slice(1));
        }

        edits.add(before + letter + after);
      }
    }

    edits.delete(word);

    return edits;
  }

  /**
   * Up to `limit` likely corrections for a misspelt word, best first. The
   * answers use the same capitals as the word.
   */
  suggest(word, limit = 5) {
    const text = this.#convert(word);
    const lower = text.toLowerCase();
    const scored = new Map();

    const consider = (candidate, score) => {
      const parts = candidate.split(' ').map((part) => this.#knownForm(part));
      const form = parts.join(' ');

      if (parts.includes(null) || scored.has(form)) {
        return;
      }

      // Rank down a change of first letter, and a proper noun offered for a
      // word that was not written with a capital.
      const movesFirstLetter = candidate[0] === lower[0] ? 0 : 0.5;
      const isUnexpectedName = !isCapitalised(text) && isCapitalised(form);

      scored.set(form, score + movesFirstLetter + (isUnexpectedName ? 0.4 : 0));
    };

    for (const candidate of this.#replacements(lower)) {
      consider(candidate, 0.9);
    }

    const one = this.#editsOne(lower);

    for (const candidate of one) {
      consider(candidate, 1);
    }

    if (scored.size < limit && lower.length <= MAX_EDIT_TWO_LENGTH) {
      for (const first of one) {
        for (const candidate of this.#editsOne(first)) {
          consider(candidate, 2);
        }
      }
    }

    return [...scored]
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([form]) => matchCase(text, form));
  }
}
