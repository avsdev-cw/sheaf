// welcome.js: the text of the document shown the first time Sheaf starts.

export const WELCOME_TEXT = `# Welcome to Sheaf

Sheaf is a simple Markdown editor and viewer. Everything you type appears in
the preview straight away.

## Try it

- **Tabs**: open several documents at once (Ctrl+N, Ctrl+O)
- **Views**: side by side, editor only or preview only (top right)
- **Formatting**: use the toolbar, or Ctrl+B, Ctrl+I and Ctrl+K
- **Flavours**: pick CommonMark, GitHub or Extended at the bottom right
- **Folders**: open a folder (Ctrl+Shift+O) to browse and search its files,
  and see the document's headings in the Outline tab
- **Everything else**: press Ctrl+Shift+P for the command palette, or Ctrl+G
  to go to a line
- [ ] Tick this task in the editor: change \`[ ]\` to \`[x]\`

## A table

| Feature | Where |
| --- | :---: |
| Line numbers and rulers | Settings |
| Git margin | Settings |
| Reload from disk | Ctrl+R |

## Some code

\`\`\`js
function greet(name) {
  return \`Hello, \${name}!\`;
}
\`\`\`

> [!TIP]
> Open a file from a git repository and edited lines get a coloured bar in
> the margin.
`;
