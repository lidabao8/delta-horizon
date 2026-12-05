import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  askConfirm,
  askText,
  interpretDialogKey,
  isDialogOpen,
  nextFocusIndex,
  resolveConfirmOptions,
  resolveTextOptions,
} from './gameDialog';

type Listener = (event: FakeEvent) => void;

interface ListenerEntry {
  fn: Listener;
  capture: boolean;
}

class FakeEvent {
  readonly type: string;
  readonly target: FakeElement | null;
  readonly key: string;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
  defaultPrevented = false;
  propagationStopped = false;
  immediateStopped = false;

  constructor(
    type: string,
    target: FakeElement | null,
    init: { key?: string; shiftKey?: boolean; isComposing?: boolean } = {},
  ) {
    this.type = type;
    this.target = target;
    this.key = init.key ?? '';
    this.shiftKey = init.shiftKey ?? false;
    this.isComposing = init.isComposing ?? false;
  }

  preventDefault(): void {
    this.defaultPrevented = true;
  }

  stopPropagation(): void {
    this.propagationStopped = true;
  }

  stopImmediatePropagation(): void {
    this.propagationStopped = true;
    this.immediateStopped = true;
  }
}

class FakeElement {
  readonly tagName: string;
  readonly owner: FakeDocument;
  className = '';
  textContent = '';
  type = '';
  value = '';
  placeholder = '';
  tabIndex = 0;
  selected = false;
  parent: FakeElement | null = null;
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, ListenerEntry[]>();

  constructor(tagName: string, owner: FakeDocument) {
    this.tagName = tagName.toLowerCase();
    this.owner = owner;
  }

  get isConnected(): boolean {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur === this.owner.body) return true;
      cur = cur.parent;
    }
    return false;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) {
      node.remove();
      node.parent = this;
      this.children.push(node);
    }
  }

  remove(): void {
    if (!this.parent) return;
    const idx = this.parent.children.indexOf(this);
    if (idx >= 0) this.parent.children.splice(idx, 1);
    this.parent = null;
  }

  contains(target: FakeElement | null): boolean {
    let cur = target;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parent;
    }
    return false;
  }

  focus(): void {
    this.owner.activeElement = this;
  }

  select(): void {
    this.selected = true;
  }

  addEventListener(type: string, fn: Listener, capture = false): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ fn, capture });
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: Listener, capture = false): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.findIndex((e) => e.fn === fn && e.capture === capture);
    if (idx >= 0) list.splice(idx, 1);
  }

  click(): void {
    const event = new FakeEvent('click', this);
    let cur: FakeElement | null = this;
    while (cur && !event.propagationStopped) {
      const entries = [...(cur.listeners.get('click') ?? [])].filter((e) => !e.capture);
      for (const entry of entries) {
        entry.fn(event);
        if (event.immediateStopped) break;
      }
      cur = cur.parent;
    }
  }

  findByClass(cls: string): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (node: FakeElement): void => {
      if (node.className.split(/\s+/).includes(cls)) out.push(node);
      for (const child of node.children) walk(child);
    };
    walk(this);
    return out;
  }

  findByTag(tag: string): FakeElement[] {
    const lower = tag.toLowerCase();
    const out: FakeElement[] = [];
    const walk = (node: FakeElement): void => {
      if (node.tagName === lower) out.push(node);
      for (const child of node.children) walk(child);
    };
    walk(this);
    return out;
  }
}

class FakeDocument {
  readonly body: FakeElement;
  activeElement: FakeElement | null = null;

  constructor() {
    this.body = new FakeElement('body', this);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
}

class FakeWindow {
  readonly listeners = new Map<string, ListenerEntry[]>();

  addEventListener(type: string, fn: Listener, capture = false): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ fn, capture });
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: Listener, capture = false): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.findIndex((e) => e.fn === fn && e.capture === capture);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatchKey(
    type: 'keydown' | 'keyup' | 'keypress',
    key: string,
    target: FakeElement | null,
    init: { shiftKey?: boolean; isComposing?: boolean } = {},
  ): FakeEvent {
    const event = new FakeEvent(type, target, { key, ...init });
    const path: FakeElement[] = [];
    let cur = target;
    while (cur) {
      path.unshift(cur);
      cur = cur.parent;
    }

    const runEntries = (entries: ListenerEntry[] | undefined, capture: boolean): void => {
      if (!entries) return;
      for (const entry of [...entries]) {
        if (entry.capture !== capture) continue;
        entry.fn(event);
        if (event.immediateStopped) return;
      }
    };

    runEntries(this.listeners.get(type), true);
    if (!event.propagationStopped) {
      for (const node of path) {
        runEntries(node.listeners.get(type), true);
        if (event.propagationStopped) break;
      }
    }
    if (!event.propagationStopped) {
      for (let i = path.length - 1; i >= 0; i -= 1) {
        runEntries(path[i]?.listeners.get(type), false);
        if (event.propagationStopped) break;
      }
    }
    if (!event.propagationStopped) {
      runEntries(this.listeners.get(type), false);
    }
    return event;
  }
}

describe('gameDialog pure helpers', () => {
  it('resolves confirm options with defaults and trims empty strings', () => {
    expect(resolveConfirmOptions()).toEqual({
      title: 'Confirm',
      confirmLabel: 'OK',
      cancelLabel: 'Cancel',
      danger: false,
    });
    expect(
      resolveConfirmOptions({
        title: 'Delete Craft',
        confirmLabel: 'Delete',
        cancelLabel: 'Keep',
        danger: true,
      }),
    ).toEqual({
      title: 'Delete Craft',
      confirmLabel: 'Delete',
      cancelLabel: 'Keep',
      danger: true,
    });
    expect(resolveConfirmOptions({ title: '  ', confirmLabel: '', cancelLabel: '  ' })).toEqual({
      title: 'Confirm',
      confirmLabel: 'OK',
      cancelLabel: 'Cancel',
      danger: false,
    });
  });

  it('resolves text options with defaults', () => {
    expect(resolveTextOptions()).toEqual({
      message: '',
      placeholder: '',
      confirmLabel: 'OK',
      cancelLabel: 'Cancel',
    });
    expect(
      resolveTextOptions({
        message: 'Choose a craft name',
        placeholder: 'Untitled',
        confirmLabel: 'Save',
      }),
    ).toEqual({
      message: 'Choose a craft name',
      placeholder: 'Untitled',
      confirmLabel: 'Save',
      cancelLabel: 'Cancel',
    });
  });

  it('maps keyboard actions and ignores IME composition', () => {
    expect(interpretDialogKey('Escape')).toBe('cancel');
    expect(interpretDialogKey('Enter')).toBe('confirm');
    expect(interpretDialogKey('Enter', { cancelFocused: true })).toBe('cancel');
    expect(interpretDialogKey('Tab')).toBe('tab');
    expect(interpretDialogKey('Enter', { isComposing: true })).toBeNull();
    expect(interpretDialogKey(' ')).toBeNull();
  });

  it('wraps focus indices forward and backward', () => {
    expect(nextFocusIndex(0, 3, false)).toBe(1);
    expect(nextFocusIndex(2, 3, false)).toBe(0);
    expect(nextFocusIndex(0, 3, true)).toBe(2);
    expect(nextFocusIndex(-1, 3, false)).toBe(0);
    expect(nextFocusIndex(-1, 3, true)).toBe(2);
    expect(nextFocusIndex(0, 0, false)).toBe(-1);
  });
});

describe('gameDialog DOM behavior', () => {
  let fakeDoc: FakeDocument;
  let fakeWin: FakeWindow;
  let origDoc: Document | undefined;
  let origWin: Window | undefined;

  beforeEach(() => {
    origDoc = globalThis.document;
    origWin = globalThis.window;
    fakeDoc = new FakeDocument();
    fakeWin = new FakeWindow();
    Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'window', { value: fakeWin, configurable: true, writable: true });
  });

  afterEach(() => {
    if (origDoc === undefined) {
      delete (globalThis as unknown as Record<string, unknown>).document;
    } else {
      Object.defineProperty(globalThis, 'document', { value: origDoc, configurable: true, writable: true });
    }
    if (origWin === undefined) {
      delete (globalThis as unknown as Record<string, unknown>).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: origWin, configurable: true, writable: true });
    }
  });

  it('askConfirm renders labels, resolves true on confirm click, and restores focus', async () => {
    const trigger = fakeDoc.createElement('button');
    fakeDoc.body.append(trigger);
    trigger.focus();

    const promise = askConfirm('Revert to launchpad?', {
      title: 'Revert Flight',
      confirmLabel: 'Revert',
      cancelLabel: 'Stay',
      danger: true,
    });

    expect(isDialogOpen()).toBe(true);
    expect(fakeDoc.body.findByClass('dialog-overlay')).toHaveLength(1);
    const buttons = fakeDoc.body.findByClass('dialog-actions')[0]?.findByTag('button') ?? [];
    expect(buttons.map((b) => b.textContent)).toEqual(['Stay', 'Revert']);
    expect(buttons[1]?.className).toContain('dialog-danger');
    expect(fakeDoc.activeElement).toBe(buttons[1]);

    buttons[1]?.click();
    await expect(promise).resolves.toBe(true);
    expect(isDialogOpen()).toBe(false);
    expect(fakeDoc.body.findByClass('dialog-overlay')).toHaveLength(0);
    expect(fakeDoc.activeElement).toBe(trigger);
  });

  it('askConfirm resolves false on cancel, Escape, close button, and backdrop click', async () => {
    const p1 = askConfirm('Delete save?');
    fakeWin.dispatchKey('keydown', 'Escape', fakeDoc.activeElement);
    await expect(p1).resolves.toBe(false);

    const p2 = askConfirm('Delete save?');
    const overlay = fakeDoc.body.findByClass('dialog-overlay')[0];
    overlay?.click();
    await expect(p2).resolves.toBe(false);

    const p3 = askConfirm('Delete save?');
    const closeBtn = fakeDoc.body.findByClass('overlay-close')[0];
    closeBtn?.click();
    await expect(p3).resolves.toBe(false);
  });

  it('askConfirm confirms on Enter, cancels when Cancel is focused, and traps Tab', async () => {
    const p1 = askConfirm('Launch anyway?');
    fakeWin.dispatchKey('keydown', 'Enter', fakeDoc.activeElement);
    await expect(p1).resolves.toBe(true);

    const p2 = askConfirm('Launch anyway?');
    const buttons = fakeDoc.body.findByClass('dialog-actions')[0]?.findByTag('button') ?? [];
    const cancelBtn = buttons[0];
    const confirmBtn = buttons[1];
    expect(fakeDoc.activeElement).toBe(confirmBtn);

    fakeWin.dispatchKey('keydown', 'Tab', fakeDoc.activeElement, { shiftKey: true });
    expect(fakeDoc.activeElement).toBe(cancelBtn);

    fakeWin.dispatchKey('keydown', 'Enter', fakeDoc.activeElement);
    await expect(p2).resolves.toBe(false);
  });

  it('askText focuses and selects the input, returns edited value on Enter, and null on Escape', async () => {
    const p1 = askText('Save Craft', 'Orbiter Mk1');
    const input = fakeDoc.body.findByTag('input')[0];
    expect(input).toBeDefined();
    if (!input) return;
    expect(input.value).toBe('Orbiter Mk1');
    expect(fakeDoc.activeElement).toBe(input);
    expect(input.selected).toBe(true);

    input.value = 'Mun Lander';
    fakeWin.dispatchKey('keydown', 'Enter', input, { isComposing: true });
    expect(isDialogOpen()).toBe(true);

    fakeWin.dispatchKey('keydown', 'Enter', input);
    await expect(p1).resolves.toBe('Mun Lander');

    const p2 = askText('Rename Craft', 'Probe');
    fakeWin.dispatchKey('keydown', 'Escape', fakeDoc.activeElement);
    await expect(p2).resolves.toBeNull();
  });

  it('blocks keyboard events from leaking to game window listeners while open', async () => {
    const leaked: string[] = [];
    fakeWin.addEventListener('keydown', (e) => leaked.push(`down:${e.key}`));
    fakeWin.addEventListener('keyup', (e) => leaked.push(`up:${e.key}`));

    const promise = askText('Craft Name', '');
    const input = fakeDoc.body.findByTag('input')[0];
    expect(input).toBeDefined();
    if (!input) return;
    fakeWin.dispatchKey('keydown', ' ', input);
    fakeWin.dispatchKey('keyup', ' ', input);
    fakeWin.dispatchKey('keydown', 'w', fakeDoc.body);

    expect(leaked).toEqual([]);

    fakeWin.dispatchKey('keydown', 'Escape', input);
    await expect(promise).resolves.toBeNull();

    fakeWin.dispatchKey('keydown', ' ', fakeDoc.body);
    expect(leaked).toEqual(['down: ']);
  });

  it('queues overlapping dialogs sequentially', async () => {
    const p1 = askConfirm('First?');
    const p2 = askText('Second', 'Alpha');

    expect(fakeDoc.body.findByClass('dialog-overlay')).toHaveLength(1);
    expect(fakeDoc.body.findByClass('dialog-message')[0]?.textContent).toBe('First?');

    fakeWin.dispatchKey('keydown', 'Enter', fakeDoc.activeElement);
    await expect(p1).resolves.toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fakeDoc.body.findByClass('dialog-overlay')).toHaveLength(1);
    const input = fakeDoc.body.findByTag('input')[0];
    expect(input).toBeDefined();
    if (!input) return;
    expect(input.value).toBe('Alpha');

    fakeWin.dispatchKey('keydown', 'Enter', input);
    await expect(p2).resolves.toBe('Alpha');
    expect(isDialogOpen()).toBe(false);
  });
});
