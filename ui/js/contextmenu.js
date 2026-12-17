// contextmenu.js: the right-click menus.
//
// The webview's own menu is never shown: it offers things Sheaf cannot
// handle (such as inserting emoji) and, in development builds, "Inspect
// Element". Instead Sheaf shows its own menu where one is useful (the
// editor, text boxes and the preview) and nothing elsewhere. The folder
// pane has its own menu (see sidebar.js), which this one leaves alone.

import { openContextMenu } from './menus.js';

/** Reports whether a text box is one you can type into. */
function isTextField(element) {
  if (element instanceof HTMLTextAreaElement) {
    return true;
  }

  if (!(element instanceof HTMLInputElement)) {
    return false;
  }

  return ['text', 'search', 'url', 'email', 'tel', 'password', ''].includes(
    element.type,
  );
}

/** Menu items for an ordinary text box (the find bar, dialogs, ...). */
function fieldItems(field, onPasteDenied) {
  const hasSelection = field.selectionStart !== field.selectionEnd;
  const isEditable = !field.readOnly && !field.disabled;

  return [
    {
      label: 'Cut',
      isDisabled: !hasSelection || !isEditable,
      action: () => {
        field.focus();
        document.execCommand('cut');
      },
    },
    {
      label: 'Copy',
      isDisabled: !hasSelection,
      action: () => {
        field.focus();
        document.execCommand('copy');
      },
    },
    {
      label: 'Paste',
      isDisabled: !isEditable,
      action: async () => {
        try {
          const text = await navigator.clipboard.readText();

          field.focus();
          document.execCommand('insertText', false, text);
        } catch (err) {
          onPasteDenied();
        }
      },
    },
    { separator: true },
    {
      label: 'Select all',
      action: () => {
        field.focus();
        field.select();
      },
    },
  ];
}

/** Menu items for the editor. */
function editorItems(editor, onPasteDenied) {
  const { start, end } = editor.selection;
  const hasSelection = start !== end;

  return [
    { label: 'Undo', action: () => editor.undo() },
    { label: 'Redo', action: () => editor.redo() },
    { separator: true },
    { label: 'Cut', isDisabled: !hasSelection, action: () => editor.cut() },
    { label: 'Copy', isDisabled: !hasSelection, action: () => editor.copy() },
    {
      label: 'Paste',
      action: async () => {
        if (!(await editor.paste())) {
          onPasteDenied();
        }
      },
    },
    { separator: true },
    { label: 'Select all', action: () => editor.selectAll() },
  ];
}

/** Menu items for the rendered preview. */
function previewItems(previewElement) {
  const hasSelection = window.getSelection().toString() !== '';

  return [
    {
      label: 'Copy',
      isDisabled: !hasSelection,
      action: () => document.execCommand('copy'),
    },
    {
      label: 'Select all',
      action: () => {
        const body = previewElement.querySelector('.markdown-body');
        const range = document.createRange();

        range.selectNodeContents(body);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
      },
    },
  ];
}

/**
 * Takes over right-clicks for the whole window.
 *
 * - `getEditor()`: the active editor, or null.
 * - `previewElement`: the preview pane's element.
 * - `onPasteDenied()`: called if the webview refuses to read the clipboard.
 * - `getSpellItems(editor, offset)`: extra items for the editor's menu (the
 *   spelling suggestions for the word at `offset`), or an empty list.
 */
export function installContextMenus({
  getEditor,
  previewElement,
  onPasteDenied,
  getSpellItems = () => [],
}) {
  document.addEventListener('contextmenu', (event) => {
    // A part of the page that made its own menu (the folder pane).
    if (event.defaultPrevented) {
      return;
    }

    event.preventDefault();

    const target = event.target;
    const editor = getEditor();
    let items = null;

    if (target.closest?.('.editor-input') && editor) {
      const offset = editor.offsetAtPoint(event.clientX, event.clientY);
      const spelling = offset >= 0 ? getSpellItems(editor, offset) : [];

      items = [...spelling, ...editorItems(editor, onPasteDenied)];
    } else if (isTextField(target)) {
      items = fieldItems(target, onPasteDenied);
    } else if (previewElement.contains(target)) {
      items = previewItems(previewElement);
    }

    if (items) {
      openContextMenu(event.clientX, event.clientY, items);
    }
  });
}
