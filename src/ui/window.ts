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

/**
 * Makes a panel draggable by its red title bar (a `.panel-title` or `.gw-title` inside it, found when the press lands, so a panel that
 * rebuilds its contents keeps working). It stays in its layout until first dragged; from then on it floats where it was left, and the
 * place is remembered under `id` like a window's.
 */
export function draggableByTitle(element: HTMLElement, id: string): void {
  const place = (x: number, y: number): void => {
    const width = globalThis.innerWidth ?? 1600;
    const height = globalThis.innerHeight ?? 900;
    element.classList.add('gw-dragged');
    element.style.position = 'fixed';
    element.style.right = 'auto';
    element.style.bottom = 'auto';
    element.style.margin = '0';
    element.style.left = `${Math.max(0, Math.min(width - 60, x))}px`;
    element.style.top = `${Math.max(0, Math.min(height - 24, y))}px`;
  };
  element.dataset.draggable = 'title';
  const remembered = readPlaces()[id];
  if (remembered) place(remembered.x, remembered.y);
  element.addEventListener('pointerdown', (event) => {
    const target = event.target as HTMLElement;
    const handle = target.closest('.panel-title, .gw-title') as HTMLElement | null;
    if (!handle || !element.contains(handle) || target.closest('.gw-tool, button')) return;
    const rect = element.getBoundingClientRect();
    const dx = event.clientX - rect.left;
    const dy = event.clientY - rect.top;
    const width = rect.width;
    element.setPointerCapture(event.pointerId);
    event.preventDefault();
    const move = (e: PointerEvent): void => {
      place(e.clientX - dx, e.clientY - dy);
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
