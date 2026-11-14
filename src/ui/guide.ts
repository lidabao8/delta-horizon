import { el } from './dom';

/** Marks an element as something the tutorial can point at. */
export function guideTarget<T extends HTMLElement>(element: T, name: string): T {
  element.dataset['guide'] = name;
  return element;
}

export interface GuideButton {
  readonly label: string;
  readonly onClick: () => void;
  readonly primary?: boolean;
}

export interface GuideContent {
  /** A small line above the title, such as "Tutorial · 3 of 12". */
  readonly kicker?: string;
  readonly title: string;
  /** Paragraphs. */
  readonly body: readonly string[];
  readonly buttons: readonly GuideButton[];
  /** The `guideTarget` name of the control to highlight, if any. */
  readonly target?: string | null;
}

/**
 * A card that explains something, with a ring that highlights the control it
 * is about. Used by the tutorial and by the one-time hints. It does not take
 * keyboard focus, so the game's keys keep working while it is open.
 */
export class GuideCard {
  readonly element: HTMLElement;
  private readonly ring = el('div', 'guide-ring');
  private target: string | null = null;
  private shownKey = '';

  constructor(className: string) {
    this.element = el('div', `guide-card ${className}`);
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-live', 'polite');
    this.element.hidden = true;
    this.ring.hidden = true;
  }

  /** The ring lives outside the card, so it can sit over any panel. */
  get ringElement(): HTMLElement {
    return this.ring;
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  show(content: GuideContent): void {
    this.target = content.target ?? null;
    // Rebuilding the same card every frame would eat clicks; only rebuild when it changes.
    const key = JSON.stringify([content.kicker, content.title, content.body, content.buttons.map((button) => button.label)]);
    if (key === this.shownKey && this.open) return;
    this.shownKey = key;
    const children: HTMLElement[] = [];
    if (content.kicker) children.push(el('div', 'guide-kicker', content.kicker));
    children.push(el('div', 'guide-title', content.title));
    for (const paragraph of content.body) children.push(el('p', 'guide-text', paragraph));
    if (content.buttons.length > 0) {
      const row = el('div', 'guide-buttons');
      for (const button of content.buttons) {
        const element = el('button', button.primary ? 'button button-small button-primary' : 'button button-small', button.label);
        element.type = 'button';
        // Keep focus off the button so Space still stages rather than pressing it.
        element.addEventListener('mousedown', (event) => event.preventDefault());
        element.addEventListener('click', () => {
          element.blur();
          button.onClick();
        });
        row.append(element);
      }
      children.push(row);
    }
    this.element.replaceChildren(...children);
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
    this.ring.hidden = true;
    this.target = null;
    this.shownKey = '';
  }

  /** Call every frame: keeps the ring over its target, wherever that has moved to. */
  frame(): void {
    const target = this.open && this.target ? document.querySelector<HTMLElement>(`[data-guide="${this.target}"]`) : null;
    const rect = target?.getBoundingClientRect();
    if (!target || !rect || rect.width === 0 || target.closest('[hidden]')) {
      this.ring.hidden = true;
      return;
    }
    const pad = 4;
    this.ring.hidden = false;
    this.ring.style.left = `${rect.left - pad}px`;
    this.ring.style.top = `${rect.top - pad}px`;
    this.ring.style.width = `${rect.width + pad * 2}px`;
    this.ring.style.height = `${rect.height + pad * 2}px`;
  }
}
