import { el } from './dom';

/**
 * A rolling-digit counter (Milestone LF, A1.6): white digits on black wheels.
 * Digits roll to their new value; other characters (commas, units, signs)
 * sit in plain cells.
 */
export class Odometer {
  readonly element: HTMLDivElement;
  private cells: HTMLElement[] = [];
  private last = '';

  constructor(className = '') {
    this.element = el('div', `odo ${className}`.trim());
  }

  set(text: string): void {
    if (text === this.last) return;
    if (text.length !== this.last.length || !sameShape(text, this.last)) this.rebuild(text);
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i]!;
      const cell = this.cells[i]!;
      if (isDigit(ch)) {
        const wheel = cell.firstElementChild as HTMLElement;
        wheel.style.transform = `translateY(${-Number(ch) * 10}%)`;
      } else if (cell.textContent !== ch) {
        cell.textContent = ch;
      }
    }
    this.last = text;
  }

  private rebuild(text: string): void {
    this.cells = [];
    this.element.replaceChildren();
    for (const ch of text) {
      if (isDigit(ch)) {
        const cell = el('span', 'odo-digit');
        const wheel = el('span', 'odo-wheel', '0\n1\n2\n3\n4\n5\n6\n7\n8\n9');
        cell.append(wheel);
        this.cells.push(cell);
        this.element.append(cell);
      } else {
        const cell = el('span', 'odo-sep', ch);
        this.cells.push(cell);
        this.element.append(cell);
      }
    }
  }
}

const isDigit = (ch: string): boolean => ch >= '0' && ch <= '9';

function sameShape(a: string, b: string): boolean {
  for (let i = 0; i < a.length; i += 1) if (isDigit(a[i]!) !== isDigit(b[i]!)) return false;
  return true;
}

/** Pads a whole number with zeros to `width` digits ("008685"). */
export const padDigits = (value: number, width: number): string =>
  Math.max(0, Math.floor(value)).toString().padStart(width, '0');
