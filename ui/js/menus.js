// menus.js: small pop-up menus, with one level of sub-menus.

let openMenuElement = null;
let closeOpenMenu = null;

// The sub-menu that is showing, if any: `{ element, close }`.
let openSubmenu = null;

/** Closes the menu that is open, if any. */
export function closeMenus() {
  if (closeOpenMenu) {
    closeOpenMenu();
  }
}

function closeSubmenu() {
  cancelSubmenuClose();

  if (openSubmenu) {
    openSubmenu.close();
  }
}

// Moving from a sub-menu's item to the sub-menu crosses other items on the
// way, so a sub-menu closes a moment after the pointer leaves, not at once.
const SUBMENU_CLOSE_DELAY_MS = 300;
let submenuCloseTimer = null;

function cancelSubmenuClose() {
  clearTimeout(submenuCloseTimer);
  submenuCloseTimer = null;
}

function scheduleSubmenuClose() {
  cancelSubmenuClose();
  submenuCloseTimer = setTimeout(closeSubmenu, SUBMENU_CLOSE_DELAY_MS);
}

// ---------- Items ----------

function createSeparator() {
  const rule = document.createElement('div');
  rule.className = 'menu-separator';
  rule.setAttribute('role', 'separator');

  return rule;
}

/** The button every item is made of: a check mark, a label and a hint. */
function createButton(item, hint) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'menu-item';
  const role = item.isChecked === undefined ? 'menuitem' : 'menuitemcheckbox';

  button.setAttribute('role', role);
  button.disabled = Boolean(item.isDisabled);

  if (item.title) {
    button.title = item.title;
  }

  const check = document.createElement('span');
  check.className = 'menu-check';
  check.textContent = item.isChecked ? '✓' : '';

  const label = document.createElement('span');
  label.className = 'menu-label';
  label.textContent = item.label;

  const shortcut = document.createElement('span');
  shortcut.className = 'menu-shortcut';
  shortcut.textContent = hint;

  button.append(check, label, shortcut);

  return button;
}

/**
 * Makes one item. Items inside a sub-menu (`isInSubmenu`) must not close the
 * sub-menu they are in when the pointer reaches them.
 */
function createItem(item, close, isInSubmenu = false) {
  if (item.separator) {
    return createSeparator();
  }

  if (item.submenu) {
    return createSubmenuItem(item, close);
  }

  const button = createButton(item, item.shortcut || '');

  if (!isInSubmenu) {
    button.addEventListener('pointerenter', scheduleSubmenuClose);
  }

  button.addEventListener('click', () => {
    if (!item.keepOpen) {
      close();
    }

    item.action();
  });

  return button;
}

// ---------- Sub-menus ----------

/** Puts a sub-menu beside its item, or on the left if there is no room. */
function placeSubmenu(element, itemBox) {
  const width = element.getBoundingClientRect().width;
  const fitsRight = itemBox.right + width + 4 <= window.innerWidth;

  element.style.left = fitsRight
    ? `${itemBox.right + 2}px`
    : `${Math.max(itemBox.left - width - 2, 0)}px`;

  const height = element.getBoundingClientRect().height;
  const lowest = window.innerHeight - height - 4;

  element.style.top = `${Math.max(Math.min(itemBox.top - 5, lowest), 0)}px`;
}

function createSubmenuItem(item, close) {
  const button = createButton(item, '▸');
  button.classList.add('has-submenu');
  button.setAttribute('aria-haspopup', 'menu');

  const show = () => {
    cancelSubmenuClose();

    if (openSubmenu && openSubmenu.owner === button) {
      return;
    }

    closeSubmenu();

    const element = document.createElement('div');
    element.className = 'menu submenu';
    element.setAttribute('role', 'menu');

    for (const child of item.submenu) {
      element.append(createItem(child, close, true));
    }

    element.addEventListener('pointerenter', cancelSubmenuClose);

    document.body.append(element);
    placeSubmenu(element, button.getBoundingClientRect());
    button.setAttribute('aria-expanded', 'true');

    openSubmenu = {
      owner: button,
      element,
      close: () => {
        element.remove();
        button.setAttribute('aria-expanded', 'false');
        openSubmenu = null;
      },
    };
  };

  button.addEventListener('pointerenter', show);
  button.addEventListener('click', show);

  return button;
}

// ---------- Menus ----------

/**
 * Opens a menu under `anchor`. `items` is a list of
 * `{ label, shortcut, title, action, isChecked, isDisabled, keepOpen }`,
 * `{ label, submenu: [items] }` or `{ separator: true }`.
 * Call it again to rebuild an open menu. `placement` is 'below' the anchor,
 * or 'above' it for an anchor at the bottom of the window.
 */
export function openMenu(anchor, items, align = 'left', placement = 'below') {
  closeMenus();

  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');

  const close = () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    closeSubmenu();
    menu.remove();
    anchor.setAttribute('aria-expanded', 'false');
    openMenuElement = null;
    closeOpenMenu = null;
  };

  const onPointerDown = (event) => {
    const isInsideMenu = event.target.closest('.menu');

    if (!isInsideMenu && !anchor.contains(event.target)) {
      close();
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };

  for (const item of items) {
    menu.append(createItem(item, close));
  }

  document.body.append(menu);

  const box = anchor.getBoundingClientRect();

  if (placement === 'above') {
    menu.style.bottom = `${window.innerHeight - box.top + 4}px`;
  } else {
    menu.style.top = `${box.bottom + 4}px`;
  }

  if (align === 'right') {
    menu.style.right = `${window.innerWidth - box.right}px`;
  } else {
    menu.style.left = `${box.left}px`;
  }

  anchor.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown, true);

  openMenuElement = menu;
  closeOpenMenu = close;
}

// A hidden, zero-size element that a context menu is opened from.
let pointAnchor = null;

/**
 * Opens a menu at a point on the screen (for a right-click), kept inside the
 * window. `items` are as for `openMenu`.
 */
export function openContextMenu(x, y, items) {
  if (!pointAnchor) {
    pointAnchor = document.createElement('div');
    pointAnchor.style.cssText = 'position:fixed;width:0;height:0;';
    document.body.append(pointAnchor);
  }

  pointAnchor.style.left = `${x}px`;
  pointAnchor.style.top = `${y - 4}px`;
  openMenu(pointAnchor, items, 'left');

  const box = openMenuElement.getBoundingClientRect();
  const overflowRight = box.right - window.innerWidth + 8;
  const overflowBottom = box.bottom - window.innerHeight + 8;

  if (overflowRight > 0) {
    openMenuElement.style.left = `${Math.max(box.left - overflowRight, 0)}px`;
  }

  if (overflowBottom > 0) {
    openMenuElement.style.top = `${Math.max(box.top - overflowBottom, 0)}px`;
  }
}

/** Reports whether a menu is open. */
export function isMenuOpen() {
  return openMenuElement !== null;
}
