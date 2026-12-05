/** In-game modal dialogs (confirmation and text prompt) replacing window.confirm and window.prompt. */

export interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Highlight the confirm button as a destructive action. */
  danger?: boolean;
}

export interface ResolvedConfirmOptions {
  title: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
}

export interface TextOptions {
  message?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface ResolvedTextOptions {
  message: string;
  placeholder: string;
  confirmLabel: string;
  cancelLabel: string;
}

export type DialogKeyAction = 'confirm' | 'cancel' | 'tab' | null;

export function resolveConfirmOptions(options: ConfirmOptions = {}): ResolvedConfirmOptions {
  return {
    title: options.title?.trim() || 'Confirm',
    confirmLabel: options.confirmLabel?.trim() || 'OK',
    cancelLabel: options.cancelLabel?.trim() || 'Cancel',
    danger: options.danger ?? false,
  };
}

export function resolveTextOptions(options: TextOptions = {}): ResolvedTextOptions {
  return {
    message: options.message ?? '',
    placeholder: options.placeholder ?? '',
    confirmLabel: options.confirmLabel?.trim() || 'OK',
    cancelLabel: options.cancelLabel?.trim() || 'Cancel',
  };
}

/** Map a keydown event to a dialog action, respecting IME composition and focused Cancel buttons. */
export function interpretDialogKey(
  key: string,
  state: { isComposing?: boolean; cancelFocused?: boolean } = {},
): DialogKeyAction {
  if (state.isComposing) return null;
  if (key === 'Escape') return 'cancel';
  if (key === 'Enter') return state.cancelFocused ? 'cancel' : 'confirm';
  if (key === 'Tab') return 'tab';
  return null;
}

/** Return the next index when wrapping Tab / Shift+Tab focus through a dialog's controls. */
export function nextFocusIndex(current: number, count: number, reverse: boolean): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return reverse ? count - 1 : 0;
  return (current + (reverse ? -1 : 1) + count) % count;
}

interface Focusable {
  focus(): void;
  isConnected?: boolean;
}

function getActiveFocusable(): Focusable | null {
  const active = document.activeElement as Partial<Focusable> | null;
  return active && typeof active.focus === 'function' ? (active as Focusable) : null;
}

let openCount = 0;
let queueTail: Promise<void> | null = null;

/** True while an in-game confirmation or text dialog is on screen. */
export function isDialogOpen(): boolean {
  return openCount > 0;
}

function enqueue<T>(run: () => Promise<T>): Promise<T> {
  if (!queueTail) {
    const promise = run();
    const tail = promise.then(
      () => {
        if (queueTail === tail) queueTail = null;
      },
      () => {
        if (queueTail === tail) queueTail = null;
      },
    );
    queueTail = tail;
    return promise;
  }
  const previous = queueTail;
  const promise = previous.then(run, run);
  const tail = promise.then(
    () => {
      if (queueTail === tail) queueTail = null;
    },
    () => {
      if (queueTail === tail) queueTail = null;
    },
  );
  queueTail = tail;
  return promise;
}

interface DialogConfig<T> {
  title: string;
  content: HTMLElement[];
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  initialFocus?: HTMLElement;
  selectInitial?: boolean;
  extraFocusables?: HTMLElement[];
  onConfirm: () => T;
  onCancel: () => T;
}

function mountDialog<T>(config: DialogConfig<T>): Promise<T> {
  return new Promise<T>((resolve) => {
    const previousFocus = getActiveFocusable();

    const overlay = document.createElement('div');
    overlay.className = 'overlay dialog-overlay';

    const panel = document.createElement('div');
    panel.className = 'overlay-panel dialog-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', config.title);
    panel.tabIndex = -1;

    const titleBar = document.createElement('div');
    titleBar.className = 'overlay-title';
    const titleText = document.createElement('span');
    titleText.className = 'gw-title-text';
    titleText.textContent = config.title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gw-tool overlay-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Close');
    titleBar.append(titleText, closeBtn);

    const actions = document.createElement('div');
    actions.className = 'dialog-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'button';
    cancelBtn.textContent = config.cancelLabel;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = config.danger ? 'button dialog-danger' : 'button button-primary';
    confirmBtn.textContent = config.confirmLabel;

    actions.append(cancelBtn, confirmBtn);
    panel.append(titleBar, ...config.content, actions);
    overlay.append(panel);

    const focusables: HTMLElement[] = [...(config.extraFocusables ?? []), cancelBtn, confirmBtn, closeBtn];

    let settled = false;
    openCount += 1;

    const stopBubble = (event: Event): void => {
      event.stopPropagation();
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      const action = interpretDialogKey(event.key, {
        isComposing: event.isComposing,
        cancelFocused: document.activeElement === cancelBtn || document.activeElement === closeBtn,
      });
      if (action === 'cancel') {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(config.onCancel());
        return;
      }
      if (action === 'confirm') {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(config.onConfirm());
        return;
      }
      if (action === 'tab') {
        event.preventDefault();
        event.stopImmediatePropagation();
        const current = focusables.indexOf(document.activeElement as HTMLElement);
        const next = nextFocusIndex(current, focusables.length, event.shiftKey);
        const target = focusables[next];
        if (target) target.focus();
        return;
      }
      const targetNode = event.target as Node | null;
      if (!targetNode || !overlay.contains(targetNode)) {
        event.stopImmediatePropagation();
      }
    };

    const onKeyOther = (event: KeyboardEvent): void => {
      const targetNode = event.target as Node | null;
      if (!targetNode || !overlay.contains(targetNode)) {
        event.stopImmediatePropagation();
      }
    };

    const finish = (value: T): void => {
      if (settled) return;
      settled = true;
      openCount = Math.max(0, openCount - 1);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyOther, true);
      window.removeEventListener('keypress', onKeyOther, true);
      overlay.remove();
      if (previousFocus && previousFocus.isConnected !== false) {
        previousFocus.focus();
      }
      resolve(value);
    };

    confirmBtn.addEventListener('click', () => finish(config.onConfirm()));
    cancelBtn.addEventListener('click', () => finish(config.onCancel()));
    closeBtn.addEventListener('click', () => finish(config.onCancel()));
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) finish(config.onCancel());
    });
    overlay.addEventListener('keydown', stopBubble);
    overlay.addEventListener('keyup', stopBubble);
    overlay.addEventListener('keypress', stopBubble);

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyOther, true);
    window.addEventListener('keypress', onKeyOther, true);

    document.body.append(overlay);

    const focusTarget = config.initialFocus ?? confirmBtn;
    focusTarget.focus();
    if (config.selectInitial && 'select' in focusTarget && typeof focusTarget.select === 'function') {
      focusTarget.select();
    }
  });
}

/** Show an in-game confirmation dialog. Resolves true on confirm, false on cancel/Escape. */
export function askConfirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  const resolved = resolveConfirmOptions(options);
  return enqueue(() => {
    const body = document.createElement('p');
    body.className = 'overlay-text dialog-message';
    body.textContent = message;
    return mountDialog<boolean>({
      title: resolved.title,
      content: [body],
      confirmLabel: resolved.confirmLabel,
      cancelLabel: resolved.cancelLabel,
      danger: resolved.danger,
      onConfirm: () => true,
      onCancel: () => false,
    });
  });
}

/** Show an in-game text input dialog. Resolves the entered string on confirm, or null on cancel/Escape. */
export function askText(title: string, initial = '', options: TextOptions = {}): Promise<string | null> {
  const resolved = resolveTextOptions(options);
  const resolvedTitle = title.trim() || 'Input';
  return enqueue(() => {
    const content: HTMLElement[] = [];
    if (resolved.message) {
      const body = document.createElement('p');
      body.className = 'overlay-text dialog-message';
      body.textContent = resolved.message;
      content.push(body);
    }
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'dialog-input';
    input.value = initial;
    if (resolved.placeholder) {
      input.placeholder = resolved.placeholder;
    }
    input.setAttribute('aria-label', resolvedTitle);
    content.push(input);

    return mountDialog<string | null>({
      title: resolvedTitle,
      content,
      confirmLabel: resolved.confirmLabel,
      cancelLabel: resolved.cancelLabel,
      danger: false,
      initialFocus: input,
      selectInitial: true,
      extraFocusables: [input],
      onConfirm: () => input.value,
      onCancel: () => null,
    });
  });
}
