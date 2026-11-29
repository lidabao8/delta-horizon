import { el } from './dom';

/**
 * Themed tooltips (Milestone LF, A1.7). Any element with `data-tip` (or a
 * plain `title`, which is moved to `data-tip` so the browser's own tooltip
 * never shows) gets a small dark card near the pointer. Rich cards come from
 * `setRichTip`.
 */

const rich = new WeakMap<Element, () => HTMLElement>();

/** Gives an element a card built on demand (part stats in the builder, say). */
export function setRichTip(element: Element, build: () => HTMLElement): void {
  rich.set(element, build);
}

let installed = false;

export function installTooltips(root: HTMLElement = document.body): void {
  if (installed) return;
  installed = true;
  const card = el('div', 'tip');
  card.hidden = true;
  root.append(card);
  let current: Element | null = null;
  let timer = 0;

  const targetOf = (node: EventTarget | null): Element | null => {
    let element = node instanceof Element ? node : null;
    while (element) {
      if (element.hasAttribute('title')) {
        const title = element.getAttribute('title') ?? '';
        element.removeAttribute('title');
        if (title && !element.hasAttribute('data-tip')) element.setAttribute('data-tip', title);
      }
      if (element.hasAttribute('data-tip') || rich.has(element)) return element;
      element = element.parentElement;
    }
    return null;
  };

  const place = (x: number, y: number) => {
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const left = x + 14 + width > innerWidth ? x - 14 - width : x + 14;
    const top = y + 18 + height > innerHeight ? Math.max(4, y - 10 - height) : y + 18;
    card.style.left = `${Math.max(4, left)}px`;
    card.style.top = `${top}px`;
  };

  document.addEventListener('pointerover', (event) => {
    const target = targetOf(event.target);
    if (target === current) return;
    current = target;
    clearTimeout(timer);
    card.hidden = true;
    if (!target) return;
    timer = window.setTimeout(() => {
      if (current !== target || !target.isConnected) return;
      const build = rich.get(target);
      card.classList.toggle('tip-rich', Boolean(build));
      if (build) card.replaceChildren(build());
      else {
        card.replaceChildren();
        const text = target.getAttribute('data-tip') ?? '';
        const key = target.getAttribute('data-tip-key');
        card.append(el('span', 'tip-text', text));
        if (key) card.append(el('span', 'tip-key', key));
      }
      card.hidden = false;
      place(event.clientX, event.clientY);
    }, rich.has(target) ? 250 : 450);
  });
  document.addEventListener('pointermove', (event) => {
    if (!card.hidden) place(event.clientX, event.clientY);
  });
  document.addEventListener('pointerdown', () => {
    clearTimeout(timer);
    card.hidden = true;
  });
}
