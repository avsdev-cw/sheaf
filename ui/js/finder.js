// finder.js: connects the find bar and the results panel to the editor of the
// tab that is being edited. Searches run on the editor's text; the matching
// logic itself is in find.js.

import { askQuestion, showToast } from './dialogs.js';
import {
  describeMatches,
  findAll,
  nextMatchIndex,
  replaceAll,
  replacementFor,
} from './find.js';
import { FindBar } from './findbar.js';
import { FindPanel } from './findpanel.js';

const REFRESH_DELAY_MS = 150;
const MAX_SEED_LENGTH = 200;

/**
 * Creates the find controller.
 *
 * `getEditor()` returns the active editor (or null), `showEditor()` makes sure
 * the editor is visible, and `getLabel()` names the active document.
 */
export function createFinder({ getEditor, showEditor, getLabel }) {
  let matches = [];
  let currentIndex = -1;
  let result = { error: '', isTruncated: false };
  let markedEditor = null;
  let refreshTimer = null;

  const bar = new FindBar({
    onQueryChange: () => seekFromSelection(),
    onStep: (direction) => step(direction),
    onReplace: () => replaceCurrent(),
    onReplaceAll: () => replaceEverything(),
    onFindAll: () => showPanel(),
    onClose: () => close(),
  });

  const panel = new FindPanel({
    onSelect: (index) => goTo(index, { shouldFocusEditor: true }),
    onClose: () => panel.hide(),
  });

  // ---------- Searching ----------

  /** Clears the highlights from the editor that has them. */
  function clearMarks() {
    if (markedEditor) {
      markedEditor.setFindMarks([], -1);
      markedEditor = null;
    }
  }

  function paint() {
    const editor = getEditor();

    if (markedEditor && markedEditor !== editor) {
      clearMarks();
    }

    if (editor) {
      editor.setFindMarks(matches, currentIndex);
      markedEditor = editor;
    }

    bar.setResult({ count: matches.length, currentIndex, ...result });
    updatePanel();
  }

  /** Runs the search again on the current text. */
  function search() {
    const editor = getEditor();

    if (!editor || !bar.isOpen) {
      return;
    }

    const found = findAll(editor.value, bar.query, bar.options);

    matches = found.matches;
    result = { error: found.error, isTruncated: found.isTruncated };

    // Keep the same match current if it is still there, else the next one.
    const { start } = editor.selection;
    const sameMatch = matches.findIndex((match) => match.start === start);

    currentIndex =
      sameMatch >= 0 ? sameMatch : nextMatchIndex(matches, start, 1);
  }

  /** After the query changes: search, and move to the first match ahead. */
  function seekFromSelection() {
    search();

    const editor = getEditor();
    if (editor && currentIndex >= 0) {
      const { start, end } = matches[currentIndex];

      editor.select(start, end);
    }

    paint();
  }

  /** Moves to a match: selects it in the editor and scrolls to show it. */
  function goTo(index, { shouldFocusEditor = false } = {}) {
    const editor = getEditor();

    if (!editor || !matches[index]) {
      return;
    }

    currentIndex = index;
    editor.select(matches[index].start, matches[index].end);
    paint();

    if (shouldFocusEditor) {
      editor.focus();
    }
  }

  function step(direction) {
    const editor = getEditor();

    if (!editor) {
      return;
    }

    search();

    const { start, end } = editor.selection;
    const from = direction > 0 ? end : start;
    const index = nextMatchIndex(matches, from, direction);

    if (index < 0) {
      paint();

      return;
    }

    goTo(index);
  }

  // ---------- Replacing ----------

  function isSelectedMatch(editor) {
    const { start, end } = editor.selection;

    return matches.find((match) => match.start === start && match.end === end);
  }

  function replaceCurrent() {
    const editor = getEditor();

    if (!editor) {
      return;
    }

    search();

    const selected = isSelectedMatch(editor);

    // The first press only selects a match; the next one replaces it.
    if (!selected) {
      step(1);

      return;
    }

    const text = replacementFor(
      editor.value,
      selected,
      bar.query,
      bar.options,
      bar.replacement,
    );

    editor.replaceText(selected.start, selected.end, text);
    search();

    // Continue after the replacement.
    const next = nextMatchIndex(matches, selected.start + text.length, 1);

    if (next >= 0) {
      goTo(next);
    } else {
      paint();
    }

    bar.focusReplace();
  }

  async function replaceEverything() {
    const editor = getEditor();

    if (!editor) {
      return;
    }

    const { text, count } = replaceAll(
      editor.value,
      bar.query,
      bar.options,
      bar.replacement,
    );

    if (count === 0) {
      showToast('Nothing to replace');

      return;
    }

    const noun = `${count} occurrence${count === 1 ? '' : 's'}`;
    const answer = await askQuestion({
      title: 'Replace all?',
      message: `Replace ${noun} in ${getLabel()}? You can undo this.`,
      buttons: [
        { label: 'Replace all', value: true, isPrimary: true },
        { label: 'Cancel', value: false },
      ],
      cancelValue: false,
    });

    if (!answer) {
      bar.focusReplace();

      return;
    }

    editor.replaceWholeText(text);
    search();
    paint();
    showToast(`Replaced ${noun}`);
    bar.focusReplace();
  }

  // ---------- Results panel ----------

  function updatePanel() {
    const editor = getEditor();

    if (!panel.isOpen || !editor) {
      return;
    }

    panel.show({
      items: describeMatches(editor.value, matches),
      heading: `“${bar.query}” in ${getLabel()}`,
      currentIndex,
      isTruncated: result.isTruncated,
    });
  }

  function showPanel() {
    if (bar.query === '') {
      bar.focusFind();

      return;
    }

    search();
    panel.show({
      items: describeMatches(getEditor().value, matches),
      heading: `“${bar.query}” in ${getLabel()}`,
      currentIndex,
      isTruncated: result.isTruncated,
    });
    paint();
  }

  // ---------- Opening and closing ----------

  /** A single short line of selected text makes a good starting query. */
  function seedQuery(editor) {
    const { start, end } = editor.selection;
    const selected = editor.value.slice(start, end);

    if (selected === '' || selected.includes('\n')) {
      return null;
    }

    return selected.length <= MAX_SEED_LENGTH ? selected : null;
  }

  function open({ showReplace = false, shouldShowPanel = false } = {}) {
    const editor = getEditor();

    if (!editor) {
      return;
    }

    showEditor();
    bar.open({ showReplace, query: seedQuery(editor) });
    seekFromSelection();

    if (shouldShowPanel) {
      showPanel();
    }
  }

  function close() {
    const wasOpen = bar.isOpen;

    bar.close();
    panel.hide();
    clearMarks();
    matches = [];
    currentIndex = -1;

    if (wasOpen && getEditor()) {
      getEditor().focus();
    }
  }

  /**
   * Call when the text or the active tab changes: the highlights are brought
   * up to date a moment later, so typing stays quick.
   */
  function refresh({ immediately = false } = {}) {
    if (!bar.isOpen) {
      return;
    }

    clearTimeout(refreshTimer);

    const run = () => {
      search();
      paint();
    };

    if (immediately) {
      run();
    } else {
      refreshTimer = setTimeout(run, REFRESH_DELAY_MS);
    }
  }

  return {
    open,
    close,
    refresh,
    step,
    elements: { bar: bar.element, panel: panel.element },
    get isOpen() {
      return bar.isOpen;
    },
  };
}
