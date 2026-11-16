import type { UpcomingEvent } from '../sim/world/upcoming';
import { el } from './dom';
import { formatClock, formatDistance } from './format';

/**
 * The list of upcoming events (Milestone 7 step A8), on the map in flight
 * and in the tracking station. Each row may offer "Warp to".
 */

/** One row: an upcoming event, or the flown vessel's closest approach to its target. */
export type UpcomingRow =
  | (UpcomingEvent & { readonly vesselName: string; readonly canWarp: boolean })
  | {
      readonly kind: 'closest';
      readonly vesselId: string;
      readonly vesselName: string;
      readonly atS: number;
      readonly distanceM: number;
      readonly canWarp: boolean;
    };

/** What happens, in words: "enters Lumen's sphere", "closest to target, 1.20 km". */
export function upcomingWhat(row: UpcomingRow, bodyName: (id: string) => string): string {
  switch (row.kind) {
    case 'soiEntry':
      return `enters ${bodyName(row.bodyId)}'s sphere`;
    case 'soiExit':
      return `leaves for ${bodyName(row.bodyId)}'s sphere`;
    case 'atmosphereEntry':
      return `enters ${bodyName(row.bodyId)}'s air`;
    case 'impact':
      return `reaches the ground on ${bodyName(row.bodyId)}`;
    case 'burn':
      return 'starts its burn';
    case 'closest':
      return `closest to target, ${formatDistance(row.distanceM)}`;
  }
}

/** A button that keeps keyboard focus where it was, so Space still stages. */
function button(label: string, title: string, onClick: () => void): HTMLButtonElement {
  const element = el('button', 'node-button upcoming-warp', label);
  element.type = 'button';
  element.tabIndex = -1;
  element.title = title;
  element.addEventListener('mousedown', (event) => event.preventDefault());
  element.addEventListener('click', onClick);
  return element;
}

/** The list. `onWarp` is called with the row whose "Warp to" was clicked. */
export class UpcomingPanel {
  readonly element: HTMLElement;
  private readonly list = el('div', 'upcoming-list');
  private lastKey = '';

  constructor(
    private readonly onWarp: (row: UpcomingRow) => void,
    className = 'node-panel upcoming-panel',
    private readonly limit = 6,
  ) {
    this.element = el('div', className);
    this.element.append(el('div', 'node-title', 'Upcoming events'), this.list);
  }

  /** Shows the rows (soonest first, at most `limit`); null hides the panel. */
  update(rows: readonly UpcomingRow[] | null, nowS: number, bodyName: (id: string) => string): void {
    this.element.hidden = rows === null;
    if (!rows) return;
    const shown = rows.slice(0, this.limit);
    // Redrawn when the rows or the whole seconds change, not every frame.
    const key = JSON.stringify(shown.map((row) => [row.vesselId, row.kind, Math.floor(row.atS - nowS), row.canWarp]));
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (shown.length === 0) {
      this.list.replaceChildren(el('div', 'upcoming-empty', 'Nothing ahead: every flight coasts on a closed orbit.'));
      return;
    }
    this.list.replaceChildren(
      ...shown.map((row) => {
        const item = el('div', 'upcoming-item');
        const text = el('div', 'upcoming-text');
        text.append(el('div', 'upcoming-when', `in ${formatClock(Math.max(0, row.atS - nowS))}`), el('div', 'upcoming-what', `${row.vesselName}: ${upcomingWhat(row, bodyName)}`));
        item.append(text);
        if (row.canWarp) item.append(button('Warp to', 'Warp until just before this', () => this.onWarp(row)));
        return item;
      }),
    );
  }
}
