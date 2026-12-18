// app.js: the Sheaf application. Creates the window's pieces and connects them.

import { askQuestion, askText, showToast } from './dialogs.js';
import {
  LINE_ENDINGS,
  describeCounts,
  lineEndingFromName,
} from './lineending.js';
import {
  ENCODINGS,
  encodingLabel,
  toEncoding,
  unmappableCharacter,
} from './encodings.js';
import { closeMenus, openMenu } from './menus.js';
import { createSpellService } from './spellservice.js';
import {
  directoryName,
  fileName,
  gitHeadContent,
  isFolder,
  isNewWindow,
  onCloseRequested,
  onFilesDropped,
  openExternal,
  openNewWindow,
  pickOpenFiles,
  closeWindow,
  pickSaveFile,
  recoveryDiscard,
  recoveryEnd,
  recoveryOrphans,
  recoveryStart,
  readFile,
  readFileAs,
  setWindowTitle,
  startupFiles,
  statFile,
  writeFile,
} from './platform.js';
import {
  buildHtmlDocument,
  stripSourceMarks,
  usedVariables,
} from './htmlexport.js';
import { parse } from './markdown.js';
import { FLAVORS } from './mdflavors.js';
import { installContextMenus } from './contextmenu.js';
import { createAutosaver } from './autosave.js';
import { openPalette } from './palette.js';
import { parseSnapshot, planRecovery, recoveredLabel } from './recovery.js';
import { Preview } from './preview.js';
import { sanitizeHTML } from './sanitize.js';
import {
  FONT_SIZE_RANGE,
  PANE_WIDTHS,
  getSetting,
  onSettingChange,
  setSetting,
} from './settings.js';
import { StatusBar } from './statusbar.js';
import { Tab } from './tab.js';
import { setTaskState } from './format.js';
import { FORMAT_ACTIONS, MOD_LABEL, buildToolbar } from './toolbar.js';
import { createFinder } from './finder.js';
import { isAtOrInside, renamedPath } from './filetree.js';
import { addRecent, removeRecent } from './recent.js';
import { iconSVG } from './icons.js';
import { createWorkspace } from './workspace.js';
import { delayAfter } from './pacing.js';
import { WELCOME_TEXT } from './welcome.js';

// ---------- Constants ----------

const PREVIEW_DELAY_MS = 120;
const FILE_CHECK_INTERVAL_MS = 1500;
const PRINT_CLEANUP_DELAY_MS = 3000;
const VIEW_MODES = ['editor', 'split', 'preview'];
const THEMES = ['auto', 'light', 'dark'];
const SPLIT_LIMITS = { min: 0.15, max: 0.85 };

// ---------- State ----------

const tabs = [];
let activeTab = null;

const finder = createFinder({
  getEditor: () => (activeTab ? activeTab.editor : null),
  showEditor: () => {
    if (getSetting('viewMode') === 'preview') {
      setSetting('viewMode', 'split');
    }
  },
  getLabel: () => (activeTab ? activeTab.name : ''),
});
let scrollDriver = 'editor';
let previewTimer = null;
let lastPreviewCostMs = 0;
let isCheckingFiles = false;

// ---------- Elements ----------

const elements = {
  tabs: document.getElementById('tabs'),
  newTab: document.getElementById('new-tab'),
  viewSwitch: document.getElementById('view-switch'),
  menuButton: document.getElementById('menu-button'),
  editMenuButton: document.getElementById('edit-menu-button'),
  settingsButton: document.getElementById('settings-button'),
  sidebarButton: document.getElementById('sidebar-button'),
  themeButton: document.getElementById('theme-button'),
  toolbar: document.getElementById('toolbar'),
  banner: document.getElementById('banner'),
  workspace: document.getElementById('workspace'),
  editorPane: document.getElementById('editor-pane'),
  previewPane: document.getElementById('preview-pane'),
  splitter: document.getElementById('splitter'),
  statusbar: document.getElementById('statusbar'),
};

const preview = new Preview();
const autosaver = createAutosaver();
const spell = createSpellService();
const statusBar = new StatusBar(elements.statusbar, {
  onFlavorChange: (flavor) => {
    if (activeTab) {
      activeTab.flavor = flavor;
      renderPreview();
    }
  },
  onLineEndingClick: (button) => openLineEndingMenu(button),
  onEncodingClick: (button) => openEncodingMenu(button),
});

// ---------- Tab list ----------

function createTab({ path = '', text = '', modified = 0, encoding }) {
  const isNew = path === '';

  const tab = new Tab({
    path,
    text,
    modified,
    encoding: isNew ? toEncoding(getSetting('defaultEncoding')) : encoding,
    flavor: getSetting('flavor'),
    lineEnding: lineEndingFromName(getSetting('defaultLineEnding')),
  });
  const { editor } = tab;

  editor.setOption('wordWrap', getSetting('wordWrap'));
  editor.setOption('lineNumbers', getSetting('lineNumbers'));
  editor.setOption('gitMargin', getSetting('gitMargin'));
  editor.setOption('rulers', getSetting('rulers'));
  editor.setOption('fontSize', getSetting('fontSize'));

  editor.addEventListener('change', () => {
    if (tab === activeTab) {
      schedulePreview();
      finder.refresh();
      scheduleOutline();
      scheduleSpellCheck();
    }

    refreshDirtyIndicator(tab);
    autosaver.schedule(tab);
  });

  editor.addEventListener('cursor', () => {
    if (tab === activeTab) {
      updateStatus();
      scheduleOutline();
    }
  });

  editor.addEventListener('gitchange', () => {
    if (tab === activeTab) {
      updateStatus();
    }
  });

  editor.addEventListener('scroll', () => {
    if (tab === activeTab) {
      syncPreviewToEditor();
    }
  });

  editor.element.hidden = true;
  elements.editorPane.append(editor.element);
  tabs.push(tab);

  return tab;
}

function renderTabBar() {
  elements.tabs.replaceChildren();

  for (const tab of tabs) {
    // Changing a temporary tab's document makes it a normal tab.
    if (tab.isPreview && tab.isDirty) {
      tab.isPreview = false;
    }

    const item = document.createElement('div');
    item.className = 'tab';
    item.dataset.tabId = String(tab.id);
    item.setAttribute('role', 'tab');
    item.setAttribute('aria-selected', String(tab === activeTab));
    item.title = tab.path || tab.name;
    item.classList.toggle('is-active', tab === activeTab);
    item.classList.toggle('is-dirty', tab.isDirty);
    item.classList.toggle('is-preview', tab.isPreview);

    const label = document.createElement('span');
    label.className = 'tab-label';
    label.textContent = tab.name;

    const dirty = document.createElement('span');
    dirty.className = 'tab-dirty';
    dirty.setAttribute('aria-label', 'unsaved changes');

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tab-close';
    close.setAttribute('aria-label', `Close ${tab.name}`);
    close.innerHTML = iconSVG('close');

    item.append(dirty, label, close);

    item.addEventListener('click', () => {
      if (tab !== activeTab) {
        activateTab(tab);
      }
    });

    item.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        closeTab(tab);
      }
    });

    close.addEventListener('click', (event) => {
      event.stopPropagation();
      closeTab(tab);
    });

    elements.tabs.append(item);
  }

  const activeItem = elements.tabs.querySelector('.is-active');
  if (activeItem) {
    activeItem.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

/** Redraws the tab bar when a tab's unsaved-changes state flips. */
function refreshDirtyIndicator(tab) {
  const isDirty = tab.isDirty;

  if (isDirty !== tab.wasDirty) {
    tab.wasDirty = isDirty;
    renderTabBar();
    updateWindowTitle();
  }
}

function activateTab(tab, { shouldFocus = true } = {}) {
  if (activeTab) {
    // Underlines in a tab nobody can see only cost drawing time. They go
    // before the editor is hidden: removing them from hidden text is slow.
    activeTab.editor.setMisspellings([]);
    activeTab.editor.element.hidden = true;
  }

  activeTab = tab;
  tab.editor.element.hidden = false;

  renderTabBar();
  renderPreview();
  updateStatus();
  updateBanner();
  updateWindowTitle();
  saveSession();
  finder.refresh({ immediately: true });
  scheduleOutline(0);
  scheduleSpellCheck(0);
  workspace.setActivePath(tab.path);

  if (tab.path !== '') {
    workspace.reveal(tab.path);
  }

  if (shouldFocus && getSetting('viewMode') !== 'preview') {
    tab.editor.focus();
  }
}

function updateWindowTitle() {
  if (!activeTab) {
    return;
  }

  const marker = activeTab.isDirty ? '• ' : '';

  setWindowTitle(`${marker}${activeTab.name} – Sheaf`);
}

function saveSession() {
  // A temporary tab was only being looked at: it is not brought back.
  const kept = tabs.filter((tab) => tab.path !== '' && !tab.isPreview);
  const isActiveKept = activeTab && kept.includes(activeTab);

  setSetting('openFiles', kept.map((tab) => tab.path));
  setSetting('activeFile', isActiveKept ? activeTab.path : '');
}

// ---------- Preview and status ----------

function schedulePreview() {
  const delay = delayAfter(lastPreviewCostMs, { minimum: PREVIEW_DELAY_MS });

  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, delay);
}

function renderPreview() {
  clearTimeout(previewTimer);

  if (!activeTab || getSetting('viewMode') === 'editor') {
    return;
  }

  const directory = activeTab.path === '' ? '' : directoryName(activeTab.path);

  const started = performance.now();

  preview.render(
    activeTab.editor.value,
    activeTab.flavor,
    directory,
    activeTab.allowRemote,
  );
  syncPreviewToEditor();
  lastPreviewCostMs = performance.now() - started;
}

// ---------- Outline ----------

const OUTLINE_DELAY_MS = 200;
let outlineTimer = null;

/** Redraws the sidebar outline soon, if it is showing. */
function scheduleOutline(delay = OUTLINE_DELAY_MS) {
  clearTimeout(outlineTimer);
  outlineTimer = setTimeout(() => {
    const isShowing =
      getSetting('sidebarOpen') && getSetting('sidebarView') === 'outline';

    if (!isShowing) {
      return;
    }

    if (!activeTab) {
      workspace.updateOutline(null, 0);

      return;
    }

    const { editor } = activeTab;

    workspace.updateOutline(editor.value, editor.getStats().line);
  }, delay);
}

function updateStatus() {
  if (!activeTab) {
    return;
  }

  statusBar.update({
    stats: activeTab.editor.getStats(),
    gitSummary: activeTab.editor.getGitSummary(),
    lineEnding: activeTab.lineEnding,
    lineEndingInfo: {
      isMixed: activeTab.lineEndingMixed,
      counts: activeTab.lineEndingCounts,
    },
    encoding: activeTab.encoding,
    flavor: activeTab.flavor,
  });
}

// ---------- Spell check ----------

let spellTimer = 0;
let lastSpellCostMs = 0;
let hasWarnedAboutSpelling = false;

/** Checks the active document's spelling soon (after typing has paused). */
function scheduleSpellCheck(delay = null) {
  const wait = delay ?? delayAfter(lastSpellCostMs, { minimum: 300 });

  clearTimeout(spellTimer);
  spellTimer = setTimeout(runSpellCheck, wait);
}

async function runSpellCheck() {
  const tab = activeTab;

  if (!tab || !getSetting('spellCheck')) {
    return;
  }

  if (getSetting('viewMode') === 'preview') {
    // The editor is hidden: nothing to underline.
    tab.editor.setMisspellings([]);

    return;
  }

  if (!(await spell.ready())) {
    if (!hasWarnedAboutSpelling) {
      hasWarnedAboutSpelling = true;
      showToast('Spell check is unavailable: the dictionary did not load.');
    }

    return;
  }

  // The tab or the setting may have changed while the dictionary loaded.
  const isShowing = getSetting('viewMode') !== 'preview';

  if (tab === activeTab && getSetting('spellCheck') && isShowing) {
    const started = performance.now();

    tab.editor.setMisspellings(spell.check(tab.editor.value));
    lastSpellCostMs = performance.now() - started;
  }
}

/** The spelling entries for the editor's right-click menu at `offset`. */
function spellMenuItems(editor, offset) {
  const hit = getSetting('spellCheck') ? editor.misspellingAt(offset) : null;

  if (!hit) {
    return [];
  }

  const word = editor.value.slice(hit.start, hit.end);
  const suggestions = spell.suggest(word);

  const choices = suggestions.map((suggestion) => ({
    label: suggestion,
    action: () => {
      editor.replaceText(hit.start, hit.end, suggestion);
      editor.focus();
    },
  }));

  return [
    ...(choices.length > 0
      ? choices
      : [{ label: 'No suggestions', isDisabled: true, action: () => {} }]),
    { separator: true },
    {
      label: `Add "${word}" to the dictionary`,
      action: async () => {
        await spell.addWord(word);
        scheduleSpellCheck(0);
      },
    },
    {
      label: 'Ignore',
      title: 'Accept this word until Sheaf is closed',
      action: () => {
        spell.ignoreWord(word);
        scheduleSpellCheck(0);
      },
    },
    { separator: true },
  ];
}

/** Moves to the next or previous misspelt word (direction 1 or -1). */
function goToMisspelling(direction) {
  if (!activeTab) {
    return;
  }

  if (!getSetting('spellCheck')) {
    showToast('Spell check is off. Turn it on in the preferences menu.');

    return;
  }

  if (!activeTab.editor.goToMisspelling(direction)) {
    showToast('No misspelt words');
  }
}

// ---------- Line ending and encoding ----------

/** Updates everything that shows a document's line ending or encoding. */
function documentFormatChanged(tab) {
  refreshDirtyIndicator(tab);
  updateStatus();
  autosaver.schedule(tab);
}

function lineEndingMenuItems(tab) {
  return LINE_ENDINGS.map(({ value, label }) => ({
    label,
    isChecked: tab.lineEnding === value && !tab.lineEndingMixed,
    action: () => {
      tab.setLineEnding(value);
      documentFormatChanged(tab);
    },
  }));
}

function openLineEndingMenu(button) {
  if (activeTab) {
    openMenu(button, lineEndingMenuItems(activeTab), 'right', 'above');
  }
}

function encodingMenuItems(tab) {
  const reopen = ENCODINGS.map(({ id, label }) => ({
    label,
    isChecked: tab.encoding === id,
    action: () => reloadTab(tab, { encoding: id }),
  }));

  const saveWith = ENCODINGS.map(({ id, label }) => ({
    label,
    isChecked: tab.encoding === id,
    action: () => {
      tab.setEncoding(id);
      documentFormatChanged(tab);
    },
  }));

  return [
    {
      label: 'Reopen with encoding',
      title: 'Read the file from disk again, as a different encoding',
      isDisabled: tab.path === '',
      submenu: reopen,
    },
    {
      label: 'Save with encoding',
      title: 'Write the file in a different encoding the next time it is saved',
      submenu: saveWith,
    },
  ];
}

function openEncodingMenu(button) {
  if (activeTab) {
    openMenu(button, encodingMenuItems(activeTab), 'right', 'above');
  }
}

/**
 * A character cannot be written in the document's encoding. Offers UTF-8
 * instead, which can hold anything, and saves again if it is accepted.
 */
async function saveAfterUnmappable(tab, character, options) {
  const answer = await askQuestion({
    title: 'Cannot save in this encoding',
    message:
      `${tab.name} contains "${character}", which ` +
      `${encodingLabel(tab.encoding)} cannot hold. Nothing was written. ` +
      'Save it as UTF-8 instead?',
    buttons: [
      { label: 'Save as UTF-8', value: true, isPrimary: true },
      { label: 'Cancel', value: false },
    ],
    cancelValue: false,
  });

  if (!answer) {
    return false;
  }

  tab.setEncoding('utf-8');
  documentFormatChanged(tab);

  return saveTab(tab, options);
}

/**
 * A file that mixes line endings is made uniform when it is saved, so the
 * user chooses which one. Returns false if they cancel.
 */
async function chooseLineEndingForMixed(tab) {
  const choice = await askQuestion({
    title: 'Mixed line endings',
    message:
      `${tab.name} uses more than one kind of line ending ` +
      `(${describeCounts(tab.lineEndingCounts)}). ` +
      'Saving will make them all the same. Which should it use?',
    buttons: [
      ...LINE_ENDINGS.map(({ value, label }) => ({
        label,
        value,
        isPrimary: value === tab.lineEnding,
      })),
      { label: 'Cancel', value: null },
    ],
    cancelValue: null,
  });

  if (choice === null) {
    return false;
  }

  tab.setLineEnding(choice);

  return true;
}

// ---------- Scroll syncing ----------

function canSyncScroll() {
  return getSetting('syncScroll') && getSetting('viewMode') === 'split';
}

function syncPreviewToEditor() {
  if (canSyncScroll() && scrollDriver === 'editor' && activeTab) {
    const { editor } = activeTab;

    preview.setScrollLine(editor.getScrollLine(), editor.getScrollRatio());
  }
}

preview.addEventListener('scroll', () => {
  if (canSyncScroll() && scrollDriver === 'preview' && activeTab) {
    const line = preview.getScrollLine();

    activeTab.editor.setScrollLine(line, preview.getScrollRatio());
  }
});

// An image loading makes the preview taller: line the panes up again.
preview.addEventListener('layout', syncPreviewToEditor);

// Whichever pane the user is working in drives the other one.
for (const [pane, driver] of [
  [elements.editorPane, 'editor'],
  [elements.previewPane, 'preview'],
]) {
  for (const eventName of ['pointerenter', 'pointerdown', 'wheel', 'keydown']) {
    pane.addEventListener(eventName, () => {
      scrollDriver = driver;
    }, { passive: true });
  }
}

// ---------- Opening and creating documents ----------

function newDocument(text = '') {
  const tab = createTab({ text });

  activateTab(tab);

  return tab;
}

/** Notes a file as the most recently used. */
function rememberRecent(path) {
  setSetting('recentFiles', addRecent(getSetting('recentFiles'), path));
}

/** Drops a file that can no longer be opened from the recent list. */
function forgetRecent(path) {
  setSetting('recentFiles', removeRecent(getSetting('recentFiles'), path));
}

const openingPaths = new Map();

/**
 * Opens a file, or switches to its tab. With `isPreview` the file goes in the
 * temporary tab (replacing the last one); without it, the tab stays open.
 *
 * Opens of the same file run one after another: the two clicks of a double
 * click must find the tab the first one made, not make a second tab.
 */
async function openPath(path, options = {}) {
  const earlier = openingPaths.get(path);

  if (earlier) {
    await earlier;
  }

  const running = openPathNow(path, options);

  openingPaths.set(path, running);

  try {
    return await running;
  } finally {
    if (openingPaths.get(path) === running) {
      openingPaths.delete(path);
    }
  }
}

async function openPathNow(
  path,
  { shouldRecord = true, shouldFocus = true, isPreview = false },
) {
  const existing = tabs.find((tab) => tab.path === path);
  if (existing) {
    // Opening a temporary tab properly keeps it.
    if (!isPreview) {
      existing.isPreview = false;
    }

    activateTab(existing, { shouldFocus });

    if (shouldRecord) {
      rememberRecent(path);
    }

    return existing;
  }

  let file;
  try {
    file = await readFile(path);
  } catch (err) {
    showToast(`Could not open ${path}: ${err}`);
    forgetRecent(path);

    return null;
  }

  if (shouldRecord) {
    rememberRecent(path);
  }

  const tab = createTab({
    path,
    text: file.content,
    modified: file.modified,
    encoding: file.encoding,
  });

  if (file.guessed) {
    showToast(
      `${tab.name} was opened as ${encodingLabel(file.encoding)}, which is ` +
        'a guess. Click the encoding in the status bar to choose another.',
    );
  }

  removeUntouchedUntitled(tab);
  tab.isPreview = isPreview;
  activateTab(tab, { shouldFocus });
  refreshGitBase(tab);

  if (isPreview) {
    replacePreviewTab(tab);
  }

  return tab;
}

/**
 * Closes the earlier temporary tab, if there is one, and puts `tab` in its
 * place. A temporary tab that has been edited is a normal tab by then.
 */
function replacePreviewTab(tab) {
  const previous = tabs.find((other) => other.isPreview && other !== tab);

  if (!previous) {
    return;
  }

  if (previous.isDirty) {
    previous.isPreview = false;
    renderTabBar();

    return;
  }

  const index = tabs.indexOf(previous);

  autosaver.forget(previous);
  previous.editor.element.remove();
  tabs.splice(index, 1);

  tabs.splice(tabs.indexOf(tab), 1);
  tabs.splice(index, 0, tab);

  renderTabBar();
  saveSession();
}

/** Opening a file in a window with only an empty new document replaces it. */
function removeUntouchedUntitled(keep) {
  const [first] = tabs;
  const isUntouched =
    first !== keep &&
    first.path === '' &&
    !first.isDirty &&
    first.editor.value === '';

  if (tabs.length === 2 && isUntouched) {
    first.editor.element.remove();
    tabs.splice(0, 1);
  }
}

async function openDialog() {
  const paths = await pickOpenFiles();

  for (const path of paths) {
    await openPath(path);
  }
}

// ---------- Saving and reloading ----------

async function refreshGitBase(tab) {
  if (tab.path === '') {
    tab.editor.setGitBase(null);

    return;
  }

  const base = await gitHeadContent(tab.path);

  tab.editor.setGitBase(base === null ? null : base.replace(/\r\n?/g, '\n'));
}

/** Warns before overwriting a file changed on disk. Returns true to go on. */
async function confirmOverwrite(tab) {
  const status = await statFile(tab.path);
  const hasChanged = status !== null && status.modified !== tab.modified;

  if (!hasChanged) {
    return true;
  }

  const answer = await askQuestion({
    title: 'File changed on disk',
    message:
      `${tab.name} was changed by another program since you opened it. ` +
      'Saving will overwrite those changes.',
    buttons: [
      { label: 'Overwrite', value: true, isDanger: true },
      { label: 'Cancel', value: false, isPrimary: true },
    ],
    cancelValue: false,
  });

  return answer;
}

/** Saves a tab. Returns true if the document was saved. */
async function saveTab(tab, { forceDialog = false } = {}) {
  let path = tab.path;

  if (path === '' || forceDialog) {
    path = await pickSaveFile(tab.path === '' ? 'untitled.md' : tab.name);
    if (!path) {
      return false;
    }
  } else if (!(await confirmOverwrite(tab))) {
    return false;
  }

  if (tab.lineEndingMixed && !(await chooseLineEndingForMixed(tab))) {
    return false;
  }

  try {
    const modified = await writeFile(path, tab.textForDisk(), tab.encoding);

    tab.markSaved(path, modified);
    autosaver.flushNow(tab);
    rememberRecent(path);
  } catch (err) {
    const character = unmappableCharacter(err);

    if (character !== null) {
      return saveAfterUnmappable(tab, character, { forceDialog });
    }

    showToast(`Could not save ${tab.name}: ${err}`);

    return false;
  }

  tab.wasDirty = false;
  renderTabBar();
  updateBanner();
  updateWindowTitle();
  saveSession();
  refreshGitBase(tab);
  showToast(`Saved ${tab.name}`);

  return true;
}

async function reloadTab(tab, { force = false, encoding = '' } = {}) {
  if (tab.path === '') {
    return;
  }

  if (tab.isDirty && !force) {
    const answer = await askQuestion({
      title: 'Reload from disk?',
      message:
        `${tab.name} has unsaved changes. Reloading will replace them with ` +
        'the file on disk (you can undo this).',
      buttons: [
        { label: 'Reload', value: true, isDanger: true },
        { label: 'Cancel', value: false, isPrimary: true },
      ],
      cancelValue: false,
    });

    if (!answer) {
      return;
    }
  }

  try {
    const file = encoding
      ? await readFileAs(tab.path, encoding)
      : await readFile(tab.path);

    tab.loadFromDisk(file.content, file.modified, file.encoding);
    autosaver.flushNow(tab);
  } catch (err) {
    showToast(`Could not reload ${tab.name}: ${err}`);

    return;
  }

  tab.wasDirty = tab.isDirty;
  renderTabBar();
  updateBanner();
  updateWindowTitle();

  if (tab === activeTab) {
    renderPreview();
    updateStatus();
  }

  refreshGitBase(tab);
}

// ---------- Closing ----------

/**
 * Asks what to do with unsaved changes. Returns true if it is fine to go on
 * (saved or discarded), false if the user cancelled.
 */
async function resolveUnsaved(tab) {
  if (!tab.isDirty) {
    return true;
  }

  const answer = await askQuestion({
    title: 'Save changes?',
    message: `${tab.name} has unsaved changes.`,
    buttons: [
      { label: 'Save', value: 'save', isPrimary: true },
      { label: "Don't save", value: 'discard', isDanger: true },
      { label: 'Cancel', value: 'cancel' },
    ],
    cancelValue: 'cancel',
  });

  if (answer === 'save') {
    return saveTab(tab);
  }

  return answer === 'discard';
}

async function closeTab(tab) {
  if (!(await resolveUnsaved(tab))) {
    return;
  }

  const index = tabs.indexOf(tab);

  autosaver.forget(tab);
  tab.editor.setMisspellings([]);
  tab.editor.element.remove();
  tabs.splice(index, 1);

  if (tabs.length === 0) {
    activeTab = null;
    newDocument();

    return;
  }

  if (tab === activeTab) {
    activeTab = null;
    activateTab(tabs[Math.min(index, tabs.length - 1)]);
  } else {
    renderTabBar();
    saveSession();
  }
}

/**
 * Called when the window is closed. If it may close, its recovery copies are
 * not needed any more, so they are removed: only a crash leaves them behind.
 */
async function canCloseWindow() {
  if (!(await resolveUnsavedForClose())) {
    return false;
  }

  try {
    await recoveryEnd();
  } catch (err) {
    console.warn('Could not end the recovery session:', err);
  }

  return true;
}

/** Handles every unsaved document. True if the window may close. */
async function resolveUnsavedForClose() {
  const dirty = tabs.filter((tab) => tab.isDirty);

  if (dirty.length === 0) {
    return true;
  }

  const names = dirty.map((tab) => tab.name).join(', ');
  const answer = await askQuestion({
    title: 'Save changes?',
    message: `These documents have unsaved changes: ${names}.`,
    buttons: [
      { label: 'Save all', value: 'save', isPrimary: true },
      { label: "Don't save", value: 'discard', isDanger: true },
      { label: 'Cancel', value: 'cancel' },
    ],
    cancelValue: 'cancel',
  });

  if (answer === 'discard') {
    return true;
  }

  if (answer === 'cancel') {
    return false;
  }

  for (const tab of dirty) {
    if (!(await saveTab(tab))) {
      return false;
    }
  }

  return true;
}

// ---------- Detecting changes on disk ----------

function updateBanner() {
  const tab = activeTab;
  const banner = elements.banner;

  if (!tab || tab.externalState === '') {
    banner.hidden = true;
    banner.replaceChildren();

    return;
  }

  const isDeleted = tab.externalState === 'deleted';
  const message = document.createElement('span');
  message.className = 'banner-message';
  message.textContent = isDeleted
    ? `${tab.name} was deleted or moved on disk.`
    : `${tab.name} was changed on disk.`;

  const actions = document.createElement('span');
  actions.className = 'banner-actions';

  const addAction = (label, action) => {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = 'button';
    button.textContent = label;
    button.addEventListener('click', action);
    actions.append(button);
  };

  if (isDeleted) {
    addAction('Save again', () => {
      saveTab(tab);
    });
    addAction('Dismiss', () => {
      tab.externalState = '';
      updateBanner();
    });
  } else {
    addAction('Reload', () => {
      reloadTab(tab, { force: true });
    });
    addAction('Keep my version', () => {
      // Take the disk's state as the new baseline, so it is not flagged again.
      tab.modified = tab.diskModified;
      tab.externalState = '';
      updateBanner();
    });
  }

  banner.replaceChildren(message, actions);
  banner.hidden = false;
}

async function checkTabOnDisk(tab) {
  if (tab.path === '') {
    return;
  }

  const status = await statFile(tab.path);

  if (status === null) {
    if (tab.externalState !== 'deleted') {
      tab.externalState = 'deleted';
      if (tab === activeTab) {
        updateBanner();
      }
    }

    return;
  }

  const isNew =
    status.modified !== tab.modified && status.modified !== tab.diskModified;
  if (tab.externalState === 'deleted' && status.modified === tab.modified) {
    tab.externalState = '';
  }

  if (!isNew) {
    return;
  }

  if (!tab.isDirty) {
    await reloadTab(tab, { force: true });
    showToast(`${tab.name} changed on disk and was reloaded`);

    return;
  }

  tab.diskModified = status.modified;
  tab.externalState = 'changed';
  if (tab === activeTab) {
    updateBanner();
  }
}

async function checkFiles() {
  if (isCheckingFiles) {
    return;
  }

  isCheckingFiles = true;

  try {
    for (const tab of [...tabs]) {
      await checkTabOnDisk(tab);
    }
  } finally {
    isCheckingFiles = false;
  }
}

setInterval(checkFiles, FILE_CHECK_INTERVAL_MS);

window.addEventListener('focus', () => {
  checkFiles();

  if (activeTab) {
    refreshGitBase(activeTab);
  }
});

// ---------- View mode, theme and layout ----------

function applyViewMode() {
  const mode = getSetting('viewMode');

  elements.workspace.dataset.mode = mode;
  elements.toolbar.classList.toggle('is-disabled', mode === 'preview');

  for (const button of elements.viewSwitch.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }

  if (mode !== 'editor') {
    renderPreview();
  }

  scheduleSpellCheck(0);
}

function cycleViewMode() {
  const index = VIEW_MODES.indexOf(getSetting('viewMode'));

  setSetting('viewMode', VIEW_MODES[(index + 1) % VIEW_MODES.length]);
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme() {
  const theme = getSetting('theme');
  const isDark = theme === 'dark' || (theme === 'auto' && darkQuery.matches);

  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
}

darkQuery.addEventListener('change', applyTheme);

const THEME_BUTTONS = {
  auto: { icon: 'autoTheme', title: 'Theme: follow the system' },
  light: { icon: 'sun', title: 'Theme: light' },
  dark: { icon: 'moon', title: 'Theme: dark' },
};

/** Shows the current theme on the title bar button. */
function updateThemeButton() {
  const { icon, title } = THEME_BUTTONS[getSetting('theme')];

  elements.themeButton.innerHTML = iconSVG(icon);
  elements.themeButton.title = `${title} (click to change)`;
}

function cycleTheme() {
  const index = THEMES.indexOf(getSetting('theme'));

  setSetting('theme', THEMES[(index + 1) % THEMES.length]);
}

function applyPaneWidth() {
  const { width } = PANE_WIDTHS[getSetting('paneWidth')] || PANE_WIDTHS.a4;
  const root = document.documentElement.style;

  if (width === null) {
    root.removeProperty('--pane-max-width');
  } else {
    root.setProperty('--pane-max-width', `${width}px`);
  }
}

function applySplitRatio() {
  const ratio = getSetting('splitRatio');

  elements.workspace.style.setProperty('--split', String(ratio));
}

function changeFontSize(change) {
  const size = getSetting('fontSize') + change;
  const { min, max } = FONT_SIZE_RANGE;

  setSetting('fontSize', Math.min(Math.max(size, min), max));
}

/** Pushes a changed setting to the things that display it. */
function onSetting(name, value) {
  switch (name) {
    case 'viewMode':
      applyViewMode();
      break;

    case 'theme':
      applyTheme();
      updateThemeButton();
      break;

    case 'paneWidth':
      applyPaneWidth();
      break;

    case 'spellCheck':
      if (!value) {
        for (const tab of tabs) {
          tab.editor.setMisspellings([]);
        }
      }

      scheduleSpellCheck(0);
      break;

    case 'splitRatio':
      applySplitRatio();
      break;

    case 'wordWrap':
    case 'lineNumbers':
    case 'gitMargin':
    case 'rulers':
    case 'fontSize':
      for (const tab of tabs) {
        tab.editor.setOption(name, value);
      }
      updateStatus();
      break;

    default:
      break;
  }
}

onSettingChange(onSetting);

// ---------- Splitter ----------

elements.splitter.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  elements.splitter.setPointerCapture(event.pointerId);
  elements.splitter.classList.add('is-dragging');
});

elements.splitter.addEventListener('pointermove', (event) => {
  if (!elements.splitter.hasPointerCapture(event.pointerId)) {
    return;
  }

  const box = elements.workspace.getBoundingClientRect();
  const ratio = (event.clientX - box.left) / box.width;
  const { min, max } = SPLIT_LIMITS;

  const clamped = Math.min(Math.max(ratio, min), max);

  elements.workspace.style.setProperty('--split', String(clamped));
});

elements.splitter.addEventListener('pointerup', (event) => {
  elements.splitter.releasePointerCapture(event.pointerId);
  elements.splitter.classList.remove('is-dragging');

  const ratio = Number(elements.workspace.style.getPropertyValue('--split'));

  setSetting('splitRatio', ratio || 0.5);
});

elements.splitter.addEventListener('dblclick', () => {
  setSetting('splitRatio', 0.5);
});

elements.splitter.addEventListener('keydown', (event) => {
  const steps = { ArrowLeft: -0.02, ArrowRight: 0.02 };
  const step = steps[event.key] || 0;
  if (step === 0) {
    return;
  }

  event.preventDefault();
  const { min, max } = SPLIT_LIMITS;

  const ratio = getSetting('splitRatio') + step;

  setSetting('splitRatio', Math.min(Math.max(ratio, min), max));
});

// ---------- Commands and menus ----------

function runFormat(command) {
  if (!activeTab || getSetting('viewMode') === 'preview') {
    return;
  }

  // Undo and redo are on the toolbar too, but are not formatting commands.
  if (command === 'undo') {
    activeTab.editor.undo();
  } else if (command === 'redo') {
    activeTab.editor.redo();
  } else {
    activeTab.editor.format(command);
  }
}

/**
 * Exports the document as a PDF through the system print dialog, whose
 * "Save as PDF" printer produces the file. The document is drawn into a
 * hidden copy so that it prints the same in every view mode, without the
 * application around it. The stylesheet makes print always light, so the
 * screen's theme is never touched.
 */
function exportPdf() {
  if (!activeTab) {
    return;
  }

  const directory = activeTab.path === '' ? '' : directoryName(activeTab.path);
  const printer = new Preview();
  const root = document.getElementById('print-root');
  const originalTitle = document.title;

  printer.render(
    activeTab.editor.value,
    activeTab.flavor,
    directory,
    activeTab.allowRemote,
  );
  root.replaceChildren(printer.element.querySelector('.markdown-body'));

  // The page title becomes the suggested file name.
  document.title = activeTab.name.replace(/\.[^.]+$/, '');

  // `afterprint` may not fire if the dialog is cancelled, so the window
  // regaining focus tidies up too (a moment later, so as not to cut short a
  // print that is still being drawn).
  const finish = () => {
    window.removeEventListener('afterprint', finish);
    window.removeEventListener('focus', finishSoon);
    root.replaceChildren();
    document.title = originalTitle;
  };
  const finishSoon = () => setTimeout(finish, PRINT_CLEANUP_DELAY_MS);

  window.addEventListener('afterprint', finish);
  window.addEventListener('focus', finishSoon);

  // Printing stops the page from redrawing, so wait until the menu that was
  // used to start it has been drawn away.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => window.print());
  });
}

/** Reads the colours the preview stylesheet uses, in the light theme. */
function lightThemeVariables(names) {
  const root = document.documentElement;
  const originalTheme = root.dataset.theme;
  const variables = {};

  root.dataset.theme = 'light';

  const style = getComputedStyle(root);

  for (const name of names) {
    variables[name] = style.getPropertyValue(name).trim();
  }

  root.dataset.theme = originalTheme;

  return variables;
}

/** Saves the rendered document as a standalone HTML page. */
async function exportHtml() {
  if (!activeTab) {
    return;
  }

  try {
    const suggested = activeTab.name.replace(/\.[^.]+$/, '') + '.html';
    const path = await pickSaveFile(suggested);

    if (!path) {
      return;
    }

    const css = await (await fetch('css/preview.css')).text();
    const { html } = parse(activeTab.editor.value, activeTab.flavor);
    const variables = lightThemeVariables(usedVariables(css));
    const page = buildHtmlDocument({
      title: activeTab.name.replace(/\.[^.]+$/, ''),
      body: stripSourceMarks(sanitizeHTML(html)),
      css,
      variables,
    });

    await writeFile(path, page);
    showToast(`Exported ${fileName(path)}`);
  } catch (err) {
    showToast(`Could not export: ${err.message ?? err}`);
  }
}

async function copyRenderedHTML() {
  const html = stripSourceMarks(preview.html);

  try {
    const item = new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([html], { type: 'text/plain' }),
    });

    await navigator.clipboard.write([item]);
    showToast('Copied the rendered HTML');
  } catch (err) {
    showToast('Could not copy: the clipboard is not available');
  }
}

async function pasteIntoEditor() {
  const worked = await activeTab.editor.paste();

  if (!worked) {
    showToast(`Pasting from the menu is not allowed here: press ${MOD_LABEL}V`);
  }
}

/** A menu item whose shortcut label is shown with the platform's modifier. */
function menuItem(label, keys, action, extra = {}) {
  const shortcut = keys ? `${MOD_LABEL}${keys}` : '';

  return { label, shortcut, action, ...extra };
}

/** The "Recent folders" item with its sub-menu (disabled when empty). */
function recentFoldersMenuItem() {
  const folders = getSetting('recentFolders').map((path) => ({
    label: fileName(path),
    shortcut: shortDirectory(path),
    title: path,
    action: () => workspace.openFolder(path),
  }));

  return {
    label: 'Recent folders',
    isDisabled: folders.length === 0,
    submenu: [
      ...folders,
      { separator: true },
      {
        label: 'Clear recent folders',
        action: () => setSetting('recentFolders', []),
      },
    ],
  };
}

/** Searches the open folder, starting with the selected text if any. */
function findInFiles() {
  const editor = activeTab ? activeTab.editor : null;
  const { start, end } = editor ? editor.selection : { start: 0, end: 0 };
  const selected = editor ? editor.value.slice(start, end) : '';
  const query = selected.includes('\n') ? '' : selected;

  workspace.findInFolder('', query);
}

/** The "Recent files" item with its sub-menu (disabled when empty). */
function recentMenuItem() {
  const recent = getSetting('recentFiles');
  const files = recent.map((path) => ({
    label: fileName(path),
    shortcut: shortDirectory(path),
    title: path,
    action: () => openPath(path),
  }));

  if (files.length === 0) {
    return { label: 'Recent files', isDisabled: true, submenu: [] };
  }

  const clear = {
    label: 'Clear recent files',
    action: () => setSetting('recentFiles', []),
  };

  return {
    label: 'Recent files',
    submenu: [...files, { separator: true }, clear],
  };
}

/** The folder of a file, shortened to its last two parts for display. */
function shortDirectory(path) {
  const parts = directoryName(path).split(/[\\/]/).filter(Boolean);
  const shown = parts.slice(-2).join('/');

  return parts.length > 2 ? `…/${shown}` : shown;
}

/** The menu for files, folders, panes and export. */
function fileMenuItems() {
  return [
    menuItem('New', 'N', () => newDocument()),
    menuItem('New window', 'Shift+N', startNewWindow),
    menuItem('Open…', 'O', openDialog),
    recentMenuItem(),
    menuItem('Open folder…', 'Shift+O', () => workspace.chooseFolder()),
    recentFoldersMenuItem(),
    { separator: true },
    menuItem('Save', 'S', () => saveTab(activeTab)),
    menuItem('Save as…', 'Shift+S', () => {
      saveTab(activeTab, { forceDialog: true });
    }),
    menuItem('Reload from disk', 'R', () => reloadTab(activeTab), {
      isDisabled: activeTab.path === '',
    }),
    menuItem('Close tab', 'W', () => closeTab(activeTab)),
    { separator: true },
    menuItem('Show or hide folder pane', 'Shift+E', () => workspace.toggle()),
    menuItem('Show outline', 'Shift+L', () => workspace.showView('outline')),
    menuItem('Show files', '', () => workspace.showView('files')),
    menuItem('Close folder', '', () => workspace.closeFolder(), {
      isDisabled: !workspace.hasFolder,
    }),
    { separator: true },
    menuItem('Copy rendered HTML', '', copyRenderedHTML),
    menuItem('Export to HTML…', '', exportHtml),
    menuItem('Export to PDF…', 'P', exportPdf),
    { separator: true },
    menuItem('Quit', 'Q', closeWindow),
  ];
}

/** The menu for editing the text, and finding things in it. */
function editMenuItems() {
  const editor = activeTab.editor;

  return [
    menuItem('Undo', 'Z', () => editor.undo()),
    menuItem('Redo', 'Shift+Z', () => editor.redo()),
    menuItem('Cut', 'X', () => editor.cut()),
    menuItem('Copy', 'C', () => editor.copy()),
    menuItem('Paste', 'V', pasteIntoEditor),
    menuItem('Select all', 'A', () => editor.selectAll()),
    { separator: true },
    menuItem('Find…', 'F', () => openFind()),
    menuItem('Replace…', 'H', () => openFind({ showReplace: true })),
    menuItem('Find all', 'Shift+F', () => openFind({ shouldShowPanel: true })),
    menuItem('Find in files…', 'Shift+H', findInFiles, {
      isDisabled: !workspace.hasFolder,
    }),
  ];
}

// ---------- Command palette ----------

/** Turns a menu item into a palette command, or null. */
function paletteEntry(item) {
  if (item.separator || item.submenu || item.isDisabled || !item.action) {
    return null;
  }

  return { label: item.label, shortcut: item.shortcut, action: item.action };
}

/** Every command the palette offers, built from the menus and toolbar. */
function paletteCommands() {
  const fromMenu = [...fileMenuItems(), ...editMenuItems()]
    .map(paletteEntry)
    .filter(Boolean);

  const formatting = FORMAT_ACTIONS.map((action) => ({
    label: `Format: ${action.title}`,
    shortcut: action.shortcut ? `${MOD_LABEL}${action.shortcut}` : '',
    action: () => runFormat(action.command),
  }));

  const views = [
    ['editor', 'Editor only'],
    ['split', 'Side by side'],
    ['preview', 'Preview only'],
  ].map(([mode, label]) => ({
    label: `View: ${label}`,
    shortcut: '',
    action: () => setSetting('viewMode', mode),
  }));

  const flavours = Object.entries(FLAVORS).map(([id, flavour]) => ({
    label: `Markdown flavour: ${flavour.label}`,
    shortcut: '',
    action: () => {
      activeTab.flavor = id;
      updateStatus();
      renderPreview();
    },
  }));

  const toggles = [
    ['Word wrap', 'wordWrap'],
    ['Line numbers', 'lineNumbers'],
    ['Version control margin', 'gitMargin'],
    ['Synchronised scrolling', 'syncScroll'],
    ['Spell check', 'spellCheck'],
  ].map(([label, name]) => ({
    label: `Toggle: ${label}`,
    shortcut: '',
    action: () => setSetting(name, !getSetting(name)),
  }));

  const settings = [
    { label: 'Switch theme', shortcut: '', action: cycleTheme },
    { label: 'Go to line…', shortcut: `${MOD_LABEL}G`, action: goToLinePrompt },
    { label: 'Rulers…', shortcut: '', action: editRulers },
    ...Object.entries(PANE_WIDTHS).map(([id, { label }]) => ({
      label: `Text width: ${label}`,
      shortcut: '',
      action: () => setSetting('paneWidth', id),
    })),
    {
      label: 'Next misspelt word',
      shortcut: 'F7',
      action: () => goToMisspelling(1),
    },
    {
      label: 'Previous misspelt word',
      shortcut: 'Shift+F7',
      action: () => goToMisspelling(-1),
    },
    ...ENCODINGS.map(({ id, label }) => ({
      label: `Save with encoding: ${label}`,
      shortcut: '',
      action: () => {
        if (activeTab) {
          activeTab.setEncoding(id);
          documentFormatChanged(activeTab);
        }
      },
    })),
    ...ENCODINGS.map(({ id, label }) => ({
      label: `Reopen with encoding: ${label}`,
      shortcut: '',
      action: () => {
        if (activeTab && activeTab.path !== '') {
          reloadTab(activeTab, { encoding: id });
        }
      },
    })),
    ...LINE_ENDINGS.map(({ value, label }) => ({
      label: `Line ending: ${label}`,
      shortcut: '',
      action: () => {
        if (activeTab) {
          activeTab.setLineEnding(value);
          documentFormatChanged(activeTab);
        }
      },
    })),
  ];

  return [
    ...fromMenu,
    ...formatting,
    ...views,
    ...flavours,
    ...toggles,
    ...settings,
  ];
}

function showPalette(initial = '') {
  if (!activeTab) {
    return;
  }

  openPalette({
    commands: paletteCommands(),
    initial,
    onGoToLine: (line) => activeTab.editor.goToLine(line),
  });
}

function goToLinePrompt() {
  showPalette(':');
}

async function editRulers() {
  const answer = await askText({
    title: 'Rulers',
    message:
      'Columns for the vertical rulers, separated by commas. ' +
      'Leave empty for none.',
    value: getSetting('rulers').join(', '),
    confirmLabel: 'Set rulers',
  });

  if (answer === null) {
    return;
  }

  const columns = answer
    .split(/[\s,]+/)
    .map(Number)
    .filter((column) => Number.isInteger(column) && column > 0)
    .filter((column) => column < 1000);

  setSetting('rulers', columns);
}

function settingsMenuItems() {
  const theme = getSetting('theme');
  const rulers = getSetting('rulers').join(', ') || 'none';

  return [
    {
      label: `Theme: ${theme[0].toUpperCase()}${theme.slice(1)}`,
      keepOpen: true,
      action: () => {
        cycleTheme();
        openMenu(elements.settingsButton, settingsMenuItems(), 'right');
      },
    },
    { separator: true },
    ...Object.entries(PANE_WIDTHS).map(([id, { label }]) => ({
      label: `Text width: ${label}`,
      isChecked: getSetting('paneWidth') === id,
      keepOpen: true,
      action: () => {
        setSetting('paneWidth', id);
        openMenu(elements.settingsButton, settingsMenuItems(), 'right');
      },
    })),
    { separator: true },
    {
      label: 'Line ending for new documents',
      submenu: LINE_ENDINGS.map(({ label }) => ({
        label,
        isChecked: getSetting('defaultLineEnding') === label.toLowerCase(),
        keepOpen: true,
        action: () => {
          setSetting('defaultLineEnding', label.toLowerCase());
          openMenu(elements.settingsButton, settingsMenuItems(), 'right');
        },
      })),
    },
    {
      label: 'Encoding for new documents',
      submenu: ENCODINGS.map(({ id, label }) => ({
        label,
        isChecked: getSetting('defaultEncoding') === id,
        keepOpen: true,
        action: () => {
          setSetting('defaultEncoding', id);
          openMenu(elements.settingsButton, settingsMenuItems(), 'right');
        },
      })),
    },
    { separator: true },
    ...[
      ['Word wrap', 'wordWrap'],
      ['Line numbers', 'lineNumbers'],
      ['Version control margin', 'gitMargin'],
      ['Synchronised scrolling', 'syncScroll'],
      ['Spell check', 'spellCheck'],
    ].map(([label, name]) => ({
      label,
      isChecked: getSetting(name),
      keepOpen: true,
      action: () => {
        setSetting(name, !getSetting(name));
        openMenu(elements.settingsButton, settingsMenuItems(), 'right');
      },
    })),
    { separator: true },
    menuItem(`Rulers: ${rulers}…`, '', editRulers),
    menuItem('Larger text', '+', () => changeFontSize(1)),
    menuItem('Smaller text', '-', () => changeFontSize(-1)),
    menuItem('Reset text size', '0', () => setSetting('fontSize', 14)),
  ];
}

// ---------- Keyboard shortcuts ----------

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

const workspace = createWorkspace({
  openPath: (path, options) => openPath(path, options),
  openPathAt: (target) => openPathAt(target),
  goToLine: (line) => activeTab?.editor.goToLine(line),
  refreshOutline: () => scheduleOutline(0),
  relocateTabs: (from, to) => relocateTabs(from, to),
  getOpenText: (path) => {
    const tab = tabs.find((candidate) => candidate.path === path);

    return tab ? tab.editor.value : null;
  },
  unsavedUnder: (path) => {
    return tabs
      .filter((tab) => tab.isDirty && tab.path !== '')
      .filter((tab) => isAtOrInside(tab.path, path))
      .map((tab) => tab.name);
  },
  getActivePath: () => (activeTab ? activeTab.path : ''),
});

/**
 * Opens a file and selects a range of its text (a Find in files result).
 */
async function openPathAt({ path, start, end }) {
  const tab = await openPath(path, { isPreview: true });

  if (!tab) {
    return;
  }

  if (getSetting('viewMode') === 'preview') {
    setSetting('viewMode', 'split');
  }

  tab.editor.select(start, end);
  tab.editor.focus();
}

/** A file or folder was renamed or moved: open documents follow it. */
function relocateTabs(from, to) {
  for (const tab of tabs) {
    if (tab.path !== '' && isAtOrInside(tab.path, from)) {
      tab.path = renamedPath(tab.path, from, to);
      tab.externalState = '';
      refreshGitBase(tab);
      autosaver.schedule(tab);
    }
  }

  const recent = getSetting('recentFiles').map((path) => {
    return renamedPath(path, from, to);
  });

  setSetting('recentFiles', [...new Set(recent)]);
  renderTabBar();
  renderPreview();
  updateBanner();
  updateWindowTitle();
  saveSession();

  if (activeTab) {
    workspace.setActivePath(activeTab.path);
  }
}

/** Opens the find bar, switching away from preview-only mode first. */
function openFind(options) {
  finder.open(options);
}

/** A task box was clicked in the preview: change the text to match. */
function toggleTask({ line, isChecked }) {
  if (!activeTab) {
    return;
  }

  const editor = activeTab.editor;
  const edit = setTaskState(editor.value, line, isChecked);

  if (!edit) {
    showToast('That task has changed: the preview has been refreshed');
    renderPreview();

    return;
  }

  // Only a focused, visible editor records the edit in its undo history.
  if (getSetting('viewMode') !== 'preview') {
    editor.focus();
  }

  editor.replaceText(edit.from, edit.to, edit.insert);
}

/** Starts another, independent copy of the application. */
async function startNewWindow() {
  try {
    await openNewWindow();
  } catch (err) {
    showToast(`Could not open a new window: ${err}`);
  }
}

const SHORTCUTS = [
  { key: 'q', run: closeWindow },
  { key: 'p', shift: true, run: () => showPalette() },
  { key: 'g', run: goToLinePrompt },
  { key: 'l', shift: true, run: () => workspace.showView('outline') },
  { key: 'e', shift: true, run: () => workspace.toggle() },
  { key: 'o', shift: true, run: () => workspace.chooseFolder() },
  { key: 'h', shift: true, run: findInFiles },
  { key: 'n', shift: true, run: startNewWindow },
  { key: 'p', run: exportPdf },
  { key: 'f', run: () => openFind() },
  { key: 'h', run: () => openFind({ showReplace: true }) },
  { key: 'f', shift: true, run: () => openFind({ shouldShowPanel: true }) },
  { key: 'n', run: () => newDocument() },
  { key: 'o', run: openDialog },
  { key: 's', run: () => saveTab(activeTab) },
  {
    key: 's',
    shift: true,
    run: () => saveTab(activeTab, { forceDialog: true }),
  },
  { key: 'r', run: () => reloadTab(activeTab) },
  { key: 'w', run: () => closeTab(activeTab) },
  { key: 'b', run: () => runFormat('bold') },
  { key: 'i', run: () => runFormat('italic') },
  { key: 'k', run: () => runFormat('link') },
  { key: '\\', run: cycleViewMode },
  { key: '=', run: () => changeFontSize(1) },
  { key: '+', run: () => changeFontSize(1) },
  { key: '-', run: () => changeFontSize(-1) },
  { key: '0', run: () => setSetting('fontSize', 14) },
];

function activateRelativeTab(offset) {
  const index = tabs.indexOf(activeTab);

  activateTab(tabs[(index + offset + tabs.length) % tabs.length]);
}

/**
 * Undo and redo from the keyboard, while typing in the editor. Some web views
 * (WebKitGTK, and macOS without an Edit menu) do not bind these keys in a
 * text box, so they are handled here. Other text boxes keep their own.
 * Returns true if the key was used.
 */
function handleUndoShortcut(event) {
  const isEditor = event.target.classList?.contains('editor-input');
  const key = event.key.toLowerCase();
  const isRedo = (key === 'z' && event.shiftKey) || (key === 'y' && !IS_MAC);
  const isUndo = key === 'z' && !event.shiftKey;

  if (!isEditor || !activeTab || (!isUndo && !isRedo)) {
    return false;
  }

  event.preventDefault();

  if (isRedo) {
    activeTab.editor.redo();
  } else {
    activeTab.editor.undo();
  }

  return true;
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'F7') {
    event.preventDefault();
    goToMisspelling(event.shiftKey ? -1 : 1);

    return;
  }

  if (event.key === 'F5') {
    event.preventDefault();
    reloadTab(activeTab);

    return;
  }

  if (event.key === 'F3') {
    event.preventDefault();
    finder.step(event.shiftKey ? -1 : 1);

    return;
  }

  // Ctrl+Tab and Ctrl+PageUp/PageDown move between tabs on every platform.
  if (event.ctrlKey && event.key === 'Tab') {
    event.preventDefault();
    activateRelativeTab(event.shiftKey ? -1 : 1);

    return;
  }

  if (event.ctrlKey && (event.key === 'PageDown' || event.key === 'PageUp')) {
    event.preventDefault();
    activateRelativeTab(event.key === 'PageDown' ? 1 : -1);

    return;
  }

  const hasModifier = IS_MAC ? event.metaKey : event.ctrlKey;
  if (!hasModifier || event.altKey) {
    return;
  }

  if (handleUndoShortcut(event)) {
    return;
  }

  if (/^[1-9]$/.test(event.key)) {
    const tab = tabs[Number(event.key) - 1];

    if (tab) {
      event.preventDefault();
      activateTab(tab);
    }

    return;
  }

  const key = event.key.toLowerCase();
  const shortcut = SHORTCUTS.find((candidate) => {
    return candidate.key === key && Boolean(candidate.shift) === event.shiftKey;
  });

  if (shortcut) {
    event.preventDefault();
    closeMenus();
    shortcut.run();
  }
});

// ---------- Start-up ----------

function buildChrome() {
  buildToolbar(elements.toolbar, runFormat);

  elements.newTab.innerHTML = iconSVG('plus');
  elements.newTab.addEventListener('click', () => newDocument());

  // Double-clicking a temporary tab keeps it.
  elements.tabs.addEventListener('dblclick', (event) => {
    const item = event.target.closest('.tab');
    const tab = tabs.find((other) => String(other.id) === item?.dataset.tabId);

    if (tab?.isPreview) {
      tab.isPreview = false;
      renderTabBar();
      saveSession();
    }
  });

  const modes = [
    ['editor', 'editor', 'Editor only'],
    ['split', 'split', 'Side by side'],
    ['preview', 'preview', 'Preview only'],
  ];

  for (const [mode, icon, title] of modes) {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = 'icon-button';
    button.dataset.mode = mode;
    button.title = `${title} (${MOD_LABEL}\\)`;
    button.setAttribute('aria-label', title);
    button.innerHTML = iconSVG(icon);
    button.addEventListener('click', () => {
      setSetting('viewMode', mode);
    });
    elements.viewSwitch.append(button);
  }

  elements.menuButton.innerHTML = iconSVG('menu');
  elements.menuButton.addEventListener('click', () => {
    openMenu(elements.menuButton, fileMenuItems(), 'left');
  });

  elements.editMenuButton.innerHTML = iconSVG('edit');
  elements.editMenuButton.addEventListener('click', () => {
    openMenu(elements.editMenuButton, editMenuItems(), 'left');
  });

  elements.themeButton.addEventListener('click', cycleTheme);

  elements.sidebarButton.innerHTML = iconSVG('sidebar');
  elements.sidebarButton.addEventListener('click', () => workspace.toggle());
  document.getElementById('sidebar-slot').append(
    workspace.elements.sidebar,
    workspace.elements.splitter,
  );
  document.getElementById('find-panel-slot').append(workspace.elements.search);

  elements.editorPane.append(finder.elements.bar);
  document.getElementById('find-panel-slot').append(finder.elements.panel);

  elements.settingsButton.innerHTML = iconSVG('settings');
  elements.settingsButton.addEventListener('click', () => {
    openMenu(elements.settingsButton, settingsMenuItems(), 'right');
  });

  elements.previewPane.append(preview.element);
}

async function restoreSession() {
  // Opening files changes the saved session, so read it first. A window made
  // with "New window" starts empty (apart from files named when it started),
  // because the first window still has the saved session open.
  const isFresh = await isNewWindow();
  const activeFile = isFresh ? '' : getSetting('activeFile');
  const saved = isFresh ? [] : getSetting('openFiles');

  // A folder named on the command line becomes the workspace.
  const startup = await startupFiles();
  const startupFolders = [];
  const startupFilePaths = [];

  for (const path of startup) {
    (await isFolder(path) ? startupFolders : startupFilePaths).push(path);
  }

  const paths = [...saved, ...startupFilePaths];

  for (const path of new Set(paths)) {
    if (await statFile(path)) {
      await openPath(path, { shouldRecord: false });
    }
  }

  const active = tabs.find((tab) => tab.path === activeFile);
  if (active) {
    activateTab(active);
  }

  if (tabs.length === 0) {
    newDocument(WELCOME_TEXT);
  }

  return startupFolders[0] || '';
}

// ---------- Crash recovery ----------

/** Puts one recovered document back. Returns its tab, or null. */
async function recoverOne(snapshot) {
  const disk = snapshot.path === '' ? null : await statFile(snapshot.path);
  const plan = planRecovery(snapshot, disk);

  if (plan === 'restore') {
    const tab = await openPath(snapshot.path, {
      shouldRecord: false,
      shouldFocus: false,
    });

    tab?.editor.replaceAllUndoable(snapshot.text);
    tab?.setLineEnding(snapshot.lineEnding);
    tab?.setEncoding(snapshot.encoding);

    return tab;
  }

  // The rest are kept apart from any file, as unsaved documents.
  const tab = createTab({});

  tab.editor.setText(snapshot.text);
  tab.setLineEnding(snapshot.lineEnding);
  tab.setEncoding(snapshot.encoding);
  tab.flavor = snapshot.flavor || tab.flavor;

  if (plan !== 'untitled') {
    tab.label = recoveredLabel(snapshot);
  }

  tab.wasDirty = tab.isDirty;

  return tab;
}

/** Offers back the unsaved documents of a window that crashed. */
async function recoverDocuments() {
  let orphans;

  try {
    orphans = await recoveryOrphans();
  } catch (err) {
    console.warn('Could not look for recovery copies:', err);

    return;
  }

  let count = 0;
  let wasKept = true;
  let lastTab = null;

  for (const orphan of orphans) {
    for (const json of orphan.entries) {
      const snapshot = parseSnapshot(json);
      const tab = snapshot ? await recoverOne(snapshot) : null;

      if (tab) {
        count++;
        lastTab = tab;
        wasKept = (await autosaver.flushNow(tab)) && wasKept;
      }
    }
  }

  if (count === 0) {
    return;
  }

  // Only delete the old copies once the new ones are safely written.
  if (wasKept) {
    await Promise.all(orphans.map((orphan) => recoveryDiscard(orphan.name)));
  }

  dropPristineTabs();
  activateTab(lastTab);
  showToast(
    count === 1
      ? 'Recovered 1 unsaved document from the last session'
      : `Recovered ${count} unsaved documents from the last session`,
  );
}

/** Closes untouched new documents (such as the welcome page). */
function dropPristineTabs() {
  const pristine = tabs.filter(
    (tab) => tab.path === '' && !tab.isDirty && tab.label === '',
  );

  for (const tab of pristine) {
    if (tabs.length > 1) {
      tab.editor.element.remove();
      tabs.splice(tabs.indexOf(tab), 1);
    }
  }
}

/** Files or folders dropped on the window: open them. */
async function openDropped(paths) {
  for (const path of paths) {
    if (await isFolder(path)) {
      await workspace.openFolder(path);
    } else {
      await openPath(path);
    }
  }
}

async function start() {
  buildChrome();
  applyTheme();
  updateThemeButton();
  applyPaneWidth();
  applySplitRatio();
  applyViewMode();

  preview.addEventListener('openurl', (event) => {
    openExternal(event.detail);
  });

  preview.addEventListener('allowremote', () => {
    if (activeTab) {
      activeTab.allowRemote = true;
      renderPreview();
    }
  });

  preview.addEventListener('toggletask', (event) => {
    toggleTask(event.detail);
  });

  preview.addEventListener('openfile', (event) => {
    openPath(event.detail);
  });

  installContextMenus({
    getEditor: () => (activeTab ? activeTab.editor : null),
    previewElement: preview.element,
    onPasteDenied: () => {
      showToast(`Pasting from the menu is not allowed here: press ${MOD_LABEL}V`);
    },
    getSpellItems: spellMenuItems,
  });

  await onCloseRequested(canCloseWindow);
  await onFilesDropped(openDropped, (isOver) => {
    document.body.classList.toggle('is-dropping', isOver);
  });

  try {
    await recoveryStart();
  } catch (err) {
    console.warn('Crash recovery is not available:', err);
  }

  const startupFolder = await restoreSession();

  await recoverDocuments();

  await workspace.restore({ isFresh: await isNewWindow() });

  if (startupFolder !== '') {
    await workspace.openFolder(startupFolder);
  }
}

start();
