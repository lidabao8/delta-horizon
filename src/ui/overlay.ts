import { el } from './dom';
import { icon } from './icons';

export interface OverlayButton {
  readonly label: string;
  readonly onClick: () => void;
  /** The button the player most likely wants; it is styled to stand out and takes focus. */
  readonly primary?: boolean;
}

/** A centred panel over the game: a title, some content and a column of buttons. */
export class Overlay {
  readonly element = el('div', 'overlay');
  private readonly panel = el('div', 'overlay-panel');

  constructor() {
    this.element.hidden = true;
    this.element.append(this.panel);
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  show(title: string, content: readonly (HTMLElement | string)[], buttons: readonly OverlayButton[]): void {
    const heading = el('h2', 'overlay-title', title);
    // Milestone LF: the window frame's close ×, doing what the window's own way out does (Close, Done, Resume, Cancel…).
    const way = buttons.find((button) => /^(close|done|resume|cancel|back|no thanks)$/i.test(button.label));
    if (way) {
      const close = el('button', 'gw-tool overlay-close');
      close.type = 'button';
      close.dataset.tip = way.label;
      close.append(icon('close'));
      close.addEventListener('click', way.onClick);
      heading.append(close);
    }
    this.panel.replaceChildren(heading);
    for (const item of content) {
      this.panel.append(typeof item === 'string' ? el('p', 'overlay-text', item) : item);
    }
    const column = el('div', 'overlay-buttons');
    let focus: HTMLButtonElement | undefined;
    for (const button of buttons) {
      const element = el('button', button.primary ? 'button button-primary' : 'button', button.label);
      element.type = 'button';
      element.addEventListener('click', button.onClick);
      column.append(element);
      if (button.primary) focus = element;
    }
    this.panel.append(column);
    this.element.hidden = false;
    focus?.focus();
  }

  hide(): void {
    this.element.hidden = true;
    this.panel.replaceChildren();
  }
}
