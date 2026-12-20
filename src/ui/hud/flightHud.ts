import type { FlightReadouts } from '../../sim/world/readouts';
import { LIGHT_YEAR_M, SPEED_OF_LIGHT_MS } from '../../sim/math/units';
import { gammaOf } from '../../sim/math/relativity';
import type { InterstellarReadouts, RelativityReadouts } from '../../sim/world/interstellarReadouts';
import type { StageContents } from '../../sim/vessel/staging';
import { TextCell, el, svg } from '../dom';
import { GameWindow, draggableByTitle } from '../window';
import { icon } from '../icons';
import { Odometer } from '../odometer';
import { ValueBar } from '../controls';
import { StagingStack, type StackGroup } from './stagingStack';
import { CrewPanel, type CrewCard } from './crewPanel';
import { guideTarget } from '../guide';
import {
  formatClock,
  formatDistance,
  formatGameDate,
  formatMass,
  formatMissionTime,
  formatPercent,
  formatSpan,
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
  /** Milestone N: between the stars, what replaces altitude, apoapsis and periapsis; null or left out elsewhere. */
  readonly interstellar?: InterstellarReadouts | null;
  /** Milestone R: the ship's and home clocks, γ and the distance seen from the ship; null or left out below 1% of c. */
  readonly relativity?: RelativityReadouts | null;
  /** 2026-12-19: true before Relativistic navigation is researched (Science and Career): the ship clock, home clock and rate are hidden. */
  readonly shipClockLocked?: boolean;
  /** The key that chooses the next target, for the strip's tooltip. */
  readonly targetKey?: string;
  /** The air around the flown vessel's body, for the atmosphere bar; null or left out without air. */
  readonly atmosphere?: AtmosphereBarInput | null;
  /** The staging stack's groups (Milestone LF); null or left out: none shown. */
  readonly stack?: readonly StackGroup[] | null;
  /** The Resources window's lines. */
  readonly resources?: readonly ResourceLine[];
  /** The player's inputs, for the input bars: turn −1–1, RCS along and across −1–1. */
  readonly inputs?: { readonly steer: number; readonly along: number; readonly across: number };
  /** Whether the flown vessel has RCS thrusters (lights the RCS indicator). */
  readonly hasRcs?: boolean;
  /** Whether the flown vessel's RCS is switched off (the light goes dark; a click or the RCS key switches it). */
  readonly rcsOff?: boolean;
  /** The portraits at the bottom right (Milestone LF: derived crew). */
  readonly crew?: readonly CrewCard[];
  /** 2026-12-18: the acceleration the crew feels (m/s²), for the g-force meter; null or left out: not known yet. */
  readonly gForceMS2?: number | null;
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

/** Milestone N: a speed as a share of light's, to two figures: "0.0067c". */
export function formatFractionOfC(fraction: number): string {
  return `${fraction >= 1e-6 ? fraction.toPrecision(2) : '0'}c`;
}

/** A speed as a decimal of c, rounded down so it never reads 1 below light speed: "0.137c", "0.99995c". */
export function formatDecimalOfC(fraction: number): string {
  const f = Math.max(0, Math.min(fraction, 1 - 1e-12));
  const digits = Math.min(9, Math.max(3, Math.ceil(-Math.log10(1 - f) - 1e-9) + 1));
  const scale = 10 ** digits;
  return `${(Math.floor(f * scale + 1e-6) / scale).toFixed(digits)}c`;
}

/** γ to four figures: "1.009", "22.37", "708.9", "70,888". */
export function formatGamma(gamma: number): string {
  if (!Number.isFinite(gamma)) return '∞';
  if (gamma >= 1000) return Math.round(gamma).toLocaleString('en-US');
  return gamma.toFixed(gamma < 10 ? 3 : gamma < 100 ? 2 : 1);
}

/**
 * The speed above the navball (2026-12-17, the user): from 1% of c up, the speed as a decimal of c and the time dilation γ (home
 * seconds per ship second); below that, null and the usual m/s. Above the relativity threshold it shows the sim's own γ and share
 * of c (what the clocks run on); otherwise it works them out from the shown speed.
 */
export function relativisticSpeedText(referenceSpeedMS: number, relativity: RelativityReadouts | null): { speed: string; dilation: string } | null {
  if (relativity && relativity.gamma > 1) {
    return { speed: formatDecimalOfC(relativity.fractionOfC), dilation: formatGamma(relativity.gamma) };
  }
  const fraction = referenceSpeedMS / SPEED_OF_LIGHT_MS;
  if (!(fraction >= 0.01)) return null;
  return { speed: formatDecimalOfC(fraction), dilation: formatGamma(gammaOf(referenceSpeedMS)) };
}

/** Standard gravity (m/s²): one g. */
const ONE_G_MS2 = 9.80665;

/** Three figures, with thousands separators above 1,000: "0.00", "9.81", "24.5", "1,250". */
function threeFigures(value: number): string {
  if (value >= 999.5) return Math.round(value).toLocaleString('en-US');
  return value.toFixed(value < 9.995 ? 2 : value < 99.95 ? 1 : 0);
}

/** The g-force meter's text (2026-12-18): the felt acceleration in g and in m/s², e.g. "1.00 g" and "9.81 m/s²". */
export function gForceText(accelerationMS2: number): { g: string; ms2: string } {
  const a = Math.max(0, accelerationMS2);
  return { g: `${threeFigures(a / ONE_G_MS2)} g`, ms2: `${threeFigures(a)} m/s²` };
}

/** The g-force meter's highest mark (g): the arc is full at and above it. */
export const G_METER_MAX_G = 20;

/** How full the g-force arc is, 0–1: logarithmic, so 1 g is a quarter and small loads still move it. */
export function gMeterFraction(accelerationMS2: number): number {
  const g = Math.max(0, accelerationMS2) / ONE_G_MS2;
  return Math.min(1, Math.log10(1 + g) / Math.log10(1 + G_METER_MAX_G));
}

/** Sets a readout row's label (Milestone N: the flight rows read differently between the stars). */
function relabel(row: HTMLElement, label: string): void {
  const span = row.firstElementChild;
  if (span && span.textContent !== label) span.textContent = label;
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

/** One row in the Resources window: a stored quantity (fill bar) or a rate (harvest, boil-off). */
export interface ResourceLine {
  readonly name: string;
  readonly now: number;
  readonly max: number;
  /** Already formatted, e.g. "1.24 t / 4.91 t" or "+12.4 kg/h Deuterium". */
  readonly text: string;
  /** 'rate' draws a label/value row without a fill bar; defaults to 'bar'. */
  readonly kind?: 'bar' | 'rate';
  /** Highlights a rate row as a warning (e.g. active boil-off). */
  readonly warning?: boolean;
}

/** The windows the app toolbar opens that live outside the HUD. */
export type AppButton = 'map' | 'power' | 'science' | 'pump' | 'program' | 'upcoming' | 'records' | 'settings' | 'recover';

/** Where the HUD's own windows (flight data, resources) start, right of the left stack. */
const RIGHT_EDGE_GAP_PX = 64;

/** The vertical-speed dial's needle angle: logarithmic, ±1,000 m/s at ±135°. */
export function verticalSpeedAngleDeg(speedMS: number): number {
  const magnitude = Math.log10(1 + Math.min(1000, Math.abs(speedMS))) / 3;
  return Math.sign(speedMS) * Math.min(1, magnitude) * 135;
}

/** Altitude for the odometer: six digits and a unit letter ("008685 ", "123456 K", "001234 M"). */
export function altitudeDigits(altitudeM: number): { digits: string; unit: string } {
  const m = Math.max(0, altitudeM);
  if (m < 1e6) return { digits: Math.floor(m).toString().padStart(6, '0'), unit: 'm' };
  if (m < 1e9) return { digits: Math.floor(m / 1000).toString().padStart(6, '0'), unit: 'k' };
  return { digits: Math.min(999_999, Math.floor(m / 1e6)).toString().padStart(6, '0'), unit: 'M' };
}

/** The nose's direction as a heading: degrees clockwise from straight up, 0–359. */
export const headingDeg = (noseFromVerticalRad: number): number =>
  ((Math.round((-noseFromVerticalRad * 180) / Math.PI) % 360) + 360) % 360;

/**
 * The flight HUD in KSP's arrangement (Milestone LF): warp and mission time
 * at the top left, the altitude odometer with the atmosphere gauge and the
 * vertical-speed dial at the top center, the staging stack down the left
 * edge, Δv, stage counter and inputs at the bottom left, the navball cluster
 * at the bottom center, and an app toolbar down the right edge opening the
 * Resources and Flight data windows.
 */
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
  private readonly referenceMode: TextCell;
  /** From 1% of c: the time dilation line under the speed. */
  private readonly dilationBox: HTMLElement;
  private readonly dilation: TextCell;
  private readonly throttle = gauge('Throttle');
  private readonly propellant = gauge('Propellant');
  private readonly stageDeltaV = readout('Stage Δv');
  private readonly totalDeltaV = readout('Total Δv');
  private readonly impact = readout('Impact in');
  private readonly braking = readout('Brake in');
  /** Milestone R: shown above 1% of c, or once the ship's clock is behind home time. */
  private readonly shipClock = readout('Ship clock');
  private readonly homeClock = readout('Home clock');
  private readonly gammaRow = readout('γ');
  private readonly rateRow = readout('Home days per ship day');
  private readonly seenRow = readout('Seen from the ship');
  /** 2026-12-20: for a crewed ship whose clock fell behind, how much the crew aged since launch and how much younger they are. */
  private readonly crewAgedRow = readout('Crew aged');
  private readonly crewYoungerRow = readout('Younger than home');
  private readonly sasMenu: SasMenu;
  private readonly atmosphereBar = new AtmosphereBar();
  private readonly airflow = readout('Mach · Q');
  private readonly heat = readout('Heat');
  private readonly gForce = readout('G-force');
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
  private readonly targetPanel = el('div', 'hud-node hud-target');
  private readonly targetName = readout('Target');
  private readonly targetDistance = readout('Distance');
  private readonly targetSpeed = readout('Relative speed');
  private readonly targetClosing = readout('Along the line');

  // Milestone LF pieces.
  private readonly altimeter = new Odometer('hud-altimeter');
  private readonly altimeterUnit: TextCell;
  private readonly vsiNeedle: SVGLineElement;
  private readonly vsiValue: TextCell;
  private readonly stack: StagingStack;
  private readonly totalDvChip: TextCell;
  private readonly stageCounter = new Odometer('hud-stage-odo');
  private readonly inputBars: { turn: HTMLElement; x: HTMLElement; y: HTMLElement };
  private readonly throttleArc: SVGPathElement;
  /** 2026-12-18: the g-force meter right of the navball: an arc and the value in g and m/s². */
  private readonly gArc: SVGPathElement;
  private readonly gValue: TextCell;
  private readonly gValueMs2: TextCell;
  private readonly heading: TextCell;
  private readonly sasToggle = el('button', 'hud-round hud-sas-toggle', 'SAS');
  private readonly rcsLight = el('span', 'hud-round hud-rcs-light', 'RCS');
  private readonly dataWindow: GameWindow;
  private readonly resourceWindow: GameWindow;
  private readonly resourceEntries = new Map<string, { kind: 'bar'; bar: ValueBar; element: HTMLElement } | { kind: 'rate'; readout: Readout; element: HTMLElement }>();
  private readonly toolbarButtons = new Map<string, HTMLButtonElement>();
  /** 2026-12-17: "Recover vessel" under the altimeter, shown while the flown vessel is landed at home. */
  private readonly recoverButton: HTMLButtonElement;
  private recoverShown = false;
  private readonly crewPanel = new CrewPanel();
  private lastSas: SasMode = 'off';
  private lastReference: 'orbit' | 'surface' = 'surface';

  /**
   * `onCommand` receives the commands the HUD's own controls send (SAS, speed mode);
   * `onApp` the toolbar buttons for windows outside the HUD; `onStackPart` a click on a staging-stack icon.
   */
  constructor(
    private readonly onCommand: (command: Command) => void = () => {},
    private readonly onApp: (button: AppButton) => void = () => {},
    onStackPart: (partId: string, x: number, y: number) => void = () => {},
    onStackHover: (partId: string | null) => void = () => {},
  ) {
    this.sasMenu = new SasMenu(onCommand);
    this.warp = new WarpIndicator(onCommand);
    this.stack = new StagingStack(onStackPart, (partId, move) => onCommand({ type: 'setPartStage', partId, move }), onStackHover);

    // ---- Top left: warp, then the mission clock with its MET tab, then date and body.
    const topLeft = el('div', 'hud-topleft');
    const warpRow = el('div', 'hud-warp-row');
    warpRow.append(el('span', 'hud-warp-word', 'WARP'), this.warp.element);
    const met = el('div', 'hud-met');
    const mission = el('span', 'hud-mission');
    met.append(mission, el('span', 'hud-met-tab', 'MET'));
    const date = el('div', 'hud-date');
    const body = el('div', 'hud-body');
    topLeft.append(warpRow, met, date, body);
    this.date = new TextCell(date);
    this.missionTime = new TextCell(mission);
    this.body = new TextCell(body);

    // ---- Top center: altitude odometer, atmosphere gauge, vertical-speed dial.
    const topCenter = el('div', 'hud-topcenter');
    const altBlock = el('div', 'hud-altblock');
    const altRow = el('div', 'hud-altrow');
    const unit = el('span', 'hud-altunit', 'm');
    altRow.append(this.altimeter.element, unit);
    this.altimeterUnit = new TextCell(unit);
    const atmoLabel = el('div', 'hud-atmo-label', 'ATMOSPHERE');
    altBlock.append(altRow, this.atmosphereBar.element, atmoLabel);
    guideTarget(altBlock, 'altitude');
    const vsi = svg('svg', { viewBox: '-30 -30 60 60', class: 'hud-vsi' });
    vsi.append(svg('circle', { r: 28, class: 'hud-vsi-face' }));
    for (let deg = -135; deg <= 135; deg += 27) {
      const a = ((deg - 90) * Math.PI) / 180;
      vsi.append(svg('line', { x1: Math.cos(a) * 22, y1: Math.sin(a) * 22, x2: Math.cos(a) * 26, y2: Math.sin(a) * 26, class: 'hud-vsi-tick' }));
    }
    vsi.append(svg('text', { x: 0, y: -9, class: 'hud-vsi-label' }));
    (vsi.lastChild as SVGTextElement).textContent = 'VERT SPD';
    this.vsiNeedle = svg('line', { x1: 0, y1: 4, x2: 0, y2: -22, class: 'hud-vsi-needle' });
    vsi.append(this.vsiNeedle, svg('circle', { r: 2.5, class: 'hud-vsi-hub' }));
    const vsiWrap = el('div', 'hud-vsi-wrap');
    const vsiValue = el('div', 'hud-vsi-value');
    vsiWrap.append(vsi, vsiValue);
    this.vsiValue = new TextCell(vsiValue);
    guideTarget(vsiWrap, 'vertical');
    topCenter.append(altBlock, vsiWrap);
    this.recoverButton = el('button', 'button button-small hud-recover', 'Recover vessel');
    this.recoverButton.type = 'button';
    this.recoverButton.dataset.tip = 'Recover the vessel and go back to the space center';
    this.recoverButton.hidden = true;
    this.recoverButton.addEventListener('click', () => this.onApp('recover'));
    topCenter.append(this.recoverButton);

    // ---- Left edge: the staging stack; bottom left: Δv, stage counter, inputs.
    const left = el('div', 'hud-left');
    const bottomLeft = el('div', 'hud-bottomleft');
    const dv = el('div', 'hazard hud-total-dv');
    const dvInner = el('div', 'hazard-inner hud-total-dv-inner');
    dv.append(dvInner);
    this.totalDvChip = new TextCell(dvInner);
    guideTarget(dv, 'deltaV');
    const stageRow = el('div', 'hud-stage-row');
    stageRow.append(el('span', 'hud-stage-word', 'STAGE'), this.stageCounter.element);
    const inputs = el('div', 'hud-inputs');
    const inputBar = (label: string): HTMLElement => {
      const row = el('div', 'hud-input');
      const track = el('div', 'hud-input-track');
      const mark = el('div', 'hud-input-mark');
      track.append(mark);
      row.append(el('span', 'hud-input-label', label), track);
      inputs.append(row);
      return mark;
    };
    this.inputBars = { turn: inputBar('TURN'), x: inputBar('RCS X'), y: inputBar('RCS Y') };
    bottomLeft.append(dv, stageRow, inputs);
    left.append(this.stack.element, bottomLeft);

    // ---- Bottom center: the navball cluster.
    const navball = guideTarget(el('div', 'hud-navball'), 'attitude');
    const speedRow = el('div', 'hud-speed-row');
    const speed = el('button', 'hud-speed');
    speed.type = 'button';
    speed.dataset.tip = 'Speed relative to the orbit or the surface: click to switch. From 1% of c it reads as a decimal of c, with the time dilation γ: home seconds that pass for each second on the ship';
    const mode = el('span', 'hud-speed-mode');
    const value = el('span', 'hud-speed-value');
    const dilation = el('span', 'hud-speed-dilation');
    dilation.hidden = true;
    speed.append(mode, value, dilation);
    speed.addEventListener('click', () =>
      this.onCommand({ type: 'setVelocityReference', reference: this.lastReference === 'orbit' ? 'surface' : 'orbit' }),
    );
    this.referenceMode = new TextCell(mode);
    this.reference = new TextCell(value);
    this.dilationBox = dilation;
    this.dilation = new TextCell(dilation);
    this.sasToggle.type = 'button';
    this.sasToggle.dataset.tip = 'SAS: hold the current direction, or off';
    this.sasToggle.addEventListener('click', () => this.onCommand({ type: 'setSasMode', mode: this.lastSas === 'off' ? 'hold' : 'off' }));
    this.rcsLight.dataset.tip = 'RCS: lit while this vessel has thrusters and they are on. Click (or press the RCS key) to switch them on or off';
    this.rcsLight.addEventListener('click', () => this.onCommand({ type: 'toggleRcs' }));
    speedRow.append(this.rcsLight, speed, this.sasToggle);

    const ballRow = el('div', 'hud-ball-row');
    const throttle = svg('svg', { viewBox: '0 0 40 120', class: 'hud-throttle' });
    throttle.append(svg('path', { d: 'M34 6 A 60 60 0 0 0 34 114', class: 'hud-throttle-track' }));
    this.throttleArc = svg('path', { d: 'M34 114 A 60 60 0 0 1 34 6', class: 'hud-throttle-fill', pathLength: 100 });
    throttle.append(this.throttleArc);
    const throttleLabel = svg('text', { x: 6, y: 64, class: 'hud-throttle-label', transform: 'rotate(-90 6 64)' });
    throttleLabel.textContent = 'THROTTLE';
    throttle.append(throttleLabel);
    guideTarget(throttle as unknown as HTMLElement, 'throttle');
    guideTarget(this.sasMenu.element, 'sas');
    const ball = el('div', 'hud-ball');
    ball.append(this.attitude.element);
    // The g-force meter, the throttle arc's mirror on the other side of the ball, with ticks at 1, 2, 5 and 10 g.
    const gMeter = el('div', 'hud-gmeter');
    gMeter.dataset.tip = 'G-force: the acceleration you feel (engines, drag, the ground; not gravity), in g and in m/s². About 1 g standing at home, 0 g coasting in orbit';
    const gSvg = svg('svg', { viewBox: '0 0 40 120', class: 'hud-throttle hud-gmeter-arc' });
    gSvg.append(svg('path', { d: 'M6 6 A 60 60 0 0 1 6 114', class: 'hud-throttle-track' }));
    this.gArc = svg('path', { d: 'M6 114 A 60 60 0 0 0 6 6', class: 'hud-throttle-fill hud-gmeter-fill', pathLength: 100 });
    gSvg.append(this.gArc);
    const centerX = 6 - Math.sqrt(60 * 60 - 54 * 54);
    const endRad = Math.atan2(54, 6 - centerX);
    for (const g of [1, 2, 5, 10]) {
      const a = endRad - 2 * endRad * gMeterFraction(g * ONE_G_MS2);
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      gSvg.append(svg('line', { x1: centerX + cos * 55, y1: 60 + sin * 55, x2: centerX + cos * 65, y2: 60 + sin * 65, class: 'hud-gmeter-tick' }));
    }
    const gLabel = svg('text', { x: 34, y: 64, class: 'hud-throttle-label', transform: 'rotate(90 34 64)' });
    gLabel.textContent = 'G-FORCE';
    gSvg.append(gLabel);
    const gText = el('div', 'hud-gmeter-text');
    const gValue = el('span', 'hud-gmeter-g', '—');
    const gValueMs2 = el('span', 'hud-gmeter-ms2', '');
    gText.append(gValue, gValueMs2);
    gMeter.append(gSvg, gText);
    this.gValue = new TextCell(gValue);
    this.gValueMs2 = new TextCell(gValueMs2);
    ballRow.append(this.sasMenu.element, throttle, ball, gMeter);

    const headingBox = el('div', 'hud-heading');
    const headingValue = el('span');
    headingBox.append(el('span', 'hud-heading-tag', 'HDG'), headingValue);
    this.heading = new TextCell(headingValue);
    navball.append(speedRow, ballRow, headingBox);

    this.nodePanel.append(el('div', 'subheading', 'Maneuver'), this.nodeDeltaV.row, this.nodeTime.row, this.nodeBurn.row, this.nodeStart.row);
    this.nodePanel.hidden = true;
    const bottom = el('div', 'hud-bottom');
    bottom.append(navball, this.nodePanel);

    // ---- Right edge: the app toolbar, and the windows it opens.
    const toolbar = el('div', 'hud-toolbar');
    const tool = (name: string, tip: string, click: () => void, key?: string) => {
      const button = el('button', 'hud-tool');
      button.type = 'button';
      button.dataset.tip = tip;
      if (key) button.dataset.tipKey = key;
      button.append(icon(name));
      button.addEventListener('click', click);
      this.toolbarButtons.set(name, button);
      toolbar.append(button);
    };

    this.resourceWindow = new GameWindow({ id: 'resources', title: 'Resources', onClose: () => this.toggleWindow('resources'), fixed: true, className: 'hud-resources' });
    draggableByTitle(this.resourceWindow.element, 'resources');
    this.dataWindow = new GameWindow({ id: 'flight-data', title: 'Flight data', onClose: () => this.toggleWindow('flightData'), fixed: true, className: 'hud-data' });
    draggableByTitle(this.dataWindow.element, 'flight-data');
    const flight = this.dataWindow.section('Flight');
    flight.append(this.altitude.row, this.vertical.row, this.horizontal.row, this.apoapsis.row, this.periapsis.row, this.mass.row, this.gForce.row, this.impact.row, this.braking.row);
    flight.append(this.shipClock.row, this.homeClock.row, this.crewAgedRow.row, this.crewYoungerRow.row, this.gammaRow.row, this.rateRow.row, this.seenRow.row);
    for (const row of [this.shipClock, this.homeClock, this.gammaRow, this.rateRow, this.seenRow]) row.row.hidden = true;
    const engines = this.dataWindow.section('Engines and stages');
    engines.append(this.throttle.row, this.propellant.row, this.stageDeltaV.row, this.totalDeltaV.row, this.nextStage.row);
    const status = this.dataWindow.section('Status');
    status.append(this.airflow.row, this.heat.row, this.parachute.row, this.legs.row);
    this.targetPanel.append(el('div', 'subheading', 'Target'), this.targetName.row, this.targetDistance.row, this.targetSpeed.row, this.targetClosing.row);
    this.targetPanel.hidden = true;
    guideTarget(this.targetPanel, 'target');
    this.dataWindow.body.append(this.targetPanel);
    this.impact.row.hidden = true;
    this.braking.row.hidden = true;
    this.airflow.row.hidden = true;
    this.heat.row.hidden = true;
    this.legs.row.hidden = true;
    this.nextStage.row.classList.add('readout-wrap');
    guideTarget(this.apoapsis.row, 'apoapsis');
    guideTarget(this.periapsis.row, 'periapsis');
    guideTarget(this.horizontal.row, 'horizontal');
    guideTarget(this.propellant.row, 'propellant');
    guideTarget(this.parachute.row, 'parachute');
    guideTarget(this.braking.row, 'braking');
    guideTarget(this.warp.element, 'warp');

    tool('flightData', 'Flight data', () => this.toggleWindow('flightData'));
    tool('resources', 'Resources', () => this.toggleWindow('resources'));
    tool('map', 'Map', () => this.onApp('map'), 'M');
    tool('power', 'Power and link', () => this.onApp('power'));
    tool('science', 'Experiments', () => this.onApp('science'));
    tool('pump', 'Move propellant between tanks', () => this.onApp('pump'), 'P');
    tool('program', 'Burn program: let the ship fly a burn to a target', () => this.onApp('program'));
    tool('records', 'Records', () => this.onApp('records'));
    tool('settings', 'Pause menu and settings', () => this.onApp('settings'), 'Esc');

    const right = el('div', 'hud-right');
    const windows = el('div', 'hud-windows');
    windows.append(this.resourceWindow.element, this.dataWindow.element);
    right.append(windows, toolbar);
    right.style.setProperty('--toolbar-gap', `${RIGHT_EDGE_GAP_PX}px`);

    this.element.append(topLeft, topCenter, left, bottom, right, this.crewPanel.element);
    this.applyWindowVisibility();
  }

  /** Shows or hides one of the HUD's own windows; remembered for the next game. */
  toggleWindow(which: 'flightData' | 'resources'): void {
    const hidden = readHidden();
    hidden[which] = !hidden[which];
    writeHidden(hidden);
    this.applyWindowVisibility();
  }

  /** Opens one of the HUD's own windows (the tutorial points at rows inside Flight data, so it opens it). */
  showWindow(which: 'flightData' | 'resources'): void {
    const hidden = readHidden();
    if (!hidden[which]) return;
    hidden[which] = false;
    writeHidden(hidden);
    this.applyWindowVisibility();
  }

  /** Shows the Recover vessel button while the flown vessel can be recovered. */
  setRecoverable(on: boolean): void {
    if (on === this.recoverShown) return;
    this.recoverShown = on;
    this.recoverButton.hidden = !on;
  }

  /** Marks a toolbar button as showing its window. */
  setToolActive(name: string, active: boolean): void {
    this.toolbarButtons.get(name)?.classList.toggle('hud-tool-on', active);
  }

  private applyWindowVisibility(): void {
    const hidden = readHidden();
    this.dataWindow.element.hidden = Boolean(hidden.flightData);
    this.resourceWindow.element.hidden = Boolean(hidden.resources);
    this.setToolActive('flightData', !hidden.flightData);
    this.setToolActive('resources', !hidden.resources);
  }

  /** The g-force meter and its Flight data row; null shows dashes and an empty arc. */
  private updateGForce(accelerationMS2: number | null): void {
    if (accelerationMS2 === null) {
      this.gValue.set('—');
      this.gValueMs2.set('');
      this.gForce.value.set('—');
      this.gArc.style.strokeDasharray = '0 100';
      return;
    }
    const text = gForceText(accelerationMS2);
    this.gValue.set(text.g);
    this.gValueMs2.set(text.ms2);
    this.gForce.value.set(`${text.g} · ${text.ms2}`);
    this.gArc.style.strokeDasharray = `${(gMeterFraction(accelerationMS2) * 100).toFixed(1)} 100`;
  }

  update(state: HudState): void {
    this.date.set(formatGameDate(state.gameTimeS, state.dayLengthS).replace(/\n/g, '  '));
    this.warp.update(state.warp);
    this.stack.update(state.readouts ? (state.stack ?? null) : null);
    this.crewPanel.update(state.readouts ? (state.crew ?? []) : []);
    this.updateResources(state.readouts ? (state.resources ?? []) : []);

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
      this.targetPanel.dataset.tip = `${target.kind === 'body' ? 'Distance is to the surface. ' : ''}${state.targetKey ? `${state.targetKey} chooses the next target.` : ''}`;
    }
    if (!readouts) {
      this.missionTime.set('No vessel');
      this.updateRelativity(null, state.dayLengthS, false);
      this.body.set('');
      this.updateGForce(null);
      for (const cell of [this.altitude, this.vertical, this.horizontal, this.mass, this.gForce, this.nextStage, this.apoapsis, this.periapsis, this.stageDeltaV, this.totalDeltaV]) {
        cell.value.set('—');
      }
      this.reference.set('');
      this.referenceMode.set('');
      this.dilationBox.hidden = true;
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
      this.altimeter.set('000000');
      this.totalDvChip.set('—');
      this.stageCounter.set('00');
      return;
    }

    this.missionTime.set(formatMissionTime(readouts.missionTimeS));
    this.updateRelativity(state.relativity ?? null, state.dayLengthS, state.shipClockLocked === true);
    const space = state.interstellar ?? null;
    relabel(this.altitude.row, space ? 'Nearest star' : 'Altitude');
    relabel(this.vertical.row, space ? 'Speed' : 'Vertical');
    relabel(this.horizontal.row, space ? 'Share of c' : 'Horizontal');
    relabel(this.apoapsis.row, space ? 'Next star' : 'Apoapsis');
    this.periapsis.row.hidden = space !== null;
    this.mass.value.set(formatMass(readouts.massKg));
    this.updateGForce(state.gForceMS2 ?? null);
    if (space) {
      // Milestone N: between the stars there is no altitude and no orbit.
      this.body.set('Interstellar space');
      this.altitude.value.set(`${space.nearestStarName} ${formatDistance(space.nearestStarDistanceM)}`);
      this.vertical.value.set(formatSpeed(space.speedMS));
      this.horizontal.value.set(formatFractionOfC(space.fractionOfC));
      this.apoapsis.value.set(space.next ? `${space.next.starName} in ${formatClock(space.next.inS)}` : 'None ahead');
    } else {
      this.body.set(readouts.landed ? `Landed on ${readouts.bodyName}` : readouts.bodyName);
      this.altitude.value.set(formatDistance(readouts.altitudeM));
      this.vertical.value.set(formatSpeed(readouts.verticalSpeedMS));
      this.horizontal.value.set(formatSpeed(readouts.horizontalSpeedMS));
      this.apoapsis.value.set(apsisText(readouts.apoapsisAltitudeM, readouts.timeToApoapsisS));
      this.periapsis.value.set(apsisText(readouts.periapsisAltitudeM, readouts.timeToPeriapsisS));
    }

    // Milestone N: between the stars the odometer shows the nearest star's distance in light-years.
    const alt = space ? { digits: (space.nearestStarDistanceM / LIGHT_YEAR_M).toFixed(2).padStart(6, '0'), unit: 'ly' } : altitudeDigits(readouts.altitudeM);
    this.altimeter.set(alt.digits);
    this.altimeterUnit.set(alt.unit);
    this.vsiNeedle.setAttribute('transform', `rotate(${verticalSpeedAngleDeg(readouts.verticalSpeedMS).toFixed(1)})`);
    this.vsiValue.set(formatSpeed(readouts.verticalSpeedMS));

    this.updatePlanning(readouts, state.planning ?? null);
    this.lastSas = readouts.sasMode;
    this.sasToggle.classList.toggle('hud-round-on', readouts.sasMode !== 'off');
    this.rcsLight.classList.toggle('hud-round-on', Boolean(state.hasRcs) && !state.rcsOff);
    this.sasMenu.update({
      current: readouts.sasMode,
      allowed: state.sasModes ?? SAS_MODES,
      hasNode: readouts.node !== null,
      hasTarget: (state.target ?? null) !== null,
      unlocks: state.sasUnlocks ?? {},
      ...(state.sasKey ? { key: state.sasKey } : {}),
    });
    this.nextStage.value.set(nextStageText(readouts.nextStage));
    const next = state.stack?.find((group) => group.next);
    this.stageCounter.set(String(next?.label ?? 0).padStart(2, '0'));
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
    this.lastReference = readouts.velocityReference === 'orbit' ? 'orbit' : 'surface';
    this.referenceMode.set(this.lastReference === 'orbit' ? 'Orbit' : 'Surface');
    const fast = relativisticSpeedText(readouts.referenceSpeedMS, state.relativity ?? null);
    this.reference.set(fast ? fast.speed : formatSpeed(readouts.referenceSpeedMS));
    if (this.dilationBox.hidden !== !fast) this.dilationBox.hidden = !fast;
    if (fast) this.dilation.set(`Time dilation γ ${fast.dilation}`);
    this.heading.set(`${headingDeg(readouts.noseFromVerticalRad)}°`);

    setGauge(this.throttle, readouts.throttle, formatPercent(readouts.throttle));
    // The throttle arc: 0 at the bottom, full at the top (the path is 1 unit long once normalised).
    this.throttleArc.style.strokeDasharray = `${(readouts.throttle * 100).toFixed(1)} 100`;
    // Liquid propellant on the gauge; a stage's solid fuel (2026-12-04) is named apart, or on the gauge when it is all there is.
    const solidKg = readouts.stageSolidKg;
    const solidCapacity = readouts.stageSolidCapacityKg;
    const liquidKg = readouts.stagePropellantKg - solidKg;
    const liquidCapacity = readouts.stagePropellantCapacityKg - solidCapacity;
    if (liquidCapacity > 0) {
      setGauge(this.propellant, liquidKg / liquidCapacity, solidCapacity > 0 ? `${formatMass(liquidKg)} + ${formatMass(solidKg)} solid` : formatMass(liquidKg));
    } else if (solidCapacity > 0) {
      setGauge(this.propellant, solidKg / solidCapacity, `${formatMass(solidKg)} solid`);
    } else {
      setGauge(this.propellant, 0, 'None');
    }
    const inputs = state.inputs ?? { steer: 0, along: 0, across: 0 };
    this.inputBars.turn.style.left = `${(50 - inputs.steer * 50).toFixed(1)}%`;
    this.inputBars.x.style.left = `${(50 - inputs.across * 50).toFixed(1)}%`;
    this.inputBars.y.style.left = `${(50 + inputs.along * 50).toFixed(1)}%`;
  }

  private updateResources(lines: readonly ResourceLine[]): void {
    const seen = new Set<string>();
    let prev: HTMLElement | null = null;
    for (const line of lines) {
      const kind = line.kind ?? 'bar';
      const key = `${kind}:${line.name}`;
      seen.add(key);
      let entry = this.resourceEntries.get(key);
      if (!entry) {
        if (kind === 'rate') {
          const row = readout(line.name);
          entry = { kind: 'rate', readout: row, element: row.row };
        } else {
          const bar = new ValueBar(line.name, 'hud-resource');
          entry = { kind: 'bar', bar, element: bar.element };
        }
        this.resourceEntries.set(key, entry);
      }
      entry.element.hidden = false;
      const inPlace = prev ? prev.nextElementSibling === entry.element : this.resourceWindow.body.firstElementChild === entry.element;
      if (!inPlace) {
        if (prev) prev.after(entry.element);
        else this.resourceWindow.body.prepend(entry.element);
      }
      prev = entry.element;
      if (entry.kind === 'rate') {
        entry.readout.value.set(line.text);
        entry.readout.row.classList.toggle('readout-warning', Boolean(line.warning));
      } else {
        entry.bar.set(line.max > 0 ? line.now / line.max : 0, line.text);
        entry.bar.setTone(line.max > 0 && line.now / line.max < 0.1 ? 'danger' : 'good');
      }
    }
    for (const [key, entry] of this.resourceEntries) if (!seen.has(key)) entry.element.hidden = true;
  }

  /**
   * Milestone R (`docs/milestone-r.md` §1.7): the two clocks, γ with the speed as a share of c, home days per ship day, and the
   * distance to the trip's star as seen from the ship (user, 2026-12-14: the HUD shows that one; the map shows both).
   */
  private updateRelativity(relativity: RelativityReadouts | null, dayLengthS: number, clockLocked: boolean): void {
    const rows = [this.shipClock, this.homeClock, this.crewAgedRow, this.crewYoungerRow, this.gammaRow, this.rateRow, this.seenRow];
    if (!relativity) {
      for (const row of rows) row.row.hidden = true;
      return;
    }
    const moving = relativity.gamma > 1;
    // The clocks and their rate come with Relativistic navigation (2026-12-19); γ and the distance seen from the ship always show.
    this.shipClock.row.hidden = clockLocked;
    this.homeClock.row.hidden = clockLocked;
    this.shipClock.value.set(formatGameDate(relativity.shipTimeS, dayLengthS).replace(/\n/g, '  '));
    this.homeClock.value.set(formatGameDate(relativity.homeTimeS, dayLengthS).replace(/\n/g, '  '));
    this.shipClock.row.dataset.tip = relativity.lagS > 0 ? `${formatClock(relativity.lagS)} behind home time` : '';
    // The crew's age comes with the clocks: since launch, the crew aged by ship time while home time ran on.
    const crew = relativity.crew;
    this.crewAgedRow.row.hidden = clockLocked || crew === null;
    this.crewYoungerRow.row.hidden = clockLocked || crew === null;
    if (crew && !clockLocked) {
      this.crewAgedRow.value.set(`${formatSpan(crew.agedS)} · home ${formatSpan(crew.homeS)}`);
      this.crewAgedRow.row.dataset.tip = 'Since launch: time on the ship clock, then time at home';
      this.crewYoungerRow.value.set(formatSpan(crew.youngerS));
      this.crewYoungerRow.row.dataset.tip = 'How much younger the crew is than if they had stayed home';
    }
    this.gammaRow.row.hidden = !moving;
    this.rateRow.row.hidden = !moving || clockLocked;
    this.seenRow.row.hidden = !moving || relativity.star === null;
    if (!moving) return;
    this.gammaRow.value.set(`${relativity.gamma.toFixed(relativity.gamma < 10 ? 3 : 1)} · ${formatFractionOfC(relativity.fractionOfC)}`);
    this.rateRow.value.set(relativity.homeDaysPerShipDay.toFixed(relativity.homeDaysPerShipDay < 10 ? 3 : 1));
    if (relativity.star) this.seenRow.value.set(`${relativity.star.name} ${formatDistance(relativity.star.seenM)}`);
  }

  /** Δv left, and on the way down the time to impact and the latest braking start. */
  private updatePlanning(readouts: FlightReadouts, planning: PlanningReadouts | null): void {
    if (!planning) {
      this.stageDeltaV.value.set('—');
      this.totalDeltaV.value.set('—');
      this.totalDvChip.set('—');
      this.impact.row.hidden = true;
      this.braking.row.hidden = true;
      return;
    }
    const { deltaV } = planning;
    // Docked vessels have no figure: the engineer's computation reads one design at a time.
    this.stageDeltaV.value.set(deltaV ? formatSpeed(deltaV.stageHereMS) : '— docked');
    this.totalDeltaV.value.set(deltaV ? formatSpeed(deltaV.totalHereMS) : '— docked');
    this.totalDvChip.set(deltaV ? formatSpeed(deltaV.totalHereMS).replace(' ', '') : '—');
    this.stageDeltaV.row.dataset.tip = deltaV ? `In vacuum: ${formatSpeed(deltaV.stageVacuumMS)}` : 'Not worked out while docked';
    this.totalDeltaV.row.dataset.tip = deltaV ? `In vacuum: ${formatSpeed(deltaV.totalVacuumMS)}` : 'Not worked out while docked';

    const shown = descentLinesShown(readouts, planning.impact);
    this.impact.row.hidden = !shown;
    this.braking.row.hidden = !shown;
    if (!shown || !planning.impact) return;
    this.impact.value.set(impactText(planning.impact));
    this.impact.row.dataset.tip = planning.impact.exact ? '' : 'Drag is ignored, so this is only roughly when';
    const braking = brakingText(planning.braking, planning.sideways);
    this.braking.value.set(braking.text);
    this.braking.row.dataset.tip = 'The last moment a full-thrust burn straight up still stops you at the ground (assumes a vertical fall)';
    if (this.braking.row.classList.contains('readout-warning') !== braking.warning) this.braking.row.classList.toggle('readout-warning', braking.warning);
  }
}

const HIDDEN_KEY = 'delta-horizon-hud-hidden';

function readHidden(): Record<string, boolean> {
  try {
    const text = globalThis.localStorage?.getItem(HIDDEN_KEY);
    return text ? (JSON.parse(text) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function writeHidden(hidden: Record<string, boolean>): void {
  try {
    globalThis.localStorage?.setItem(HIDDEN_KEY, JSON.stringify(hidden));
  } catch {
    // Kept for this session only.
  }
}
