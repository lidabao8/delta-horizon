import { el } from './dom';
import { icon } from './icons';

/**
 * The one window frame (Milestone LF, A1.3): a crimson title bar with a pin
 * and a close button, dragged by its title, folding sections, and a place
 * remembered per window id in the browser (a convenience: never in a save).
 */

const STORE_KEY = 'delta-horizon-windows';

type Places = Record<string, { x: number; y: number }>;

function readPlaces(): Places {
  try {
    const text = globalThis.localStorage?.getItem(STORE_KEY);
    return text ? (JSON.parse(text) as Places) : {};
  } catch {
    return {};
  }
}

function writePlace(id: string, x: number, y: number): void {
  try {
    const places = readPlaces();
    places[id] = { x: Math.round(x), y: Math.round(y) };
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(places));
  } catch {
    // A browser that refuses storage still drags the window for this session.
  }
}

export interface WindowOptions {
  /** Remembers the window's place under this id. */
  readonly id: string;
  readonly title: string;
  readonly closable?: boolean;
  readonly pinnable?: boolean;
  /** Shows the `#` button (part windows: show part details). */
  readonly onHash?: () => void;
  readonly onClose?: () => void;
  /** Where it opens when it has no remembered place, in CSS pixels from the top left. */
  readonly at?: { readonly x: number; readonly y: number };
  readonly className?: string;
  /** Not draggable: placed by its parent's layout. */
  readonly fixed?: boolean;
}

export class GameWindow {
  readonly element: HTMLDivElement;
  readonly body: HTMLDivElement;
  private readonly titleText: HTMLSpanElement;
  private readonly pinButton: HTMLButtonElement | null = null;
  pinned = false;

  constructor(private readonly options: WindowOptions) {
    this.element = el('div', `gw ${options.className ?? ''}`.trim());
    this.element.dataset.window = options.id;
    const bar = el('div', 'gw-title');
    this.titleText = el('span', 'gw-title-text', options.title);
    bar.append(this.titleText);
    const tools = el('span', 'gw-tools');
    if (options.onHash) {
      const hash = el('button', 'gw-tool');
      hash.type = 'button';
      hash.dataset.tip = 'Details';
      hash.append(icon('hash'));
      hash.addEventListener('click', (event) => {
        event.stopPropagation();
        options.onHash?.();
      });
      tools.append(hash);
    }
    if (options.pinnable) {
      const pin = el('button', 'gw-tool');
      pin.type = 'button';
      pin.dataset.tip = 'Pin: keep this window open';
      pin.append(icon('pin'));
      pin.addEventListener('click', (event) => {
        event.stopPropagation();
        this.setPinned(!this.pinned);
      });
      tools.append(pin);
      this.pinButton = pin;
    }
    if (options.closable !== false && options.onClose) {
      const close = el('button', 'gw-tool');
      close.type = 'button';
      close.dataset.tip = 'Close';
      close.append(icon('close'));
      close.addEventListener('click', (event) => {
        event.stopPropagation();
        options.onClose?.();
      });
      tools.append(close);
    }
    bar.append(tools);
    this.body = el('div', 'gw-body');
    this.element.append(bar, this.body);

    if (!options.fixed) {
      this.element.classList.add('gw-floating');
      const place = readPlaces()[options.id] ?? options.at;
      if (place) this.moveTo(place.x, place.y);
      this.enableDrag(bar);
    }
  }

  setTitle(title: string): void {
    if (this.titleText.textContent !== title) this.titleText.textContent = title;
  }

  setPinned(pinned: boolean): void {
    this.pinned = pinned;
    this.pinButton?.classList.toggle('gw-tool-on', pinned);
  }

  moveTo(x: number, y: number): void {
    const width = globalThis.innerWidth ?? 1600;
    const height = globalThis.innerHeight ?? 900;
    const left = Math.max(0, Math.min(width - 60, x));
    const top = Math.max(0, Math.min(height - 24, y));
    this.element.style.left = `${left}px`;
    this.element.style.top = `${top}px`;
  }

  /** A foldable section with a ▶/▼ header; returns its content element. */
  section(title: string, open = true): HTMLDivElement {
    const wrap = el('div', 'gw-section');
    const head = el('button', 'gw-section-head');
    head.type = 'button';
    const arrow = el('span', 'gw-section-arrow');
    const content = el('div', 'gw-section-body');
    const setOpen = (value: boolean) => {
      arrow.replaceChildren(icon(value ? 'chevronDown' : 'chevronRight'));
      content.hidden = !value;
    };
    head.append(arrow, el('span', '', title));
    head.addEventListener('click', () => setOpen(content.hidden === true));
    setOpen(open);
    wrap.append(head, content);
    this.body.append(wrap);
    return content;
  }

  private enableDrag(handle: HTMLElement): void {
    handle.addEventListener('pointerdown', (event) => {
      if ((event.target as HTMLElement).closest('.gw-tool')) return;
      const rect = this.element.getBoundingClientRect();
      const dx = event.clientX - rect.left;
      const dy = event.clientY - rect.top;
      handle.setPointerCapture(event.pointerId);
      const move = (e: PointerEvent) => this.moveTo(e.clientX - dx, e.clientY - dy);
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        const r = this.element.getBoundingClientRect();
        writePlace(this.options.id, r.left, r.top);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
  }
}

/** The title bars a panel is dragged by: windows', panels', and the node-style windows' (their head row, buttons aside). */
const TITLE_HANDLES = '.panel-title, .gw-title, .node-head, .node-title, .body-panel-title, .dev-head';

/** Draggable panels not yet placed: each is pinned where it first appears (2026-12-05), then moves only when dragged. */
const unpinned = new Set<HTMLElement>();
const pinning = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => pinShown());

/**
 * Pins every waiting panel that is now on screen at the place its layout gave it, measured all at once before any is taken out of
 * the layout. In a `data-stack` column (panels appearing one by one in the same spot), one that would land on a pinned one goes below.
 */
function pinShown(): void {
  const shown: { element: HTMLElement; rect: DOMRect }[] = [];
  for (const element of unpinned) {
    if (!element.isConnected) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) shown.push({ element, rect });
  }
  for (const { element, rect } of shown) {
    let top = rect.top;
    // Only in a column marked `data-stack` (the map's side column), whose panels appear one by one in the same spot.
    const column = element.parentElement?.dataset.stack !== undefined ? element.parentElement : null;
    const siblings = column ? [...column.children] : [];
    for (const other of siblings) {
      if (other === element || !(other instanceof HTMLElement) || !other.classList.contains('gw-dragged')) continue;
      const box = other.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.left < rect.right && box.right > rect.left && box.top < top + rect.height && box.bottom > top) top = box.bottom + 8;
    }
    unpinned.delete(element);
    pinning?.unobserve(element);
    placePanel(element, rect.left, top);
    element.style.width = `${rect.width}px`;
  }
}

/** Puts a panel at a fixed place on screen (kept on screen). */
function placePanel(element: HTMLElement, x: number, y: number): void {
  const width = globalThis.innerWidth ?? 1600;
  const height = globalThis.innerHeight ?? 900;
  element.classList.add('gw-dragged');
  element.style.position = 'fixed';
  element.style.right = 'auto';
  element.style.bottom = 'auto';
  element.style.margin = '0';
  element.style.left = `${Math.max(0, Math.min(width - 60, x))}px`;
  element.style.top = `${Math.max(0, Math.min(height - 24, y))}px`;
}

/**
 * Makes a panel draggable by its title bar (`TITLE_HANDLES`, found when the press lands, so a panel that rebuilds its contents keeps
 * working). Where it was last left (remembered under `id` like a window's), else pinned where it first appears; it never moves or
 * snaps by itself after that (the user, 2026-12-05: "they never move or snap without dragging").
 */
export function draggableByTitle(element: HTMLElement, id: string): void {
  element.dataset.draggable = 'title';
  const remembered = readPlaces()[id];
  if (remembered) placePanel(element, remembered.x, remembered.y);
  else if (pinning) {
    unpinned.add(element);
    pinning.observe(element);
  }
  element.addEventListener('pointerdown', (event) => {
    const target = event.target as HTMLElement;
    const handle = target.closest(TITLE_HANDLES) as HTMLElement | null;
    if (!handle || !element.contains(handle) || target.closest('.gw-tool, button, input, select')) return;
    const rect = element.getBoundingClientRect();
    const dx = event.clientX - rect.left;
    const dy = event.clientY - rect.top;
    const width = rect.width;
    unpinned.delete(element);
    pinning?.unobserve(element);
    element.setPointerCapture(event.pointerId);
    event.preventDefault();
    const move = (e: PointerEvent): void => {
      placePanel(element, e.clientX - dx, e.clientY - dy);
      element.style.width = `${width}px`;
    };
    const up = (): void => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      const r = element.getBoundingClientRect();
      writePlace(id, r.left, r.top);
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
  });
}
