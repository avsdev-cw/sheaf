// menus.js: small pop-up menus.

let openMenuElement = null;
let closeOpenMenu = null;

/** Closes the menu that is open, if any. */
export function closeMenus() {
  if (closeOpenMenu) {
    closeOpenMenu();
  }
}

function createItem(item, close) {
  if (item.separator) {
    const rule = document.createElement('div');
    rule.className = 'menu-separator';
    rule.setAttribute('role', 'separator');

    return rule;
  }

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
  shortcut.textContent = item.shortcut || '';

  button.append(check, label, shortcut);

  button.addEventListener('click', () => {
    if (!item.keepOpen) {
      close();
    }

    item.action();
  });

  return button;
}

/**
 * Opens a menu under `anchor`. `items` is a list of
 * `{ label, shortcut, title, action, isChecked, isDisabled, keepOpen }` or
 * `{ separator: true }`. Call it again to rebuild an open menu.
 */
export function openMenu(anchor, items, align = 'left') {
  closeMenus();

  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');

  const close = () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    menu.remove();
    anchor.setAttribute('aria-expanded', 'false');
    openMenuElement = null;
    closeOpenMenu = null;
  };

  const onPointerDown = (event) => {
    if (!menu.contains(event.target) && !anchor.contains(event.target)) {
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
  menu.style.top = `${box.bottom + 4}px`;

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

/** Reports whether a menu is open. */
export function isMenuOpen() {
  return openMenuElement !== null;
}
