/** Creates an element with a class and optional text. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** Creates an SVG element with attributes. */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/**
 * A text node that only touches the DOM when its content changes. Readouts
 * are rewritten every frame, and most frames most of them are unchanged.
 */
export class TextCell {
  private last = '';
  constructor(private readonly element: HTMLElement) {}

  set(text: string): void {
    if (text === this.last) return;
    this.last = text;
    this.element.textContent = text;
  }
}
