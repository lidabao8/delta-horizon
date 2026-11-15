import type { TransferRefusal, TransferWindow } from '../sim/orbit/transfer';
import { el, TextCell } from './dom';
import { formatClock, formatSpeed } from './format';

/** Why the helper cannot offer a window, in words. Every reason has its own. */
export function transferRefusalText(reason: TransferRefusal): string {
  switch (reason) {
    case 'notAroundParent':
      return 'Only from an orbit around Cradle';
    case 'notClosed':
      return 'Only from a closed orbit';
    case 'eccentric':
      return 'Only from a roughly circular orbit';
    case 'wrongWay':
      return 'Only from an orbit going round the same way as Lumen';
  }
}

/** The helper's line: "Window in 00:12:34 · 865.2 m/s", or why there is none. */
export function transferText(window: TransferWindow, nowS: number): string {
  return window.kind === 'refused'
    ? transferRefusalText(window.reason)
    : `Window in ${formatClock(window.burnAtS - nowS)} · ${formatSpeed(window.progradeMS)}`;
}

/** The Lumen transfer helper on the map: the next window, and a button that places the node for it. */
export class TransferPanel {
  readonly element = el('div', 'transfer-panel');
  private readonly line: TextCell;
  private readonly button: HTMLButtonElement;

  constructor(onPlace: () => void) {
    this.element.hidden = true;
    const line = el('div', 'transfer-line', '');
    this.line = new TextCell(line);
    this.button = el('button', 'node-button transfer-place', 'Place node for Lumen');
    this.button.type = 'button';
    this.button.tabIndex = -1;
    this.button.addEventListener('mousedown', (event) => event.preventDefault());
    this.button.addEventListener('click', () => onPlace());
    this.element.append(el('div', 'node-title', 'Lumen transfer'), line, this.button);
  }

  /** Shows the window (or why there is none); null hides the panel. `lockedBy` names the research the button needs. */
  update(window: TransferWindow | null, nowS: number, lockedBy: string | null): void {
    this.element.hidden = window === null;
    if (!window) return;
    this.line.set(transferText(window, nowS));
    this.button.disabled = window.kind !== 'window' || lockedBy !== null;
    this.button.title = lockedBy ? `Placing nodes needs the ${lockedBy} research` : 'Set the maneuver node at the window, with its prograde burn';
  }
}
