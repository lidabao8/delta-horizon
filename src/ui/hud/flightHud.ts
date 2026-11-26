import type { FlightReadouts } from '../../sim/world/readouts';
import type { StageContents } from '../../sim/vessel/staging';
import { TextCell, el } from '../dom';
import { guideTarget } from '../guide';
import {
  formatClock,
  formatDistance,
  formatGameDate,
  formatMass,
  formatMissionTime,
  formatPercent,
  formatSpeed,
} from '../format';
import { AttitudeIndicator } from './attitudeIndicator';
import { SasMenu } from './sasMenu';
import { AtmosphereBar, type AtmosphereBarInput } from './atmosphereBar';
import { WarpIndicator, type WarpIndicatorInput } from './warpIndicator';
import { SAS_MODES, type SasMode } from '../../sim/flight/sas';
import type { Command } from '../../sim/world/commands';
import type { PlanningReadouts } from '../../sim/world/flightPlanning';
import type { TargetReadouts } from '../../sim/world/target';
import { brakingText, descentLinesShown, impactText } from './planningLines';

export interface HudState {
  /** Null when there is no vessel to report on. */
  readonly readouts: FlightReadouts | null;
  /** Δv left, time to impact and braking start for the flown vessel; null with none. */
  readonly planning?: PlanningReadouts | null;
  readonly gameTimeS: number;
  readonly dayLengthS: number;
  /** The warp level, the levels there are, and a refusal to show. */
  readonly warp: WarpIndicatorInput;
  /** The key bound to deploying the legs, for the warning. */
  readonly legsKey?: string;
  /** The SAS modes this game allows (in a career, those researched); every mode when left out. */
  readonly sasModes?: readonly SasMode[];
  /** The research that unlocks each SAS mode needing one, by name. */
  readonly sasUnlocks?: Partial<Record<SasMode, string>>;
  /** The key that cycles SAS, for the menu's tooltips. */
  readonly sasKey?: string;
  /** The flown vessel's target, or null or left out with none. */
  readonly target?: TargetReadouts | null;
  /** The key that chooses the next target, for the strip's tooltip. */
  readonly targetKey?: string;
  /** The air around the flown vessel's body, for the atmosphere bar; null or left out without air. */
  readonly atmosphere?: AtmosphereBarInput | null;
}

/** The legs' state in a word, or the warning when they are stowed close above the ground on the way down. */
export function legsText(readouts: Pick<FlightReadouts, 'legs' | 'legsWarning'>, legsKey = 'G'): { text: string; warning: boolean } {
  if (readouts.legsWarning) return { text: `Stowed! Press ${legsKey}`, warning: true };
  switch (readouts.legs) {
    case 'out':
      return { text: 'Out', warning: false };
    case 'moving':
      return { text: 'Moving', warning: false };
    default:
      return { text: 'Stowed', warning: false };
  }
}

/** What the next press of the stage key does, in words: "Drop 2 boosters", "Drop stage, light engine". */
export function nextStageText(contents: StageContents | null): string {
  if (!contents) return 'Nothing left';
  const plural = (count: number, one: string, many: string) => (count === 1 ? one : `${count} ${many}`);
  const actions: string[] = [];
  if (contents.radialDecouplers > 0) actions.push(`drop ${plural(contents.radialDecouplers, 'booster', 'boosters')}`);
  if (contents.decouplers > 0) actions.push(`drop ${plural(contents.decouplers, 'stage', 'stages')}`);
  if (contents.engines > 0) actions.push(`light ${plural(contents.engines, 'engine', 'engines')}`);
  if (contents.parachutes > 0) actions.push('arm parachute');
  if (contents.clamps) actions.push('release clamps');
  if (contents.shields) actions.push('inflate shield');
  const text = actions.join(', ') || 'nothing';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** An apoapsis or periapsis: its altitude and how long until the vessel is there. */
export function apsisText(altitudeM: number | null, timeToS: number | null): string {
  if (altitudeM === null) return '—';
  return timeToS === null ? formatDistance(altitudeM) : `${formatDistance(altitudeM)} · ${formatClock(timeToS)}`;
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

/** The parachute's state in a few words; when armed, why it has not opened yet. */
function parachuteText(readouts: FlightReadouts): string {
  const drogue = readouts.drogueOut ? ' · drogue out' : '';
  switch (readouts.parachute) {
    case 'stowed':
      return 'Packed';
    case 'armed':
      switch (readouts.parachuteWait) {
        case null:
          return `Armed${drogue}`;
        default:
          return `Armed · ${readouts.parachuteWait}${drogue}`;
      }
    case 'deployed':
      return `${readouts.parachuteOpenFraction < 1 ? `Opening ${formatPercent(readouts.parachuteOpenFraction)}` : 'Open'}${drogue}`;
    case 'destroyed':
      return 'Torn off';
  }
}

/** The closing rate in words: "Closing 1.2 m/s", "Parting 0.4 m/s", "Steady". */
export function closingText(closingRateMS: number): string {
  if (Math.abs(closingRateMS) < 0.05) return 'Steady';
  return `${closingRateMS > 0 ? 'Closing' : 'Parting'} ${formatSpeed(Math.abs(closingRateMS))}`;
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
  private readonly apoapsis = readout('Apoapsis');
  private readonly periapsis = readout('Periapsis');
  private readonly attitude = new AttitudeIndicator();
  private readonly reference: TextCell;
  private readonly throttle = gauge('Throttle');
  private readonly propellant = gauge('Propellant');
  private readonly stageDeltaV = readout('Stage Δv');
  private readonly totalDeltaV = readout('Total Δv');
  private readonly impact = readout('Impact in');
  private readonly braking = readout('Brake in');
  private readonly sasMenu: SasMenu;
  private readonly atmosphereBar = new AtmosphereBar();
  private readonly airflow = readout('Mach · Q');
  private readonly heat = readout('Heat');
  private maxQPa = 0;
  private lastMissionS = -1;
  private readonly parachute = readout('Parachute');
  private readonly legs = readout('Legs');
  private readonly nextStage = readout('Next stage');
  private readonly nodePanel = el('div', 'hud-panel hud-node');
  private readonly nodeDeltaV = readout('Node Δv');
  private readonly nodeTime = readout('Node in');
  private readonly nodeBurn = readout('Burn');
  private readonly nodeStart = readout('Start burn in');
  private readonly warp: WarpIndicator;
  private readonly targetPanel = el('div', 'hud-panel hud-node hud-target');
  private readonly targetName = readout('Target');
  private readonly targetDistance = readout('Distance');
  private readonly targetSpeed = readout('Relative speed');
  private readonly targetClosing = readout('Along the line');

  /** `onCommand` receives the commands the HUD's own controls send (the SAS menu). */
  constructor(onCommand: (command: Command) => void = () => {}) {
    this.sasMenu = new SasMenu(onCommand);
    this.warp = new WarpIndicator(onCommand);
    const clock = el('div', 'hud-panel hud-clock');
    const date = el('div', 'hud-date');
    const mission = el('div', 'hud-mission');
    const body = el('div', 'hud-body');
    clock.append(date, mission, body, this.warp.element);
    this.date = new TextCell(date);
    this.missionTime = new TextCell(mission);
    this.body = new TextCell(body);

    const left = el('div', 'hud-panel hud-column');
    left.append(
      this.altitude.row,
      this.vertical.row,
      this.horizontal.row,
      this.apoapsis.row,
      this.periapsis.row,
      this.mass.row,
      this.impact.row,
      this.braking.row,
    );
    this.impact.row.hidden = true;
    this.braking.row.hidden = true;

    guideTarget(this.altitude.row, 'altitude');
    guideTarget(this.vertical.row, 'vertical');
    guideTarget(this.horizontal.row, 'horizontal');
    guideTarget(this.apoapsis.row, 'apoapsis');
    guideTarget(this.periapsis.row, 'periapsis');
    guideTarget(this.throttle.row, 'throttle');
    guideTarget(this.propellant.row, 'propellant');
    guideTarget(this.sasMenu.element, 'sas');
    guideTarget(this.warp.element, 'warp');

    const centre = guideTarget(el('div', 'hud-panel hud-attitude'), 'attitude');
    const reference = el('div', 'hud-reference');
    const dialRow = el('div', 'hud-dial-row');
    dialRow.append(this.sasMenu.element, this.attitude.element);
    centre.append(dialRow, this.atmosphereBar.element, reference);
    this.reference = new TextCell(reference);

    const right = el('div', 'hud-panel hud-column');
    right.append(this.throttle.row, this.propellant.row, this.stageDeltaV.row, this.totalDeltaV.row, this.nextStage.row, this.airflow.row, this.heat.row, this.parachute.row, this.legs.row);
    this.airflow.row.hidden = true;
    this.heat.row.hidden = true;
    guideTarget(this.parachute.row, 'parachute');
    guideTarget(this.stageDeltaV.row, 'deltaV');
    guideTarget(this.braking.row, 'braking');
    this.nextStage.row.classList.add('readout-wrap');
    this.legs.row.hidden = true;

    const cluster = el('div', 'hud-cluster');
    cluster.append(left, centre, right);
    this.nodePanel.append(this.nodeDeltaV.row, this.nodeTime.row, this.nodeBurn.row, this.nodeStart.row);
    this.nodePanel.hidden = true;
    // The node panel sits in one column with the cluster, so it stays just above it whatever the cluster's height.
    const bottom = el('div', 'hud-bottom');
    this.targetPanel.append(this.targetName.row, this.targetDistance.row, this.targetSpeed.row, this.targetClosing.row);
    this.targetPanel.hidden = true;
    guideTarget(this.targetPanel, 'target');
    bottom.append(this.targetPanel, this.nodePanel, cluster);
    this.element.append(clock, bottom);
  }

  update(state: HudState): void {
    this.date.set(formatGameDate(state.gameTimeS, state.dayLengthS));
    this.warp.update(state.warp);

    const readouts = state.readouts;
    this.nodePanel.hidden = !readouts?.node;
    if (readouts?.node) {
      const node = readouts.node;
      this.nodeDeltaV.value.set(formatSpeed(node.deltaVMS));
      this.nodeTime.value.set(node.timeToNodeS >= 0 ? formatClock(node.timeToNodeS) : `${formatClock(-node.timeToNodeS)} ago`);
      this.nodeBurn.value.set(node.burnTimeS === null ? 'No engine' : formatClock(node.burnTimeS));
      this.nodeStart.value.set(
        node.startInS === null ? '—' : node.startInS > 0 ? formatClock(node.startInS) : 'Now',
      );
    }
    const target = readouts ? (state.target ?? null) : null;
    this.targetPanel.hidden = target === null;
    if (target) {
      this.targetName.value.set(target.name);
      this.targetDistance.value.set(formatDistance(target.distanceM));
      this.targetSpeed.value.set(formatSpeed(target.relativeSpeedMS));
      this.targetClosing.value.set(closingText(target.closingRateMS));
      this.targetPanel.title = `${target.kind === 'body' ? 'Distance is to the surface. ' : ''}${state.targetKey ? `${state.targetKey} chooses the next target.` : ''}`;
    }
    if (!readouts) {
      this.missionTime.set('No vessel');
      this.body.set('');
      for (const cell of [this.altitude, this.vertical, this.horizontal, this.mass, this.nextStage, this.apoapsis, this.periapsis, this.stageDeltaV, this.totalDeltaV]) {
        cell.value.set('—');
      }
      this.reference.set('');
      this.legs.row.hidden = true;
      this.airflow.row.hidden = true;
      this.heat.row.hidden = true;
      this.impact.row.hidden = true;
      this.braking.row.hidden = true;
      this.attitude.update(0, null);
      this.sasMenu.update({ current: 'off', allowed: [], hasNode: false, unlocks: {} });
      this.atmosphereBar.update(0, null);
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
    this.apoapsis.value.set(apsisText(readouts.apoapsisAltitudeM, readouts.timeToApoapsisS));
    this.periapsis.value.set(apsisText(readouts.periapsisAltitudeM, readouts.timeToPeriapsisS));

    this.updatePlanning(readouts, state.planning ?? null);
    this.sasMenu.update({
      current: readouts.sasMode,
      allowed: state.sasModes ?? SAS_MODES,
      hasNode: readouts.node !== null,
      hasTarget: (state.target ?? null) !== null,
      unlocks: state.sasUnlocks ?? {},
      ...(state.sasKey ? { key: state.sasKey } : {}),
    });
    this.nextStage.value.set(nextStageText(readouts.nextStage));
    // Mach and dynamic pressure (Q) in the air, with the highest Q so far this flight; the heat of the hottest part against its limit.
    const mission = readouts.missionTimeS ?? 0;
    if (mission < this.lastMissionS || readouts.missionTimeS === null) this.maxQPa = 0;
    this.lastMissionS = mission;
    this.maxQPa = Math.max(this.maxQPa, readouts.dynamicPressurePa);
    this.airflow.row.hidden = readouts.airDensityKgM3 <= 0 && this.maxQPa <= 0;
    this.airflow.value.set(
      `${readouts.machNumber === null ? '—' : readouts.machNumber.toFixed(2)} · ${(readouts.dynamicPressurePa / 1000).toFixed(1)} kPa (max ${(this.maxQPa / 1000).toFixed(1)})`,
    );
    this.heat.row.hidden = readouts.heatFraction < 0.02 && !readouts.plasmaBlackout && readouts.shieldLeft === null;
    this.heat.value.set(
      `${readouts.plasmaBlackout ? 'PLASMA BLACKOUT · ' : ''}${Math.round(readouts.heatFraction * 100)}% of limit${readouts.hottestPartName ? ` (${readouts.hottestPartName})` : ''}${readouts.shieldLeft !== null ? ` · shield ${Math.round(readouts.shieldLeft * 100)}% left` : ''}`,
    );
    this.heat.row.classList.toggle('readout-warning', readouts.heatFraction >= 0.8);
    this.parachute.row.hidden = !readouts.hasParachute;
    this.parachute.value.set(parachuteText(readouts));
    this.legs.row.hidden = readouts.legs === null;
    if (readouts.legs !== null) {
      const legs = legsText(readouts, state.legsKey);
      this.legs.value.set(legs.text);
      if (this.legs.row.classList.contains('readout-warning') !== legs.warning) this.legs.row.classList.toggle('readout-warning', legs.warning);
    }
    this.attitude.update(
      readouts.noseFromVerticalRad,
      readouts.progradeFromVerticalRad,
      readouts.node?.directionFromVerticalRad ?? null,
      target?.directionFromVerticalRad ?? null,
    );
    this.atmosphereBar.update(readouts.altitudeM, state.atmosphere ?? null);
    this.reference.set(
      `${readouts.velocityReference === 'orbit' ? 'Orbit' : 'Surface'}  ${formatSpeed(readouts.referenceSpeedMS)}`,
    );

    setGauge(this.throttle, readouts.throttle, formatPercent(readouts.throttle));
    const capacity = readouts.stagePropellantCapacityKg;
    setGauge(
      this.propellant,
      capacity > 0 ? readouts.stagePropellantKg / capacity : 0,
      capacity > 0 ? formatMass(readouts.stagePropellantKg) : 'None',
    );
  }

  /** Δv left, and on the way down the time to impact and the latest braking start. */
  private updatePlanning(readouts: FlightReadouts, planning: PlanningReadouts | null): void {
    if (!planning) {
      this.stageDeltaV.value.set('—');
      this.totalDeltaV.value.set('—');
      this.impact.row.hidden = true;
      this.braking.row.hidden = true;
      return;
    }
    const { deltaV } = planning;
    // Docked vessels have no figure: the engineer's computation reads one design at a time.
    this.stageDeltaV.value.set(deltaV ? formatSpeed(deltaV.stageHereMS) : '— docked');
    this.totalDeltaV.value.set(deltaV ? formatSpeed(deltaV.totalHereMS) : '— docked');
    this.stageDeltaV.row.title = deltaV ? `In vacuum: ${formatSpeed(deltaV.stageVacuumMS)}` : 'Not worked out while docked';
    this.totalDeltaV.row.title = deltaV ? `In vacuum: ${formatSpeed(deltaV.totalVacuumMS)}` : 'Not worked out while docked';

    const shown = descentLinesShown(readouts, planning.impact);
    this.impact.row.hidden = !shown;
    this.braking.row.hidden = !shown;
    if (!shown || !planning.impact) return;
    this.impact.value.set(impactText(planning.impact));
    this.impact.row.title = planning.impact.exact ? '' : 'Drag is ignored, so this is only roughly when';
    const braking = brakingText(planning.braking, planning.sideways);
    this.braking.value.set(braking.text);
    this.braking.row.title = 'The last moment a full-thrust burn straight up still stops you at the ground (assumes a vertical fall)';
    if (this.braking.row.classList.contains('readout-warning') !== braking.warning) this.braking.row.classList.toggle('readout-warning', braking.warning);
  }
}
