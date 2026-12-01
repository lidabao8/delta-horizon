import type { FlightMark, FlightRecord, FlightSample } from '../app/flightLog';
import type { RecoveryPayout } from '../sim/world/events';
import { el, svg } from './dom';
import { situationName } from './eventMessages';
import { formatClock, formatDistance, formatFunds, formatMass, formatScience, formatSpeed } from './format';

/** What the report shows: the log's samples, marks and record. */
export interface FlightReportData {
  readonly samples: readonly FlightSample[];
  readonly marks: readonly FlightMark[];
  readonly record: FlightRecord;
  /** Lift-off, for the time axis ("T+"); the first sample when it is not known. */
  readonly launchedAtS: number | null;
  /** True when the log began after the flight was under way (a reload or a loaded save). */
  readonly partial: boolean;
  readonly startedAtS: number;
  /** Seconds since lift-off, or null if it never left the ground. */
  readonly flightTimeS: number | null;
  /** Game records this flight beat, in words (2026-12-01). */
  readonly recordsBroken?: readonly string[];
  /** An experiment result key in words ("Thermometer, landed on Lumen, Highlands"). */
  readonly experimentName?: (key: string) => string;
  /** A Science game: recovery pays no funds, so the report leaves them out. */
  readonly scienceMode?: boolean;
}

const GRAPH_WIDTH = 360;
const GRAPH_HEIGHT = 64;

/** Points for an SVG polyline: time across, the value up, both scaled to fill the box. */
export function graphPoints(
  samples: readonly FlightSample[],
  value: (sample: FlightSample) => number,
  fromS: number,
  toS: number,
  maxValue: number,
  width = GRAPH_WIDTH,
  height = GRAPH_HEIGHT,
): string {
  const spanS = Math.max(1e-9, toS - fromS);
  const top = maxValue > 0 ? maxValue : 1;
  return samples
    .map((sample) => {
      const x = ((sample.timeS - fromS) / spanS) * width;
      const y = height - (Math.max(0, value(sample)) / top) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

interface Series {
  readonly value: (sample: FlightSample) => number;
  readonly className: string;
  readonly name: string;
}

function graph(
  title: string,
  series: readonly Series[],
  format: (value: number) => string,
  samples: readonly FlightSample[],
  marks: readonly FlightMark[],
  fromS: number,
  toS: number,
): HTMLElement {
  const box = el('div', 'report-graph');
  const maxValue = Math.max(0, ...samples.flatMap((sample) => series.map((line) => line.value(sample))));
  const head = el('div', 'report-graph-head');
  // The label gives the first line's top (surface speed on the speed graph, as the record does); the scale fits every line.
  const firstTop = Math.max(0, ...samples.map((sample) => series[0]!.value(sample)));
  head.append(el('span', 'report-graph-title', title), el('span', 'report-graph-max', `top ${format(firstTop)}`));
  box.append(head);

  const chart = svg('svg', { viewBox: `0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`, class: 'report-chart', preserveAspectRatio: 'none', role: 'img' });
  chart.setAttribute('aria-label', `${title} against time`);
  const spanS = Math.max(1e-9, toS - fromS);
  for (const mark of marks) {
    const x = ((mark.timeS - fromS) / spanS) * GRAPH_WIDTH;
    // A thin line to see, and a wide invisible one to hover.
    const tick = svg('g', { class: 'report-mark' });
    const hover = svg('title');
    hover.textContent = `${formatClock(mark.timeS - fromS)}  ${mark.label}`;
    tick.append(
      hover,
      svg('line', { x1: x, y1: 0, x2: x, y2: GRAPH_HEIGHT, class: 'report-mark-line' }),
      svg('line', { x1: x, y1: 0, x2: x, y2: GRAPH_HEIGHT, class: 'report-mark-hit' }),
    );
    chart.append(tick);
  }
  for (const line of series) {
    chart.append(svg('polyline', { points: graphPoints(samples, line.value, fromS, toS, maxValue), class: `report-line ${line.className}` }));
  }
  box.append(chart);
  if (series.length > 1) {
    const legend = el('div', 'report-legend');
    for (const line of series) legend.append(el('span', `report-key ${line.className}`, line.name));
    box.append(legend);
  }
  return box;
}

/** The record as a small table: what the flight achieved. */
export function flightRecordTable(record: FlightRecord, flightTimeS: number | null, bodyName: (id: string) => string): HTMLElement {
  const table = el('table', 'summary-stats');
  const row = (label: string, value: string): void => {
    const tr = el('tr');
    tr.append(el('td', 'summary-label', label), el('td', 'summary-value', value));
    table.append(tr);
  };
  row('Flight time', flightTimeS === null ? 'Did not lift off' : formatClock(flightTimeS));
  row('Highest altitude', formatDistance(record.highestAltitudeM));
  row('Top speed', formatSpeed(record.topSpeedMS));
  row('Bodies reached', record.bodies.length > 0 ? [...new Set(record.bodies)].map(bodyName).join(', ') : '—');
  row('Landings', record.landings.length > 0 ? record.landings.map(bodyName).join(', ') : 'None');
  row('Δv used', formatSpeed(record.deltaVUsedMS));
  if (record.science !== null) row('Science', record.science > 0 ? formatScience(record.science) : 'None');
  const firsts =
    record.firsts.length === 0
      ? 'None'
      : record.firsts
          .map((first) => {
            const rewards = [first.funds ? formatFunds(first.funds) : '', first.science ? formatScience(first.science) : ''].filter(Boolean);
            return rewards.length > 0 ? `${first.name} (${rewards.join(', ')})` : first.name;
          })
          .join('; ');
  row('Firsts', firsts);
  return table;
}

/**
 * What is new in the game after this flight (2026-12-01): situations and experiment results recorded for the first time,
 * and records beaten. Empty when nothing is new.
 */
export function newThisFlight(data: Pick<FlightReportData, 'record' | 'recordsBroken' | 'experimentName'>, bodyName: (id: string) => string): HTMLElement | null {
  const items: string[] = [
    ...data.record.newSituations.map((situation) => `First record ${situationName(situation, bodyName)}`),
    ...data.record.newExperiments.map((key) => `First result: ${data.experimentName ? data.experimentName(key) : key}`),
    ...(data.recordsBroken ?? []),
  ];
  if (items.length === 0) return null;
  const box = el('div', 'report-new');
  box.append(el('div', 'report-heading', 'New this flight'));
  const list = el('ul', 'report-list');
  for (const item of items) list.append(el('li', undefined, item));
  box.append(list);
  return box;
}

/** What recovering the vessel paid, line by line (2026-12-01). */
export function recoveryTable(payout: RecoveryPayout, scienceMode: boolean): HTMLElement {
  const box = el('div', 'report-new');
  box.append(el('div', 'report-heading', 'Recovery'));
  const table = el('table', 'summary-stats');
  const row = (label: string, value: string): void => {
    const tr = el('tr');
    tr.append(el('td', 'summary-label', label), el('td', 'summary-value', value));
    table.append(tr);
  };
  if (!scienceMode) {
    row('Parts paid back', formatFunds(payout.partsFunds));
    if (payout.propellantFunds > 0.5) row('Propellant left', formatFunds(payout.propellantFunds));
    const where = payout.fromPadM === null ? '' : ` (${formatDistance(payout.fromPadM)} from the pad)`;
    row(`Landing near the pad${where}`, payout.nearPadFunds > 0.5 ? formatFunds(payout.nearPadFunds) : 'None: land closer for a bonus');
    row('Sponsorship', payout.sponsorshipFunds > 0.5 ? formatFunds(payout.sponsorshipFunds) : 'None');
    row('Total funds', formatFunds(payout.partsFunds + payout.propellantFunds + payout.nearPadFunds + payout.sponsorshipFunds));
  }
  row('Science from the places it went', payout.situationScience > 0 ? formatScience(payout.situationScience) : 'None new');
  row('Science from instruments', payout.experimentScience > 0 ? formatScience(payout.experimentScience) : 'None new');
  box.append(table);
  return box;
}

/**
 * The flight report: three small graphs against time (altitude, speed,
 * propellant) with the flight's messages as ticks (hover for their names),
 * and the record of what it achieved.
 */
export function flightReport(data: FlightReportData, bodyName: (id: string) => string): HTMLElement {
  const report = el('div', 'flight-report');
  const { samples, marks } = data;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const fromS = data.launchedAtS !== null && first && data.launchedAtS <= first.timeS ? data.launchedAtS : (first?.timeS ?? data.startedAtS);
  const toS = Math.max(fromS + 1, last?.timeS ?? fromS + 1, ...marks.map((mark) => mark.timeS));
  if (data.partial) {
    report.append(
      el('p', 'report-note', `This report starts at ${formatClock(data.startedAtS - (data.launchedAtS ?? data.startedAtS))} into the flight, when it was loaded: reports are not saved.`),
    );
  }
  if (samples.length >= 2) {
    report.append(
      graph('Altitude', [{ value: (sample) => sample.altitudeM, className: 'line-altitude', name: 'Altitude' }], formatDistance, samples, marks, fromS, toS),
      graph(
        'Speed',
        [
          { value: (sample) => sample.surfaceSpeedMS, className: 'line-surface', name: 'Surface' },
          { value: (sample) => sample.orbitalSpeedMS, className: 'line-orbit', name: 'Orbit' },
        ],
        formatSpeed,
        samples,
        marks,
        fromS,
        toS,
      ),
      graph('Propellant', [{ value: (sample) => sample.propellantKg, className: 'line-propellant', name: 'Propellant' }], formatMass, samples, marks, fromS, toS),
    );
    const axis = el('div', 'report-axis');
    axis.append(el('span', '', `T+ ${formatClock(fromS - fromS)}`), el('span', '', `T+ ${formatClock(toS - fromS)}`));
    report.append(axis);
  } else {
    report.append(el('p', 'report-note', 'Too short a flight for graphs.'));
  }
  report.append(flightRecordTable(data.record, data.flightTimeS, bodyName));
  const news = newThisFlight(data, bodyName);
  if (news) report.append(news);
  if (data.record.recovery) report.append(recoveryTable(data.record.recovery, data.scienceMode ?? false));
  return report;
}
