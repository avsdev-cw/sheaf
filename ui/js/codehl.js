// codehl.js: a small, dependency-free, regex-based code highlighter.
//
// It is used for fenced code blocks in the preview and for the lines inside
// fences in the editor. The output is HTML with <span class="tok-*"> wrappers.
// The text content of the output is always identical to the input: the editor
// overlay relies on that to keep the caret aligned.

// ---------- Helpers ----------

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

function escapeHTML(text) {
  return text.replace(/[&<>"]/g, (char) => HTML_ESCAPES[char]);
}

function wordSet(text) {
  return new Set(text.split(/\s+/).filter(Boolean));
}

function escapeForPattern(text) {
  return text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}

function wrapToken(className, text) {
  return `<span class="${className}">${escapeHTML(text)}</span>`;
}

// ---------- Keyword sets ----------

const KEYWORDS_C = wordSet(`
  if else for while do switch case default break continue return goto sizeof
  typedef struct union enum static extern const volatile register inline void
  int char short long float double signed unsigned auto class public private
  protected namespace template typename new delete this using virtual override
  bool nullptr
`);

const KEYWORDS_JAVASCRIPT = wordSet(`
  break case catch class const continue debugger default delete do else export
  extends finally for function if import in instanceof let new of return super
  switch this throw try typeof var void while with yield async await static get
  set from as type interface implements public private protected readonly enum
  namespace declare abstract keyof
`);

const KEYWORDS_PYTHON = wordSet(`
  and as assert async await break class continue def del elif else except
  finally for from global if import in is lambda nonlocal not or pass raise
  return try while with yield self match case
`);

const KEYWORDS_RUST = wordSet(`
  as async await break const continue crate dyn else enum extern fn for if impl
  in let loop match mod move mut pub ref return self Self static struct super
  trait type unsafe use where while
`);

const KEYWORDS_GO = wordSet(`
  break case chan const continue default defer else fallthrough for func go
  goto if import interface map package range return select struct switch type
  var
`);

const KEYWORDS_JAVA = wordSet(`
  abstract assert boolean break byte case catch char class const continue
  default do double else enum extends final finally float for goto if
  implements import instanceof int interface long native new package private
  protected public return short static super switch synchronized this throw
  throws transient try void volatile while var record namespace using string
  bool object foreach in is as override virtual readonly
`);

const KEYWORDS_SHELL = wordSet(`
  if then else elif fi for while until do done case esac in function select
  time return exit break continue local export readonly declare unset source
  alias echo cd
`);

const KEYWORDS_POWERSHELL = wordSet(`
  if else elseif foreach for while do switch function param return begin
  process end try catch finally throw in
`);

const KEYWORDS_SQL = wordSet(`
  select from where and or not insert into values update set delete create
  table drop alter add column index primary key foreign references join left
  right inner outer full on group by order having limit offset as distinct
  union all null is in like between exists case when then else end count sum
  avg min max asc desc view database if
`);

const KEYWORDS_RUBY = wordSet(`
  alias and begin break case class def defined do else elsif end ensure for if
  in module next nil not or redo rescue retry return self super then undef
  unless until when while yield require include extend attr_accessor puts
`);

const KEYWORDS_PHP = wordSet(`
  abstract and array as break callable case catch class clone const continue
  declare default do echo else elseif empty extends final finally fn for
  foreach function global if implements include instanceof interface isset
  list namespace new or print private protected public require return static
  switch throw trait try unset use var while yield
`);

const KEYWORDS_LUA = wordSet(`
  and break do else elseif end for function goto if in local nil not or repeat
  return then until while
`);

const KEYWORDS_NONE = new Set();

// Words that are highlighted as literal values in every language.
const LITERALS = wordSet(`
  true false null undefined nil None True False NaN Infinity this self
`);

// ---------- Language table ----------

const LANGUAGES = new Map();

/**
 * Registers one configuration under several names (aliases).
 *
 * `lineComments` and `blockComment` describe comment syntax, `quotes` lists the
 * string delimiters, and the boolean flags switch on language-specific rules.
 */
function defineLanguage(names, config) {
  for (const name of names.split(' ')) {
    LANGUAGES.set(name, config);
  }
}

const SLASH_COMMENT = ['//'];
const C_BLOCK_COMMENT = ['/*', '*/'];

defineLanguage('js javascript jsx mjs cjs ts typescript tsx', {
  lineComments: SLASH_COMMENT,
  blockComment: C_BLOCK_COMMENT,
  quotes: '"\'`',
  keywords: KEYWORDS_JAVASCRIPT,
  highlightCalls: true,
  highlightTypes: true,
});

defineLanguage('c h cpp c++ cc hpp', {
  lineComments: SLASH_COMMENT,
  blockComment: C_BLOCK_COMMENT,
  quotes: '"\'',
  keywords: KEYWORDS_C,
  highlightCalls: true,
  highlightTypes: true,
});

defineLanguage('java kotlin kt scala cs csharp swift dart', {
  lineComments: SLASH_COMMENT,
  blockComment: C_BLOCK_COMMENT,
  quotes: '"\'',
  keywords: KEYWORDS_JAVA,
  highlightCalls: true,
  highlightTypes: true,
});

defineLanguage('go golang', {
  lineComments: SLASH_COMMENT,
  blockComment: C_BLOCK_COMMENT,
  quotes: '"\'`',
  keywords: KEYWORDS_GO,
  highlightCalls: true,
  highlightTypes: true,
});

defineLanguage('rust rs', {
  lineComments: SLASH_COMMENT,
  blockComment: C_BLOCK_COMMENT,
  quotes: '"\'',
  keywords: KEYWORDS_RUST,
  highlightCalls: true,
  highlightTypes: true,
  highlightMacros: true,
});

defineLanguage('python py', {
  lineComments: ['#'],
  quotes: '"\'',
  keywords: KEYWORDS_PYTHON,
  highlightCalls: true,
  highlightTypes: true,
  tripleQuotes: true,
});

defineLanguage('ruby rb', {
  lineComments: ['#'],
  quotes: '"\'',
  keywords: KEYWORDS_RUBY,
  highlightCalls: true,
  highlightTypes: true,
});

defineLanguage('php', {
  lineComments: ['//', '#'],
  blockComment: C_BLOCK_COMMENT,
  quotes: '"\'',
  keywords: KEYWORDS_PHP,
  highlightCalls: true,
  highlightTypes: true,
  highlightVariables: true,
});

defineLanguage('bash sh shell zsh console fish', {
  lineComments: ['#'],
  quotes: '"\'',
  keywords: KEYWORDS_SHELL,
  highlightVariables: true,
});

defineLanguage('powershell ps1', {
  lineComments: ['#'],
  quotes: '"\'',
  keywords: KEYWORDS_POWERSHELL,
  highlightVariables: true,
});

defineLanguage('sql', {
  lineComments: ['--'],
  blockComment: C_BLOCK_COMMENT,
  quotes: '"\'',
  keywords: KEYWORDS_SQL,
  caseInsensitive: true,
});

defineLanguage('yaml yml toml ini conf properties', {
  lineComments: ['#', ';'],
  quotes: '"\'',
  keywords: KEYWORDS_NONE,
  highlightKeys: true,
});

defineLanguage('json jsonc json5', {
  lineComments: SLASH_COMMENT,
  blockComment: C_BLOCK_COMMENT,
  quotes: '"',
  keywords: KEYWORDS_NONE,
  highlightKeys: true,
});

defineLanguage('css scss less', {
  lineComments: SLASH_COMMENT,
  blockComment: C_BLOCK_COMMENT,
  quotes: '"\'',
  keywords: wordSet('important'),
  isStylesheet: true,
});

defineLanguage('lua', {
  lineComments: ['--'],
  quotes: '"\'',
  keywords: KEYWORDS_LUA,
  highlightCalls: true,
});

const MARKUP_LANGUAGES = new Set(['html', 'xml', 'svg', 'vue']);
const DIFF_LANGUAGES = new Set(['diff', 'patch']);

// ---------- Tokenizer ----------

const COMPILED_PATTERNS = new WeakMap();

function commentPattern(config) {
  const alternatives = (config.lineComments || []).map(
    (marker) => `${escapeForPattern(marker)}[^\\n]*`,
  );

  if (config.blockComment) {
    const [open, close] = config.blockComment.map(escapeForPattern);
    alternatives.push(`${open}[\\s\\S]*?(?:${close}|$)`);
  }

  return alternatives.join('|') || '(?!)';
}

function stringPattern(config) {
  const alternatives = [];

  if (config.tripleQuotes) {
    alternatives.push(`"""[\\s\\S]*?(?:"""|$)`);
    alternatives.push(`'''[\\s\\S]*?(?:'''|$)`);
  }

  if (config.quotes.includes('"')) {
    alternatives.push('"(?:\\\\.|[^"\\\\\\n])*"?');
  }

  if (config.quotes.includes("'")) {
    alternatives.push("'(?:\\\\.|[^'\\\\\\n])*'?");
  }

  if (config.quotes.includes('`')) {
    alternatives.push('`(?:\\\\[\\s\\S]|[^`\\\\])*`?');
  }

  return alternatives.join('|');
}

const NUMBER_PATTERN = [
  '\\b0[xX][\\da-fA-F_]+\\b',
  '\\b\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?[a-zA-Z%]*',
].join('|');

const VARIABLE_PATTERN = '\\$\\{?[A-Za-z_]\\w*\\}?|\\$[0-9@#?*!$-]';

/**
 * Builds (and caches) the one regular expression that tokenises a language.
 * Each kind of token is a named group: comment, string, number, variable,
 * hash colour, at-rule and word.
 */
function tokenPattern(config) {
  const cached = COMPILED_PATTERNS.get(config);
  if (cached) {
    return cached;
  }

  const parts = [
    `(?<comment>${commentPattern(config)})`,
    `(?<string>${stringPattern(config)})`,
    `(?<number>${NUMBER_PATTERN})`,
  ];

  if (config.highlightVariables) {
    parts.push(`(?<variable>${VARIABLE_PATTERN})`);
  }

  if (config.isStylesheet) {
    parts.push('(?<colour>#[\\da-fA-F]{3,8}\\b)');
    parts.push('(?<atRule>@[\\w-]+)');
  }

  parts.push('(?<word>[A-Za-z_$][\\w$-]*)');

  const pattern = new RegExp(parts.join('|'), 'g');
  COMPILED_PATTERNS.set(config, pattern);

  return pattern;
}

/** Returns the CSS class for a bare word, or '' when it is not special. */
function classifyWord(word, textAfter, config) {
  const lookup = config.caseInsensitive ? word.toLowerCase() : word;
  const nextChar = textAfter[0];

  if (config.keywords.has(lookup)) {
    return 'tok-k';
  }

  if (LITERALS.has(word)) {
    return 'tok-n';
  }

  if (config.highlightKeys && /^[ \t]*[:=]/.test(textAfter)) {
    return 'tok-f';
  }

  if (config.isStylesheet && /^\s*:/.test(textAfter)) {
    return 'tok-f';
  }

  if (config.highlightMacros && nextChar === '!') {
    return 'tok-f';
  }

  if (config.highlightCalls && nextChar === '(') {
    return 'tok-f';
  }

  if (config.highlightTypes && /^[A-Z][A-Za-z0-9]*$/.test(word)) {
    return 'tok-t';
  }

  return '';
}

function classifyToken(match, code, config) {
  const { groups } = match;
  const text = match[0];
  const textAfter = code.slice(match.index + text.length);

  if (groups.comment) {
    return 'tok-c';
  }

  if (groups.string) {
    const isKey = config.highlightKeys && /^\s*:/.test(textAfter);
    return isKey ? 'tok-f' : 'tok-s';
  }

  if (groups.number || groups.colour) {
    return 'tok-n';
  }

  if (groups.variable) {
    return 'tok-v';
  }

  if (groups.atRule) {
    return 'tok-k';
  }

  return classifyWord(text, textAfter, config);
}

// ---------- Markup and diffs ----------

const MARKUP_PATTERN = new RegExp(
  [
    '(<!--[\\s\\S]*?(?:-->|$))',
    '|(</?)([A-Za-z][\\w:-]*)',
    '((?:\\s+[\\w:@.-]+(?:\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s>]+))?)*)',
    '\\s*(/?>)?',
  ].join(''),
  'g',
);

const ATTRIBUTE_PATTERN = /([\w:@.-]+)(\s*=\s*)?("[^"]*"|'[^']*'|[^\s>]+)?/g;

function highlightAttributes(attributes) {
  return escapeHTML(attributes).replace(
    ATTRIBUTE_PATTERN,
    (all, name, equals, value) => {
      const valueHTML = value ? wrapToken('tok-s', value) : '';
      return `${wrapToken('tok-f', name)}${equals || ''}${valueHTML}`;
    },
  );
}

function highlightMarkup(code) {
  const pattern = new RegExp(MARKUP_PATTERN);
  let output = '';
  let lastIndex = 0;
  let match = pattern.exec(code);

  while (match) {
    output += escapeHTML(code.slice(lastIndex, match.index));

    if (match[1]) {
      output += wrapToken('tok-c', match[1]);
    } else {
      output += wrapToken('tok-p', match[2]);
      output += wrapToken('tok-k', match[3]);
      output += highlightAttributes(match[4] || '');
      output += match[5] ? wrapToken('tok-p', match[5]) : '';
    }

    lastIndex = pattern.lastIndex;
    if (match[0] === '') {
      pattern.lastIndex++;
    }

    match = pattern.exec(code);
  }

  return output + escapeHTML(code.slice(lastIndex));
}

function diffLineClass(line) {
  if (line.startsWith('+') && !line.startsWith('+++')) {
    return 'tok-add';
  }

  if (line.startsWith('-') && !line.startsWith('---')) {
    return 'tok-del';
  }

  if (line.startsWith('@@')) {
    return 'tok-k';
  }

  if (/^(diff|index|\+\+\+|---)/.test(line)) {
    return 'tok-c';
  }

  return '';
}

function highlightDiff(code) {
  return code
    .split('\n')
    .map((line) => {
      const className = diffLineClass(line);
      return className ? wrapToken(className, line) : escapeHTML(line);
    })
    .join('\n');
}

// ---------- Public API ----------

/**
 * Highlights `code` written in `language`. Unknown languages are returned
 * escaped but otherwise unchanged.
 */
export function highlightCode(code, language) {
  const name = (language || '').toLowerCase().trim();

  if (MARKUP_LANGUAGES.has(name)) {
    return highlightMarkup(code);
  }

  if (DIFF_LANGUAGES.has(name)) {
    return highlightDiff(code);
  }

  const config = LANGUAGES.get(name);
  if (!config) {
    return escapeHTML(code);
  }

  const pattern = tokenPattern(config);
  pattern.lastIndex = 0;

  let output = '';
  let lastIndex = 0;
  let match = pattern.exec(code);

  while (match) {
    if (match[0] === '') {
      pattern.lastIndex++;
      match = pattern.exec(code);
      continue;
    }

    output += escapeHTML(code.slice(lastIndex, match.index));

    const className = classifyToken(match, code, config);
    output += className ? wrapToken(className, match[0]) : escapeHTML(match[0]);

    lastIndex = match.index + match[0].length;
    match = pattern.exec(code);
  }

  return output + escapeHTML(code.slice(lastIndex));
}

/** Reports whether `language` has syntax highlighting. */
export function isKnownLanguage(language) {
  const name = (language || '').toLowerCase();

  const isHighlighted =
    LANGUAGES.has(name) ||
    MARKUP_LANGUAGES.has(name) ||
    DIFF_LANGUAGES.has(name);

  return isHighlighted;
}
