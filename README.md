# Sheaf

A simple, modern, **thick-client** Markdown editor and viewer.

Sheaf is built from the ground up: the Markdown engine, the editor, the syntax
highlighter and the diff are all written in plain JavaScript with **no
third-party runtime dependencies**. The native shell is [Tauri 2](https://tauri.app)
(Rust + the system webview), used only for file access, dialogs and git.
There is no Electron and no bundled browser.

> Status: early development (v0.1).

## Features

- **Multiple document tabs**, with unsaved-change indicators
- **Three view modes**: side by side, editor only, preview only
- **Syntax highlighting** in the editor (Markdown, plus code inside fences)
- **Live preview** that updates as you type, with synchronised scrolling
- **Several Markdown flavours**, selectable per document:
  | Flavour | Adds |
  | --- | --- |
  | CommonMark | The core spec, nothing extra |
  | CommonMark + Tables | Pipe tables |
  | GitHub Flavored | Tables, strikethrough, task lists, autolinks, alerts, heading ids |
  | Extended | GFM plus footnotes, definition lists, sub/superscript, highlight, inserted text, abbreviations, emoji, front matter, `[TOC]` |
- **Clipboard**: native cut, copy and paste in the editor and the preview
- **Open, Save, Save As, Reload**, with automatic **file change detection**
- **Version control margin** (git): added / modified / deleted lines against `HEAD`
- **Editor niceties**: line numbers, configurable rulers, word wrap, current-line
  highlight, list continuation, indent/outdent, line, column and character
  position in the status bar
- **Formatting toolbar**: bold, italic, strikethrough, code, headings, links,
  images, lists, task lists, quotes, code blocks, tables, rules
- Light and dark themes (follows the system by default)

## Building

Prerequisites: [Rust](https://rustup.rs) (stable) and the Tauri CLI.

```sh
cargo install tauri-cli --version "^2" --locked
```

Linux also needs the webview and GTK development packages. On Debian/Ubuntu:

```sh
sudo apt install build-essential pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev \
  libssl-dev libxdo-dev librsvg2-dev
```

macOS needs the Xcode command line tools; Windows needs the WebView2 runtime
(already present on current Windows 10/11) and the MSVC build tools.

```sh
cargo tauri dev      # run in development
cargo tauri build    # produce an installable bundle
```

There is no frontend build step: the UI in `ui/` is plain HTML, CSS and ES modules.

## Tests

The Markdown engine, highlighter, formatter and diff are pure JavaScript and are
tested with Node's built-in runner (Node 20 or later). No `npm install` is needed.

```sh
npm test
```

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl/Cmd+N, O, S | New, Open, Save |
| Ctrl/Cmd+Shift+S | Save As |
| Ctrl/Cmd+R, F5 | Reload from disk |
| Ctrl/Cmd+W | Close tab |
| Ctrl+Tab, Ctrl+Shift+Tab | Next / previous tab |
| Ctrl/Cmd+B, I, K | Bold, italic, link |
| Ctrl/Cmd+\\ | Cycle view mode |
| Tab, Shift+Tab | Indent / outdent |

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
