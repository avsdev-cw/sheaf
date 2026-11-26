# Code conventions

These conventions cover the JavaScript, Rust and CSS in this repository. They
share one goal: readable, spaced-out code that a person can
maintain, expressed for this stack.

The aim throughout is that code reads top to bottom without effort. When a
rule and readability disagree, readability wins, and the exception is noted
in a comment.


## Tooling

```sh
npm test                        # unit tests, including the style check
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml
```

- Rust is formatted with `rustfmt` and must be clean under `clippy`.
- JavaScript and CSS have no formatter (Sheaf has no npm dependencies).
  `tests/style.test.js` enforces the hard line limit below; everything else
  is applied by hand and checked in review.


## Files

- File names are lowercase. Compound names run together (`mdhighlight.js`,
  `codehl.js`); there are no hyphens or underscores in JavaScript file names.
- One module has one job. If a file needs a table of contents to be read, it
  should be split.


## Naming

Variables, parameters and functions have descriptive, full-word names. Not
single letters, and not abbreviations.

| Use | Not |
|---|---|
| `match`, `listItem`, `marker`, `lineText` | `m`, `li`, `mk`, `s` |
| `event`, `button`, `element` | `e`, `btn`, `el` |
| `pattern`, `delimiter`, `closer`, `opener` | `re`, `d`, `cl`, `op` |
| `lines`, `lineNumbers`, `state` | `L`, `N`, `ctx` |

These short names are conventional enough to keep:

| Name | For |
|---|---|
| `i`, `idx` | a plain index loop |
| `err` | a caught error |
| `msg` | a message |

Further rules:

- Functions are verbs (`parseList`, `renderBlock`); booleans read as
  questions (`isBlank`, `hasTask`).
- Constants that are fixed data are `UPPER_SNAKE_CASE`; everything else is
  `camelCase`; classes are `PascalCase`.
- Initialisms and acronyms keep one case throughout a name: `URL`, `HTML`,
  `ID`, `JSON`. So `baseURL`, `parseJSON`, `escapeHTML`, `lineID`, not
  `baseUrl` or `escapeHtml`. At the start of a name that is otherwise
  lower-case the whole initialism is lower-case: `url`, `htmlBlock`.
- Names never shadow built-ins or globals (`name`, `event`, `status`, `top`,
  `length`, `parent`, `history`). Use `tabName`, `domEvent`, and so on.
- Private class members start with `#`.


## Language use

- `const` by default, `let` only when reassigned, never `var`.
- Strict equality (`===`, `!==`) only.
- ES modules with named exports. No default exports.
- Every `if`, `else`, `for` and `while` has braces, even for one statement.
- A string is tested for emptiness against `''`, not `.length`:
  `if (name === '')`.
- No `else` after a block that ends in `return`, `break`, `continue` or
  `throw`. The code that would be in the `else` follows the `if`,
  un-indented, so the usual path reads straight down the left edge:

  ```js
  if (isBlank(line)) {
    return null;
  }

  return parseParagraph(line);
  ```

  Where there are several outcomes and none is the usual path, prefer a
  `switch` (or `switch (true)`) over a chain of `else if`.
- `switch` cases are separated by a blank line, and each ends in `return`,
  `break` or `continue`. Falling through is never done silently.


## Layout

### Line length

Lines are at most **80 characters**. 100 is the absolute maximum and is
enforced by `tests/style.test.js`.

Go past 80 only when breaking the line makes it harder to read: a URL, a
regular expression, a message that should stay searchable, or a row of a
table-driven test. Mark a line that is knowingly over 100 with a trailing
`// long-line-ok` and a reason.

Long regular expressions are built from named pieces rather than written as
one unreadable literal:

```js
const ATTRIBUTE = String.raw`\s+[A-Za-z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"))?`;
const OPEN_TAG = new RegExp(`^<[A-Za-z][A-Za-z0-9-]*(?:${ATTRIBUTE})*\\s*/?>`);
```

### Indentation

Two spaces in JavaScript, CSS and HTML. Four in Rust (rustfmt's default).
No tabs.

### Wrapped calls and declarations

When a call or declaration does not fit on one line, break straight after
the opening bracket and put the closing bracket on its own line. If the
arguments all fit on one line between the brackets, they may stay together,
followed by a trailing comma:

```js
const editor = createEditor(
  host, { wrap: true, rulers: [80, 120] },
);
```

Otherwise each argument goes on its own line with a trailing comma. They are
either all on one line or one per line, never grouped two or three to a
line:

```js
const tab = createTab(
  path,
  text,
  flavor,
  modifiedTime,
);
```

### Object and array literals

An object literal with more than one property is written one property per
line. An empty or single-property literal may stay on one line.

```js
const options = {
  wrap: true,
  lineNumbers: true,
  rulers: [80, 120],
};
```

Short arrays of simple values may stay on one line. Lookup tables of small
rows (a table of names to values, or of tests) keep one row per line so the
table is easy to scan.

### Functions

A function (or arrow function) with a statement body is never written on one
line, however short:

```js
button.addEventListener('click', () => {
  closeTab(tab);
});
```

An arrow function whose body is a single expression may stay on one line
when it fits: `lines.map((line) => line.trim())`.

### Long conditions and chains

A condition that does not fit on one line breaks after `||` or `&&`, which
ends the line, and continues indented once. Each line is filled up to the
line length, keeping related comparisons together. A condition that runs to
more than about three lines is given a name instead, as a boolean variable
or a small function.

A chain of calls that fits stays on one line. One that does not breaks
before each `.`, one call per line, indented once:

```js
const heading = text
  .toLowerCase()
  .replace(/\s+/g, '-')
  .trim();
```

### Blank lines

A function body is split into steps with one blank line between them. A step
is a statement, or a few closely related statements together with the check
of their result. A function of only one or two steps needs no blank lines.

- A call and the check of its result are never separated by a blank line.
- A final `return` after several steps (three or more) is set off by a blank
  line.
- A blank line separates a `switch` case from the next.
- One blank line between functions; two before a section banner.

```js
const file = await readFile(path);
if (file === null) {
  return;
}

const tab = createTab(path, file.content);
tabs.push(tab);

activateTab(tab);
renderTabBar();
```


## Comments

### Doc comments

Every exported function, class and constant has a JSDoc comment that starts
with a summary sentence. Parameters and return values are documented when
they are not obvious from the names.

```js
/**
 * Renders Markdown to an HTML string. Raw HTML in the source passes through
 * and must be sanitised before it is placed in a page.
 */
export function render(source, flavor) {
```

Unexported helpers get a comment when their purpose is not clear from the
name. Comments explain **why**, not what the next line does.

### Section banners

A file is divided into sections with a banner, followed by a blank line:

```js
// ---------- Inline parser ----------

```

### Trailing comments

A trailing comment is for a short note, and only when the line still fits.
Otherwise the comment goes on its own line above the code.

### Spelling

Comments, documentation and user-facing text use British English
("normalise", "colour", "behaviour", "licence" as a noun). Identifiers and
anything that must match an external name (CSS `color`, `Authorization`)
keep their own spelling.


## Errors

- Error messages are lowercase and do not end with punctuation:
  `new Error('file is not valid UTF-8')`.
- An error from another call is wrapped with what was being done, so the
  chain reads as a sentence (`cannot read notes.md: file not found`).
- Errors shown to the user are written for the user and say what to do next.
- An error is never swallowed silently. A deliberately ignored error has a
  comment saying why:

  ```js
  } catch (err) {
    // best effort: the preview still works without a git margin
  }
  ```


## Rust

- `rustfmt` defaults, `clippy` clean.
- Doc comments (`///`) on every item that is `pub`, and on commands that the
  front end calls.
- No `unwrap()` or `expect()` outside tests, except where the value is
  provably present; say why in a comment.
- Commands exposed to the front end return `Result<T, String>` with a message
  fit to show to the user. Logic that does not need Tauri lives in its own
  module (`files.rs`) so it can be unit-tested with plain `cargo test`.
- Names: full words, `snake_case` for functions and variables.


## CSS

- One declaration per line, one blank line between rules that are
  unrelated, 2-space indent.
- Class names are lowercase and hyphenated (`tab-close`, `status-item`).
  State is a modifier class (`is-active`, `is-dirty`), not an inline style.
- Colours, sizes and fonts that appear more than once are custom properties
  declared in `:root` (light) and `[data-theme='dark']`.
- Files are divided into sections with `/* ---------- Name ---------- */`
  banners.


## Tests

- Tests use `node:test` and are table-driven where several cases share a
  check, with a name in each row so failures say which case broke.
- A test that fails must say what was expected in terms a person can read;
  prefer comparing whole strings to long chains of regular expressions.
- Pure logic (parsing, formatting, diffing, highlighting) has tests. UI code
  that needs a browser is kept thin so that the logic lives somewhere
  testable.
- Hostile input (very long, deeply nested, unterminated) is part of the test
  suite for every parser.
