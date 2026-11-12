import { el } from './dom';

export type MessageTone = 'info' | 'good' | 'bad';

const SHOW_FOR_MS = 6000;
const MAX_VISIBLE = 4;

/** Short on-screen messages about things that just happened. Newest at the bottom. */
export class Messages {
  readonly element = el('div', 'messages');

  constructor() {
    this.element.setAttribute('role', 'status');
    this.element.setAttribute('aria-live', 'polite');
  }

  show(text: string, tone: MessageTone = 'info'): void {
    const message = el('div', `message message-${tone}`, text);
    this.element.append(message);
    while (this.element.children.length > MAX_VISIBLE) this.element.firstElementChild?.remove();
    window.setTimeout(() => message.remove(), SHOW_FOR_MS);
  }

  clear(): void {
    this.element.replaceChildren();
  }
}
