import { el } from './dom';
import { formatClock, formatDistance, formatSpeed } from './format';

/** Figures collected over a flight, shown when it ends. */
export interface FlightStats {
  /** Seconds since lift-off, or null if it never left the ground. */
  readonly flightTimeS: number | null;
  readonly highestAltitudeM: number;
  /** Fastest speed over the ground. */
  readonly topSpeedMS: number;
}

/** A small table of a flight's figures for the summary panel. */
export function flightStatsTable(stats: FlightStats): HTMLElement {
  const table = el('table', 'summary-stats');
  const row = (label: string, value: string): void => {
    const tr = el('tr');
    tr.append(el('td', 'summary-label', label), el('td', 'summary-value', value));
    table.append(tr);
  };
  row('Flight time', stats.flightTimeS === null ? 'Did not lift off' : formatClock(stats.flightTimeS));
  row('Highest altitude', formatDistance(stats.highestAltitudeM));
  row('Top speed', formatSpeed(stats.topSpeedMS));
  return table;
}
