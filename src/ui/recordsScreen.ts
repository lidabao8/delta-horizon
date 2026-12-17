import { formatAntimatter } from '../sim/math/antimatter';
import { ANTIMATTER_MARKS, type AntimatterMark, type GameRecords } from '../sim/world/records';
import { el } from './dom';
import { formatClock, formatDistance, formatSpeed } from './format';

/** The rows of the Records screen (Milestone UX), in words. Pure, for testing. */
export function recordRows(records: GameRecords, bodyName: (id: string) => string, dateOf: (timeS: number) => string = formatClock): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  rows.push({ label: 'Farthest from Cradle', value: records.farthestFromHomeM > 0 ? formatDistance(records.farthestFromHomeM) : '—' });
  rows.push({ label: 'Longest flight', value: records.longestFlightS > 0 ? formatClock(records.longestFlightS) : '—' });
  for (const [id, metres] of Object.entries(records.highestM)) rows.push({ label: `Highest above ${bodyName(id)}`, value: formatDistance(metres) });
  for (const [id, speed] of Object.entries(records.fastestMS)) rows.push({ label: `Fastest around ${bodyName(id)}`, value: formatSpeed(speed) });
  for (const [id, count] of Object.entries(records.landings)) rows.push({ label: `Landings on ${bodyName(id)}`, value: String(count) });
  for (const [id, seconds] of Object.entries(records.fastestTripS ?? {})) rows.push({ label: `Fastest trip to ${bodyName(id)}`, value: formatClock(seconds) });
  // Milestone A: antimatter made, its firsts, and the first trip to another star (only once there is something to show).
  if ((records.antimatterMadeKg ?? 0) > 0) rows.push({ label: 'Antimatter made', value: formatAntimatter(records.antimatterMadeKg!) });
  const words: Readonly<Record<AntimatterMark, string>> = { ng: 'nanogram', g: 'gram', t: 'ton' };
  for (const mark of Object.keys(ANTIMATTER_MARKS) as AntimatterMark[]) {
    const atS = records.firstAntimatterS?.[mark];
    if (atS !== undefined) rows.push({ label: `First ${words[mark]} of antimatter`, value: dateOf(atS) });
  }
  const trip = records.firstStarTrip;
  if (trip) rows.push({ label: `First trip to ${bodyName(trip.starId)}`, value: `${formatClock(trip.shipS)} ship, ${formatClock(trip.homeS)} home` });
  // Milestone T.
  const visits: readonly [keyof GameRecords & ('firstTwins' | 'firstLantern' | 'firstMaw'), string][] = [['firstTwins', 'the Twins'], ['firstLantern', 'Lantern'], ['firstMaw', 'the Maw']];
  for (const [key, name] of visits) {
    const visit = records[key];
    if (visit) rows.push({ label: `First visit to ${name}`, value: `${formatClock(visit.shipS)} ship, ${formatClock(visit.homeS)} home` });
  }
  if (records.closestMawRatio !== undefined) rows.push({ label: 'Closest to the Maw', value: `${records.closestMawRatio.toFixed(3)} horizon radii` });
  if ((records.largestClockGapS ?? 0) > 0) rows.push({ label: 'Largest clock gap', value: `${formatClock(records.largestClockGapS!)} behind home` });
  return rows;
}

export function recordsElement(records: GameRecords, bodyName: (id: string) => string, dateOf?: (timeS: number) => string): HTMLElement {
  const list = el('div', 'records-list');
  for (const { label, value } of recordRows(records, bodyName, dateOf)) {
    const row = el('div', 'body-panel-row');
    row.append(el('span', 'body-panel-label', label), el('span', 'body-panel-value', value));
    list.append(row);
  }
  return list;
}
