import type { FlightReadouts } from '../../sim/world/readouts';
import { TextCell, el } from '../dom';
import {
  formatDistance,
  formatGameDate,
  formatMass,
  formatMissionTime,
  formatPercent,
  formatSpeed,
} from '../format';
import { AttitudeIndicator } from './attitudeIndicator';

/** Above this altitude the attitude markers follow orbital velocity instead of surface velocity. */
const ORBIT_REFERENCE_ABOVE_M = 30_000;

export interface HudState {
  /** Null when there is no vessel to report on. */
  readonly readouts: FlightReadouts | null;
  readonly gameTimeS: number;
  readonly dayLengthS: number;
  readonly sasLabel: string;
  readonly warpLabel: string;
}

interface Readout {
  readonly row: HTMLElement;
  readonly value: TextCell;
}

function readout(label: string): Readout {
  const row = el('div', 'readout');
  row.append(el('span', 'readout-label', label));
  const value = el('span', 'readout-value', '—');
  row.append(value);
  return { row, value: new TextCell(value) };
}

interface Gauge {
  readonly row: HTMLElement;
  readonly value: TextCell;
  readonly fill: HTMLElement;
  lastFraction: number;
}

function gauge(label: string): Gauge {
  const row = el('div', 'gauge');
  const head = el('div', 'gauge-head');
  head.append(el('span', 'readout-label', label));
  const value = el('span', 'readout-value', '—');
  head.append(value);
  const track = el('div', 'gauge-track');
  const fill = el('div', 'gauge-fill');
  track.append(fill);
  row.append(head, track);
  return { row, value: new TextCell(value), fill, lastFraction: -1 };
}

function setGauge(target: Gauge, fraction: number, text: string): void {
  target.value.set(text);
  const clamped = Math.min(1, Math.max(0, fraction));
  if (Math.abs(clamped - target.lastFraction) < 0.001) return;
  target.lastFraction = clamped;
  target.fill.style.transform = `scaleX(${clamped})`;
}

/** The flight HUD: clock, flight readouts, attitude indicator and engine gauges. */
export class FlightHud {
  readonly element = el('div', 'hud');

  private readonly date: TextCell;
  private readonly missionTime: TextCell;
  private readonly body: TextCell;
  private readonly altitude = readout('Altitude');
  private readonly vertical = readout('Vertical');
  private readonly horizontal = readout('Horizontal');
  private readonly mass = readout('Mass');
  private readonly attitude = new AttitudeIndicator();
  private readonly reference: TextCell;
  private readonly throttle = gauge('Throttle');
  private readonly propellant = gauge('Propellant');
  private readonly sas = readout('SAS');
  private readonly warp = readout('Warp');

  constructor() {
    const clock = el('div', 'hud-panel hud-clock');
    const date = el('div', 'hud-date');
    const mission = el('div', 'hud-mission');
    const body = el('div', 'hud-body');
    clock.append(date, mission, body);
    this.date = new TextCell(date);
    this.missionTime = new TextCell(mission);
    this.body = new TextCell(body);

    const left = el('div', 'hud-panel hud-column');
    left.append(this.altitude.row, this.vertical.row, this.horizontal.row, this.mass.row);

    const centre = el('div', 'hud-panel hud-attitude');
    const reference = el('div', 'hud-reference');
    centre.append(this.attitude.element, reference);
    this.reference = new TextCell(reference);

    const right = el('div', 'hud-panel hud-column');
    right.append(this.throttle.row, this.propellant.row, this.sas.row, this.warp.row);

    const cluster = el('div', 'hud-cluster');
    cluster.append(left, centre, right);
    this.element.append(clock, cluster);
  }

  update(state: HudState): void {
    this.date.set(formatGameDate(state.gameTimeS, state.dayLengthS));
    this.sas.value.set(state.sasLabel);
    this.warp.value.set(state.warpLabel);

    const readouts = state.readouts;
    if (!readouts) {
      this.missionTime.set('No vessel');
      this.body.set('');
      for (const cell of [this.altitude, this.vertical, this.horizontal, this.mass]) cell.value.set('—');
      this.reference.set('');
      this.attitude.update(0, null);
      setGauge(this.throttle, 0, '—');
      setGauge(this.propellant, 0, '—');
      return;
    }

    this.missionTime.set(formatMissionTime(readouts.missionTimeS));
    this.body.set(readouts.landed ? `Landed on ${readouts.bodyName}` : readouts.bodyName);
    this.altitude.value.set(formatDistance(readouts.altitudeM));
    this.vertical.value.set(formatSpeed(readouts.verticalSpeedMS));
    this.horizontal.value.set(formatSpeed(readouts.horizontalSpeedMS));
    this.mass.value.set(formatMass(readouts.massKg));

    const orbital = readouts.altitudeM > ORBIT_REFERENCE_ABOVE_M;
    this.attitude.update(
      readouts.noseFromVerticalRad,
      orbital ? readouts.orbitalProgradeFromVerticalRad : readouts.surfaceProgradeFromVerticalRad,
    );
    this.reference.set(
      orbital
        ? `Orbit  ${formatSpeed(readouts.orbitalSpeedMS)}`
        : `Surface  ${formatSpeed(readouts.surfaceSpeedMS)}`,
    );

    setGauge(this.throttle, readouts.throttle, formatPercent(readouts.throttle));
    const capacity = readouts.stagePropellantCapacityKg;
    setGauge(
      this.propellant,
      capacity > 0 ? readouts.stagePropellantKg / capacity : 0,
      capacity > 0 ? formatMass(readouts.stagePropellantKg) : 'None',
    );
  }
}
