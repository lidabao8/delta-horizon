import { ACTIONS, ACTION_LABELS, describeAction, type Bindings } from '../app/bindings';
import { el } from './dom';

/** A table of every action and the keys bound to it, read from the bindings table. */
export function controlsReference(bindings: Bindings): HTMLElement {
  const table = el('table', 'controls');
  for (const action of ACTIONS) {
    const row = el('tr');
    row.append(el('td', 'controls-key', describeAction(bindings, action)), el('td', undefined, ACTION_LABELS[action]));
    table.append(row);
  }
  const mouse = (key: string, what: string): void => {
    const row = el('tr');
    row.append(el('td', 'controls-key', key), el('td', undefined, what));
    table.append(row);
  };
  mouse('Mouse wheel', 'Zoom');
  mouse('Click an SAS icon', 'Set the SAS mode (the menu beside the attitude dial)');
  mouse('Click a warp arrow', 'Set that timewarp level (the row under the clock)');
  mouse('Click the path (map)', 'Place the maneuver node there, or warp there');
  mouse('Click the node (map)', 'Open its panel: fine steps, move it in time, warp to it, delete it');
  mouse('Wheel over a node handle', 'Change that part of the burn (10 m/s; Shift 100, Alt 1)');
  const wrapper = el('div', 'controls-scroll');
  wrapper.append(table);
  return wrapper;
}

export type PauseActionTone = 'primary' | 'default' | 'warn' | 'danger';

export interface PauseAction {
  /** Optional stable identifier placed in data-action. */
  id?: string;
  /** Button label shown to the player. */
  label: string;
  /** Optional shortcut hint badge on the right (e.g. "Esc"). */
  hint?: string;
  /** Optional secondary line under the label (e.g. why an action is disabled). */
  note?: string;
  /** Visual accent tone for the button. */
  tone?: PauseActionTone;
  /** Disables the button and skips it during keyboard navigation. */
  disabled?: boolean;
  /** Invoked when the player activates this action. */
  onSelect: () => void;
}

export interface PauseActionGroup {
  heading?: string;
  actions: readonly PauseAction[];
}

export interface PauseMenuOptions {
  /** Window title bar text (defaults to "Paused"). */
  title?: string;
  /** Optional status line under the title (e.g. vessel name or mission time). */
  subtitle?: string;
  /** Primary resume action, always rendered first and largest. */
  resume: PauseAction;
  /** Optional flight/save actions (e.g. Quicksave, Load, Recover) placed below Resume. */
  flight?: readonly PauseAction[];
  /** Heading for the flight group (defaults to "Flight"). */
  flightHeading?: string;
  /** Revert options grouped together (e.g. Revert to Launch, Revert to Builder). */
  revert?: readonly PauseAction[];
  /** Heading for the revert group (defaults to "Revert"). */
  revertHeading?: string;
  /** Any additional custom groups placed before settings and quit. */
  extraGroups?: readonly PauseActionGroup[];
  /** Settings and utility actions (e.g. Controls, Settings), placed before Quit. */
  system?: readonly PauseAction[];
  /** Heading for the bottom options/quit group (defaults to "Options" when system actions exist). */
  systemHeading?: string;
  /** Exit / quit actions (e.g. Space Center, Quit to Title), always placed last. */
  quit?: readonly PauseAction[];
  /** Called on Escape or title-bar close click (defaults to resume.onSelect). */
  onClose?: () => void;
  /** When true, clicking the dimmed backdrop outside the panel invokes onClose (default false). */
  closeOnBackdrop?: boolean;
  /** Show the keyboard navigation footer legend (default true). */
  showKeyHints?: boolean;
  /** Target for keyboard listeners (defaults to document; pass null to disable automatic binding). */
  keyTarget?: EventTarget | null;
}

export type PauseGroupKind = 'resume' | 'flight' | 'revert' | 'custom' | 'system';

export interface ResolvedPauseAction {
  action: PauseAction;
  tone: PauseActionTone;
  hint: string | undefined;
  isPrimary: boolean;
  separated: boolean;
}

export interface ResolvedPauseGroup {
  kind: PauseGroupKind;
  heading: string | undefined;
  actions: ResolvedPauseAction[];
}

export interface PauseMenuHandle {
  /** Full-screen dimmed backdrop (.overlay.pause-overlay) for standalone mounting. */
  overlay: HTMLElement;
  /** Dialog frame (.overlay-panel.pause-panel). */
  panel: HTMLElement;
  /** Grouped action list (.pause-menu) for mounting inside an existing overlay wrapper. */
  body: HTMLElement;
  /** All action buttons in rendered order. */
  buttons: readonly HTMLButtonElement[];
  /** Focuses the primary Resume button (or first enabled button). */
  focusFirst: () => HTMLButtonElement | null;
  /** Focuses the enabled button at the given index (wrapping around). */
  focusIndex: (index: number) => HTMLButtonElement | null;
  /** Handles a keyboard event directly; returns true when consumed. */
  handleKeyDown: (event: KeyboardEvent) => boolean;
  /** Removes attached event listeners. */
  destroy: () => void;
}

let nextMenuId = 0;

/** Resolves pause menu options into ordered, non-empty groups: Resume, Flight, Revert, custom, then Settings & Quit. */
export function buildPauseGroups(options: PauseMenuOptions): ResolvedPauseGroup[] {
  const groups: ResolvedPauseGroup[] = [
    {
      kind: 'resume',
      heading: undefined,
      actions: [
        {
          action: options.resume,
          tone: options.resume.tone ?? 'primary',
          hint: options.resume.hint ?? 'Esc',
          isPrimary: true,
          separated: false,
        },
      ],
    },
  ];

  if (options.flight && options.flight.length > 0) {
    groups.push({
      kind: 'flight',
      heading: options.flightHeading ?? 'Flight',
      actions: options.flight.map((action) => ({
        action,
        tone: action.tone ?? 'default',
        hint: action.hint,
        isPrimary: false,
        separated: false,
      })),
    });
  }

  if (options.revert && options.revert.length > 0) {
    groups.push({
      kind: 'revert',
      heading: options.revertHeading ?? 'Revert',
      actions: options.revert.map((action) => ({
        action,
        tone: action.tone ?? 'warn',
        hint: action.hint,
        isPrimary: false,
        separated: false,
      })),
    });
  }

  if (options.extraGroups) {
    for (const group of options.extraGroups) {
      if (group.actions.length === 0) continue;
      groups.push({
        kind: 'custom',
        heading: group.heading,
        actions: group.actions.map((action) => ({
          action,
          tone: action.tone ?? 'default',
          hint: action.hint,
          isPrimary: false,
          separated: false,
        })),
      });
    }
  }

  const system = options.system ?? [];
  const quit = options.quit ?? [];
  if (system.length > 0 || quit.length > 0) {
    const bottomActions: ResolvedPauseAction[] = [
      ...system.map((action) => ({
        action,
        tone: action.tone ?? ('default' as const),
        hint: action.hint,
        isPrimary: false,
        separated: false,
      })),
      ...quit.map((action, index) => ({
        action,
        tone: action.tone ?? ('danger' as const),
        hint: action.hint,
        isPrimary: false,
        separated: index === 0 && system.length > 0,
      })),
    ];
    groups.push({
      kind: 'system',
      heading: options.systemHeading ?? (system.length > 0 ? 'Options' : undefined),
      actions: bottomActions,
    });
  }

  return groups;
}

/** Computes the next enabled-button index for pause menu keyboard navigation, or null if unhandled. */
export function nextPauseFocusIndex(
  currentIndex: number,
  count: number,
  key: string,
  shiftKey = false,
): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown':
      return currentIndex < 0 ? 0 : (currentIndex + 1) % count;
    case 'ArrowUp':
      return currentIndex < 0 ? count - 1 : (currentIndex - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    case 'Tab':
      if (shiftKey) {
        return currentIndex <= 0 ? count - 1 : currentIndex - 1;
      }
      return currentIndex < 0 || currentIndex >= count - 1 ? 0 : currentIndex + 1;
    default:
      return null;
  }
}

function isCoveredByLaterOverlay(overlay: HTMLElement): boolean {
  let sibling = overlay.nextElementSibling;
  while (sibling) {
    if (sibling instanceof HTMLElement && sibling.classList.contains('overlay') && !sibling.hidden) {
      return true;
    }
    sibling = sibling.nextElementSibling;
  }
  return false;
}

function renderActionButton(resolved: ResolvedPauseAction): HTMLButtonElement {
  const { action, tone, hint, isPrimary, separated } = resolved;
  const button = document.createElement('button');
  button.type = 'button';
  const classes = ['button', 'pause-action'];
  if (isPrimary) classes.push('button-primary', 'pause-resume');
  else if (tone === 'primary') classes.push('button-primary');
  if (tone === 'warn') classes.push('pause-action-warn');
  if (tone === 'danger') classes.push('pause-action-danger');
  if (separated) classes.push('pause-action-separated');
  button.className = classes.join(' ');
  if (action.id) button.dataset.action = action.id;
  if (action.disabled) button.disabled = true;

  const main = el('span', 'pause-action-main');
  main.append(el('span', 'pause-action-label', action.label));
  if (action.note) {
    main.append(el('span', 'pause-action-note', action.note));
  }
  button.append(main);

  if (hint) {
    button.append(el('span', 'pause-action-hint', hint));
  }

  button.addEventListener('click', () => {
    if (!button.disabled) action.onSelect();
  });
  return button;
}

function renderFooterHints(): HTMLElement {
  const footer = el('div', 'pause-footer');
  footer.setAttribute('aria-hidden', 'true');
  const items: readonly [string, string][] = [
    ['↑/↓', 'Navigate'],
    ['Enter', 'Select'],
    ['Esc', 'Resume'],
  ];
  for (const [key, label] of items) {
    const item = el('span', 'pause-footer-item');
    item.append(el('kbd', 'pause-kbd', key), el('span', undefined, label));
    footer.append(item);
  }
  return footer;
}

/** Builds the revamped pause menu overlay with grouped actions and full keyboard navigation. */
export function createPauseMenu(options: PauseMenuOptions): PauseMenuHandle {
  const menuId = ++nextMenuId;
  const titleText = options.title ?? 'Paused';
  const closeAction = (): void => {
    if (options.onClose) {
      options.onClose();
    } else if (!options.resume.disabled) {
      options.resume.onSelect();
    }
  };

  const overlay = el('div', 'overlay pause-overlay');
  const panel = el('div', 'overlay-panel pause-panel');
  const titleId = `pause-title-${menuId}`;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', titleId);

  const titleBar = el('div', 'overlay-title');
  const titleSpan = el('span', undefined, titleText);
  titleSpan.id = titleId;
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'gw-tool overlay-close';
  closeButton.textContent = '×';
  closeButton.setAttribute('aria-label', options.resume.label);
  closeButton.tabIndex = -1;
  closeButton.addEventListener('click', closeAction);
  titleBar.append(titleSpan, closeButton);
  panel.append(titleBar);

  if (options.subtitle) {
    panel.append(el('div', 'pause-subtitle', options.subtitle));
  }

  const body = el('div', 'pause-menu');
  const buttons: HTMLButtonElement[] = [];
  const groups = buildPauseGroups(options);

  groups.forEach((group, groupIndex) => {
    const section = el('section', `pause-group pause-group-${group.kind}`);
    section.setAttribute('role', 'group');
    if (group.heading) {
      const headingId = `pause-group-${menuId}-${groupIndex}`;
      const heading = el('div', 'pause-group-label', group.heading);
      heading.id = headingId;
      section.setAttribute('aria-labelledby', headingId);
      section.append(heading);
    }
    const list = el('div', 'pause-group-actions');
    for (const resolved of group.actions) {
      const button = renderActionButton(resolved);
      buttons.push(button);
      list.append(button);
    }
    section.append(list);
    body.append(section);
  });

  panel.append(body);
  if (options.showKeyHints !== false) {
    panel.append(renderFooterHints());
  }
  overlay.append(panel);

  const enabledButtons = (): HTMLButtonElement[] => buttons.filter((button) => !button.disabled);

  const focusIndex = (index: number): HTMLButtonElement | null => {
    const enabled = enabledButtons();
    if (enabled.length === 0) return null;
    const wrapped = ((index % enabled.length) + enabled.length) % enabled.length;
    const target = enabled[wrapped];
    if (!target) return null;
    target.focus();
    return target;
  };

  const focusFirst = (): HTMLButtonElement | null => focusIndex(0);

  const handleKeyDown = (event: KeyboardEvent): boolean => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
      return false;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeAction();
      return true;
    }
    const enabled = enabledButtons();
    const active = document.activeElement;
    const currentIndex = active instanceof HTMLButtonElement ? enabled.indexOf(active) : -1;
    const next = nextPauseFocusIndex(currentIndex, enabled.length, event.key, event.shiftKey);
    if (next === null) return false;
    event.preventDefault();
    body.dataset.nav = 'keyboard';
    const target = enabled[next];
    if (target) target.focus();
    return true;
  };

  const isMenuActive = (): boolean => {
    const root = overlay.isConnected ? overlay : body;
    if (!root.isConnected || root.closest('[hidden]')) return false;
    if (overlay.isConnected && isCoveredByLaterOverlay(overlay)) return false;
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) {
      return true;
    }
    return root.contains(active);
  };

  const onKeyDown = (event: Event): void => {
    if (!(event instanceof KeyboardEvent)) return;
    if (!isMenuActive()) return;
    handleKeyDown(event);
  };

  const onPointerDown = (): void => {
    delete body.dataset.nav;
  };
  body.addEventListener('pointerdown', onPointerDown);

  const onBackdropClick = (event: MouseEvent): void => {
    if (options.closeOnBackdrop && event.target === overlay) {
      closeAction();
    }
  };
  overlay.addEventListener('click', onBackdropClick);

  const keyTarget = options.keyTarget !== undefined ? options.keyTarget : document;
  keyTarget?.addEventListener('keydown', onKeyDown);

  const destroy = (): void => {
    keyTarget?.removeEventListener('keydown', onKeyDown);
    body.removeEventListener('pointerdown', onPointerDown);
    overlay.removeEventListener('click', onBackdropClick);
  };

  return {
    overlay,
    panel,
    body,
    buttons,
    focusFirst,
    focusIndex,
    handleKeyDown,
    destroy,
  };
}
