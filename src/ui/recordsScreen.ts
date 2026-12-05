import type { GameRecords } from '../sim/world/records';
import { el } from './dom';
import { formatClock, formatDistance, formatSpeed } from './format';

/** The rows of the Records screen (Milestone UX), in words. Pure, for testing. */
export function recordRows(records: GameRecords, bodyName: (id: string) => string): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  rows.push({ label: 'Farthest from Cradle', value: records.farthestFromHomeM > 0 ? formatDistance(records.farthestFromHomeM) : '—' });
  rows.push({ label: 'Longest flight', value: records.longestFlightS > 0 ? formatClock(records.longestFlightS) : '—' });
  for (const [id, metres] of Object.entries(records.highestM)) rows.push({ label: `Highest above ${bodyName(id)}`, value: formatDistance(metres) });
  for (const [id, speed] of Object.entries(records.fastestMS)) rows.push({ label: `Fastest around ${bodyName(id)}`, value: formatSpeed(speed) });
  for (const [id, count] of Object.entries(records.landings)) rows.push({ label: `Landings on ${bodyName(id)}`, value: String(count) });
  for (const [id, seconds] of Object.entries(records.fastestTripS ?? {})) rows.push({ label: `Fastest trip to ${bodyName(id)}`, value: formatClock(seconds) });
  return rows;
}

export function recordsElement(records: GameRecords, bodyName: (id: string) => string): HTMLElement {
  const list = el('div', 'records-list');
  for (const { label, value } of recordRows(records, bodyName)) {
    const row = el('div', 'body-panel-row');
    row.append(el('span', 'body-panel-label', label), el('span', 'body-panel-value', value));
    list.append(row);
  }
  return list;
}
