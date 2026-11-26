// dialogs.js: modal questions and brief notifications.
//
// The webview's built-in alert() and confirm() are not reliable across
// platforms, so Sheaf draws its own.

// ---------- Modal ----------

/**
 * Asks a question with several answer buttons. Resolves to the `value` of the
 * button that was chosen, or to `cancelValue` for Escape.
 *
 * `buttons` is a list of `{ label, value, isPrimary, isDanger }`.
 */
export function askQuestion({ title, message, buttons, cancelValue = null }) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';

    const dialog = document.createElement('div');
    dialog.className = 'modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');

    const heading = document.createElement('h2');
    heading.textContent = title;

    const body = document.createElement('p');
    body.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    const finish = (value) => {
      document.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      resolve(value);
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(cancelValue);
      }
    };

    for (const button of buttons) {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = button.label;
      element.className = 'button';

      if (button.isPrimary) {
        element.classList.add('is-primary');
      }

      if (button.isDanger) {
        element.classList.add('is-danger');
      }

      element.addEventListener('click', () => {
        finish(button.value);
      });
      actions.append(element);
    }

    dialog.append(heading, body, actions);
    backdrop.append(dialog);
    document.body.append(backdrop);
    document.addEventListener('keydown', onKeyDown, true);

    const primary = actions.querySelector('.is-primary') || actions.firstChild;
    primary.focus();
  });
}

/**
 * Asks for a line of text. Resolves to the text, or to null if cancelled.
 */
export function askText({ title, message, value = '', confirmLabel = 'OK' }) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';

    const dialog = document.createElement('form');
    dialog.className = 'modal';

    const heading = document.createElement('h2');
    heading.textContent = title;

    const body = document.createElement('p');
    body.textContent = message;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'text-input';
    input.value = value;

    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'button';
    cancel.textContent = 'Cancel';

    const confirm = document.createElement('button');
    confirm.type = 'submit';
    confirm.className = 'button is-primary';
    confirm.textContent = confirmLabel;

    const finish = (result) => {
      document.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      resolve(result);
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(null);
      }
    };

    cancel.addEventListener('click', () => {
      finish(null);
    });

    dialog.addEventListener('submit', (event) => {
      event.preventDefault();
      finish(input.value);
    });

    actions.append(cancel, confirm);
    dialog.append(heading, body, input, actions);
    backdrop.append(dialog);
    document.body.append(backdrop);
    document.addEventListener('keydown', onKeyDown, true);

    input.focus();
    input.select();
  });
}

// ---------- Toast ----------

let toastTimer = null;

/** Shows a short message at the bottom of the window. */
export function showToast(message) {
  let toast = document.querySelector('.toast');

  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    document.body.append(toast);
  }

  toast.textContent = message;
  toast.classList.add('is-visible');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 3000);
}
