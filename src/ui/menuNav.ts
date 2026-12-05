export interface MenuNavItem {
  /** The DOM's `hidden` can also be the string "until-found", so it is `boolean | string` here. */
  readonly hidden: boolean | string;
  readonly disabled: boolean;
  focus(): void;
  click(): void;
}

export interface MenuKeyEvent {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly defaultPrevented: boolean;
  preventDefault(): void;
}

export type MenuNavKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';

/** Returns the menu items that can currently be focused and activated. */
export function visibleNavItems<T extends MenuNavItem>(items: readonly T[]): T[] {
  return items.filter((item) => !item.hidden && !item.disabled);
}

/** Computes the target index for directional menu navigation, wrapping on Arrow keys. */
export function nextNavIndex(currentIndex: number, count: number, key: MenuNavKey): number {
  if (count <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowDown') {
    return currentIndex < 0 ? 0 : (currentIndex + 1) % count;
  }
  return currentIndex < 0 ? count - 1 : (currentIndex - 1 + count) % count;
}

/** Handles ArrowUp, ArrowDown, Home, End, and Enter for a vertical list of menu buttons. */
export function handleMenuNavKey<T extends MenuNavItem>(
  items: readonly T[],
  active: T | null,
  event: MenuKeyEvent,
): T | null {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return null;
  const visible = visibleNavItems(items);
  if (visible.length === 0) return null;

  if (event.key === 'Enter') {
    if (!active || !visible.includes(active)) return null;
    event.preventDefault();
    active.click();
    return active;
  }

  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') {
    return null;
  }

  const currentIndex = active ? visible.indexOf(active) : -1;
  const targetIndex = nextNavIndex(currentIndex, visible.length, event.key);
  const target = visible[targetIndex];
  if (!target) return null;

  event.preventDefault();
  target.focus();
  return target;
}

/** True when the element is connected to the document and not hidden via [hidden] or CSS. */
export function isElementVisible(element: HTMLElement): boolean {
  if (!element.isConnected) return false;
  const hasStyle = typeof getComputedStyle === 'function';
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.hidden) return false;
    if (hasStyle) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
  }
  return true;
}

/** True when a modal overlay or dialog outside root is currently visible. */
export function hasOpenDialogOutside(root: HTMLElement): boolean {
  if (typeof document === 'undefined') return false;
  const dialogs = document.querySelectorAll<HTMLElement>('.overlay, .overlay-backdrop, [role="dialog"]');
  for (const dialog of dialogs) {
    if (dialog === root || dialog.contains(root) || root.contains(dialog)) continue;
    if (isElementVisible(dialog)) return true;
  }
  return false;
}

/** True when focus is either inside root or not claimed by any other interactive control. */
export function canClaimMenuFocus(root: HTMLElement): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) return true;
  return root.contains(active);
}

/** Binds vertical keyboard navigation (Arrow keys, Home, End, Enter) to a menu container. */
export function attachMenuNavigation(
  root: HTMLElement,
  getItems: () => readonly HTMLButtonElement[],
): () => void {
  if (typeof document === 'undefined') return () => {};
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!isElementVisible(root) || hasOpenDialogOutside(root) || !canClaimMenuFocus(root)) return;
    const items = getItems();
    const active = items.find((item) => item === document.activeElement) ?? null;
    handleMenuNavKey(items, active, event);
  };
  document.addEventListener('keydown', onKeyDown);
  return () => document.removeEventListener('keydown', onKeyDown);
}
