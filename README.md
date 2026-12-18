# Sheaf

A simple, modern, thick-client, Markdown editor and viewer.

Sheaf is built from the ground up: the Markdown engine, the editor, the syntax
highlighter and the diff are all written in plain JavaScript with **no
third-party runtime dependencies**. The native shell is [Tauri 2](https://tauri.app)
(Rust + the system webview), used only for file access, dialogs and git.
There is no Electron and no bundled browser. The one third-party asset is the
British English spelling dictionary (see [ui/dict](ui/dict/README.md)).

> Status: early development (v0.1).

![Sheaf in the light theme, showing a document in split view](docs/screenshot.png)

![Sheaf in the dark theme, showing its welcome document](docs/screenshot-dark.png)

## Features

### Writing

- **Syntax highlighting** in the editor (Markdown, plus code inside fences)
- **Formatting toolbar**: bold, italic, strikethrough, code, headings, links,
  images, lists, task lists, quotes, code blocks, tables, rules
- **Editor niceties**: line numbers, configurable rulers, word wrap,
  current-line highlight, list and quote continuation, indent/outdent, and
  typing `*`, `` ` ``, `(` and similar over a selection wraps it
- **Status bar** with the line, column and character position
- **Spell check** in British English: misspelt words are underlined, and
  right-clicking one offers corrections, "Add to the dictionary" (kept for
  later sessions) and "Ignore". Code, links, front matter and the like are not
  checked. F7 and Shift+F7 jump between misspelt words
- **Undo and redo**, and **clipboard** support (native cut, copy and paste in
  the editor and the preview)

### Preview

- **Live preview** that updates as you type, with synchronised scrolling
- **Several Markdown flavours**, selectable per document:

  | Flavour | Adds |
  | --- | --- |
  | CommonMark | The core spec, nothing extra |
  | CommonMark + Tables | Pipe tables |
  | GitHub Flavored | Tables, strikethrough, task lists, autolinks, alerts, heading ids |
  | Extended | GFM plus footnotes, definition lists, sub/superscript, highlight, inserted text, abbreviations, emoji, front matter, `[TOC]` |

- **Task boxes** in the preview tick or untick the `[ ]` / `[x]` in the text
- **Links** open with Ctrl/Cmd+click (a link to another Markdown file opens it
  in a tab); relative images are shown
- **Images from the internet** are held back until you choose "Load images" in
  the banner above the preview, because loading one tells its server that the
  document was opened (the choice lasts until the tab is closed)

### Layout and navigation

- **Multiple document tabs**, with unsaved-change indicators. A single click
  on a file in the folder pane (or a search result) opens it in a temporary
  tab, shown in italics, which the next click replaces; double-click the file
  or the tab, or edit it, to keep it open
- **Three view modes**: side by side, editor only, preview only
- **Folder pane** (Open Folder, or give a folder on the command line): a file
  tree where files open with a click (see tabs above), and can be created, renamed, moved by
  dragging, deleted to the trash, and shown in the file manager. Open
  documents follow renames and moves.
- **Outline** of the document's headings, as a second view in the sidebar,
  following the caret
- **Command palette** (Ctrl/Cmd+Shift+P) listing every command, and **Go to
  line** (Ctrl/Cmd+G, or `:42` in the palette)

### Searching

- **Find and replace** with match case, whole word and regular expressions
  (including `$1` groups), plus **Find all** in a results panel
- **Find in files** searches the whole open folder

### Files

- **Open, Save, Save As, Reload**, with automatic **file change detection**
- **Line endings** (LF, CRLF or CR) are kept as the file had them. Click the
  line ending in the status bar to change it; a file that mixes styles is made
  uniform when it is saved, after asking which to use
- **Encodings**: UTF-8 (with or without a byte order mark), UTF-16, Windows-1252
  and ISO-8859-1. The encoding is detected when a file opens, shown in the
  status bar, and can be reopened or saved differently from there
- **Recent files** list (the last 10 opened or saved) in the menu
- **Crash recovery**: unsaved documents are copied to a recovery folder every
  couple of seconds and offered back if the program dies; a normal exit (after
  the usual save prompt) removes the copies
- **Version control margin** (git): added / modified / deleted lines against
  `HEAD`

### Export

- **Export to HTML**: a standalone page
- **Export to PDF** (Ctrl/Cmd+P): the rendered document on A4 pages, always in
  the light theme, through the system print dialog's "Save as PDF"

### Appearance

- **Light and dark themes** (or follow the system)
- **Text width** setting that keeps wide windows to about an A4 page

## Building

Prerequisites: [Rust](https://rustup.rs) 1.89 or newer, and the Tauri CLI.

```sh
cargo install tauri-cli --version "^2" --locked
```

Linux also needs the webview and GTK development packages. On Debian/Ubuntu:

```sh
sudo apt install build-essential pkg-config libwebkit2gtk-4.1-dev \
  libgtk-3-dev libssl-dev libxdo-dev librsvg2-dev
```

macOS needs the Xcode command line tools; Windows needs the WebView2 runtime
(already present on current Windows 10/11) and the MSVC build tools.

```sh
cargo tauri dev      # run in development
cargo tauri build    # produce an installable bundle
```

There is no frontend build step: the UI in `ui/` is plain HTML, CSS and ES
modules. To work on the UI alone you can serve the `ui` folder with any static
web server and open it in a browser; the app then uses an in-memory file system
instead of the real one.

## Tests

The Markdown engine, highlighter, formatter and diff are pure JavaScript and are
tested with Node's built-in runner (Node 20 or later). No `npm install` is needed.

```sh
npm test                                     # JavaScript, plus the style checks
cargo test --manifest-path src-tauri/Cargo.toml   # Rust file and git helpers
```

Code style is described in [CODE_CONVENTIONS.md](CODE_CONVENTIONS.md).

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl/Cmd+N, O, S | New, Open, Save |
| Ctrl/Cmd+Shift+N | New window (a separate copy of the app that starts empty) |
| Ctrl/Cmd+Shift+S | Save As |
| Ctrl/Cmd+R, F5 | Reload from disk |
| Ctrl/Cmd+W | Close tab |
| Ctrl+Tab, Ctrl+Shift+Tab | Next / previous tab |
| Ctrl/Cmd+1 to 9 | Go to tab |
| Ctrl/Cmd+P | Export to PDF (print dialog) |
| Ctrl/Cmd+Shift+P | Command palette |
| Ctrl/Cmd+G | Go to line |
| Ctrl/Cmd+Shift+L | Show the outline |
| F7, Shift+F7 | Next / previous misspelt word |
| Ctrl/Cmd+Q | Quit |
| Ctrl/Cmd+Shift+O | Open a folder |
| Ctrl/Cmd+Shift+E | Show or hide the folder pane |
| Ctrl/Cmd+Shift+H | Find in files |
| In the folder pane | Arrows move, Enter opens, F2 renames, Delete trashes |
| Ctrl/Cmd+F | Find (selected text becomes the query) |
| Ctrl/Cmd+H | Find and replace |
| Ctrl/Cmd+Shift+F | Find all, listed in a panel at the bottom |
| Enter, Shift+Enter, F3 | Next / previous match |
| Alt+C, Alt+W, Alt+R | In the find bar: match case, whole word, regex |
| Ctrl/Cmd+B, I, K | Bold, italic, link |
| Ctrl/Cmd+\\ | Cycle view mode |
| Ctrl/Cmd+= , - , 0 | Larger, smaller, reset text size |
| Tab, Shift+Tab | Indent / outdent (lists and selections) |
| Enter | Continue a list or quote; on an empty item, end it |
| Click a task box in the preview | Ticks or unticks `[ ]` / `[x]` in the text |

## How the editor works

The editor is a plain `<textarea>` laid over rows of highlighted text that use
exactly the same font, padding and wrapping. The textarea's text is transparent,
so you see the coloured rows while the browser supplies selection, clipboard,
undo and input methods. Line numbers, the git margin and rulers are drawn with
CSS on those rows. A test checks that highlighting never changes a line's text,
since that would misplace the caret.

## Known limitations

- PDF export uses the system print dialog. It is expected to work on Windows
  and Linux; on macOS the webview's print support is less certain.
- Several windows share one set of settings, and the last window to close
  decides which documents are restored next time.
- Only the encodings listed above are supported (not, for example, Shift-JIS
  or UTF-32). A file that is not valid UTF-8 and has no byte order mark is read
  as Windows-1252, and Sheaf says so. UTF-16 is always saved with a byte order
  mark, and a file that looks like binary data is not opened.
- Spell check covers British English only. The dictionary files are read in
  the common Hunspell format, but only its simpler features (single-letter
  flags, prefix and suffix rules) are understood. The underlines need a
  webview with the CSS Custom Highlight API (current versions of all three
  platforms have it); without it, spell check shows nothing.
- Characters that the chosen encoding cannot hold are never replaced: saving
  stops and offers UTF-8 instead.
- The git margin compares with `HEAD` and needs `git` on the `PATH`.
- On macOS, opening a file from Finder with "Open with" is not handled yet;
  files given on the command line are.
- Raw HTML in Markdown is sanitised (scripts, forms and event handlers are
  removed) before it is shown.

## Licence

Copyright (C) 2026 AVS Developments Ltd.

Sheaf is free software: you can redistribute it and/or modify it under the
terms of the GNU Lesser General Public License as published by the Free
Software Foundation, either version 3 of the License, or (at your option) any
later version (`LGPL-3.0-or-later`). It is distributed in the hope that it
will be useful, but without any warranty.

The licence texts are in [COPYING.LESSER](COPYING.LESSER) and
[COPYING](COPYING) (the GNU General Public License, which the LGPL
supplements).
