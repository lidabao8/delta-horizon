import type { BurnProgram, BurnProgramKind, ProgramReadout } from '../sim/world/burnProgram';
import type { FlipPhase } from '../sim/world/flipBurn';
import type { TripPlan } from '../sim/world/relPlanner';
import { G0_MS2 } from '../sim/constants';
import { SPEED_OF_LIGHT_MS } from '../sim/math/units';
import { el, TextCell } from './dom';
import { BURN_PROGRAM_NAMES } from './eventMessages';
import { formatClock, formatDistance, formatMass, formatSpeed } from './format';
import { FlightPlanEditor, stepWords, type PlanTimeline } from './flightPlanEditor';

/**
 * The burn program window (2026-12-05, `docs/design-constant-thrust.md` part 1): choose one of the five programs, give its target,
 * start or stop it, and watch what it has left. The sim runs it (`setBurnProgram`); this window only asks and shows.
 */

/** What each program asks for, in the window's one field. */
const FIELD: Readonly<Record<BurnProgramKind, { label: string; unit: string; initial: number } | null>> = {
  node: null,
  apoapsis: { label: 'Apoapsis height', unit: 'km', initial: 1000 },
  periapsis: { label: 'Periapsis height', unit: 'km', initial: 50 },
  circularize: null,
  deltaV: { label: 'Δv to burn', unit: 'm/s', initial: 100 },
  flipBurn: { label: 'Cruise speed', unit: 'km/s', initial: 0 },
  plan: null,
};

const HELP: Readonly<Record<BurnProgramKind, string>> = {
  node: 'Waits for the node\'s start, then burns it out.',
  apoapsis: 'Burns prograde until the apoapsis reaches the height (or the path escapes).',
  periapsis: 'Burns retrograde until the periapsis falls to the height.',
  circularize: 'Burns toward a circle at the present height.',
  deltaV: 'Burns this much Δv, prograde or retrograde.',
  flipBurn: 'Burns straight at a planet, flips half way and brakes, arriving in orbit. With a cruise speed it coasts between the two burns (set from the fuel on board). To a planet of another star: choose the push in g and the cruise as a share of light speed.',
  plan: 'Your own list of steps, flown one after the other: burns (direction, throttle, when to stop), coasts, a guided brake at the target and an insertion. The dashed line on the map shows the path before you start.',
};

const KINDS: readonly BurnProgramKind[] = ['plan', 'node', 'apoapsis', 'periapsis', 'circularize', 'deltaV', 'flipBurn'];

/** The program the window's choices describe, or why it cannot be started. */
export function programFromChoice(
  kind: BurnProgramKind,
  value: number,
  escape: boolean,
  retrograde: boolean,
  flip: {
    readonly bodyId: string | null;
    readonly noCoast: boolean;
    /** Milestone R: a planet of another star, with the push chosen (g); `value` is then the cruise as a share of light speed. */
    readonly interstellar?: { readonly accelG: number };
  } = { bodyId: null, noCoast: false },
): BurnProgram | string {
  if (kind === 'plan') return 'Make the plan in the step list';
  if (kind === 'node' || kind === 'circularize') return { kind };
  if (kind === 'flipBurn') {
    if (!flip.bodyId) return 'Choose a planet or moon to fly to';
    if (flip.interstellar) {
      const { accelG } = flip.interstellar;
      if (!Number.isFinite(accelG) || accelG <= 0) return 'Enter a push above 0 g';
      const accelMS2 = accelG * G0_MS2;
      if (flip.noCoast) return { kind, bodyId: flip.bodyId, accelMS2 };
      return Number.isFinite(value) && value > 0 && value < 1 ? { kind, bodyId: flip.bodyId, accelMS2, cruiseMS: value * SPEED_OF_LIGHT_MS } : 'Enter a cruise between 0 and 1 (a share of light speed)';
    }
    if (flip.noCoast) return { kind, bodyId: flip.bodyId };
    return Number.isFinite(value) && value > 0 ? { kind, bodyId: flip.bodyId, cruiseMS: value * 1000 } : 'Enter a cruise speed above 0';
  }
  if (kind === 'apoapsis' && escape) return { kind, altitudeM: 0, escape: true };
  if (!Number.isFinite(value)) return 'Enter a number';
  if (kind === 'deltaV') return value > 0 ? { kind, side: retrograde ? 'retrograde' : 'prograde', leftMS: value } : 'Enter a Δv above 0';
  return { kind, altitudeM: value * 1000 };
}

/** A button that keeps keyboard focus where it was, so Space still stages. */
function button(label: string, title: string, onClick: () => void, className = 'node-button'): HTMLButtonElement {
  const element = el('button', className, label);
  element.type = 'button';
  element.tabIndex = -1;
  element.title = title;
  element.addEventListener('mousedown', (event) => event.preventDefault());
  element.addEventListener('click', onClick);
  return element;
}

/** What the window shows each frame: null hides it (no vessel flown). */
export interface BurnProgramPanelInput {
  /** The running program's figures, or null with none. */
  readonly readout: ProgramReadout | null;
  /** Whether the vessel has a node to burn. */
  readonly hasNode: boolean;
  readonly landed: boolean;
  /** Bodies a flip and burn may fly to, and the one chosen as the target, if a body is. */
  readonly bodies: readonly { readonly id: string; readonly name: string }[];
  readonly targetBodyId: string | null;
  /** The cruise speed the fuel on board allows toward a body (m/s), offered as the field's value. */
  readonly fuelCruiseMS: (bodyId: string) => number;
  /**
   * Milestone R: the planner's numbers for a body of another star, at a push (m/s²) and a cruise (m/s, null: no coast); null for a
   * body in the ship's own system.
   */
  readonly trip: (bodyId: string, accelMS2: number, cruiseMS: number | null) => TripPlan | null;
  /** 2026-12-19: false before Relativistic navigation is researched (Science and Career): no trip planner to other stars. */
  readonly relativisticNavigation?: boolean;
}

export class BurnProgramPanel {
  readonly element = el('div', 'node-panel burn-program-panel');
  private kind: BurnProgramKind = 'apoapsis';
  private readonly kindButtons = new Map<BurnProgramKind, HTMLButtonElement>();
  private readonly help: TextCell;
  private readonly fieldRow: HTMLElement;
  private readonly fieldLabel: TextCell;
  private readonly fieldUnit: TextCell;
  private readonly field: HTMLInputElement;
  private readonly escapeRow: HTMLElement;
  private readonly escape: HTMLInputElement;
  private readonly sideRow: HTMLElement;
  private readonly retrograde: HTMLInputElement;
  private readonly bodyRow: HTMLElement;
  private readonly bodySelect: HTMLSelectElement;
  private readonly coastRow: HTMLElement;
  private readonly noCoast: HTMLInputElement;
  /** Milestone R: the push (g) for a trip to another star, and the planner's numbers. */
  private readonly accelRow: HTMLElement;
  private readonly accelField: HTMLInputElement;
  private readonly planRow: HTMLElement;
  private readonly plan: TextCell;
  /** Whether the chosen body belongs to another star (the cruise field is then a share of light speed). */
  private interstellar = false;
  /** The cruise field was typed in, so the fuel's figure no longer replaces it. */
  private cruiseTyped = false;
  private bodiesKey = '';
  private readonly startButton: HTMLButtonElement;
  private readonly stopButton: HTMLButtonElement;
  private readonly running: TextCell;
  private readonly left: TextCell;
  private readonly time: TextCell;
  private readonly phase: TextCell;
  private readonly phaseRow: HTMLElement;
  private readonly distance: TextCell;
  private readonly distanceRow: HTMLElement;
  private readonly status: TextCell;
  private input: BurnProgramPanelInput | null = null;
  /** The flight plan editor (2026-12-17), shown for Flight plan. */
  private readonly planEditor = new FlightPlanEditor();
  private readonly previewRow: HTMLElement;
  private readonly previewCheck: HTMLInputElement;
  private refusalShown = false;

  constructor(onStart: (program: BurnProgram) => void, onStop: () => void, onClose: () => void) {
    this.element.hidden = true;
    const head = el('div', 'node-head');
    head.append(el('span', 'node-title', 'Burn program and flight plan'), button('×', 'Close (a running program goes on)', onClose, 'node-close'));
    const kinds = el('div', 'burn-program-kinds');
    for (const kind of KINDS) {
      const b = button(BURN_PROGRAM_NAMES[kind], HELP[kind], () => this.choose(kind));
      this.kindButtons.set(kind, b);
      kinds.append(b);
    }
    const help = el('div', 'pump-hint', '');
    this.help = new TextCell(help);

    this.fieldRow = el('label', 'readout burn-program-field');
    const fieldLabel = el('span', 'readout-label', '');
    this.fieldLabel = new TextCell(fieldLabel);
    this.field = el('input', 'burn-program-input');
    this.field.type = 'number';
    this.field.step = 'any';
    const unit = el('span', 'readout-label', '');
    this.fieldUnit = new TextCell(unit);
    this.fieldRow.append(fieldLabel, this.field, unit);

    this.escapeRow = el('label', 'readout burn-program-check');
    this.escape = el('input');
    this.escape.type = 'checkbox';
    this.escapeRow.append(this.escape, el('span', 'readout-label', 'Escape (leave this sphere)'));
    this.escape.addEventListener('change', () => this.refresh());

    this.sideRow = el('label', 'readout burn-program-check');
    this.retrograde = el('input');
    this.retrograde.type = 'checkbox';
    this.sideRow.append(this.retrograde, el('span', 'readout-label', 'Retrograde'));

    this.bodyRow = el('label', 'readout burn-program-field');
    this.bodySelect = el('select', 'burn-program-input');
    this.bodyRow.append(el('span', 'readout-label', 'Fly to'), this.bodySelect);
    this.coastRow = el('label', 'readout burn-program-check');
    this.noCoast = el('input');
    this.noCoast.type = 'checkbox';
    this.coastRow.append(this.noCoast, el('span', 'readout-label', 'No coast (burn all the way)'));
    this.noCoast.addEventListener('change', () => this.refresh());
    this.accelRow = el('label', 'readout burn-program-field');
    this.accelField = el('input', 'burn-program-input');
    this.accelField.type = 'number';
    this.accelField.step = 'any';
    this.accelField.value = '1';
    this.accelRow.append(el('span', 'readout-label', 'Push'), this.accelField, el('span', 'readout-label', 'g'));
    this.planRow = el('div', 'pump-hint', '');
    this.planRow.style.whiteSpace = 'pre-line';
    this.plan = new TextCell(this.planRow);
    this.field.addEventListener('input', () => {
      this.cruiseTyped = true;
    });

    const actions = el('div', 'node-time');
    this.startButton = button('Start', 'Start the program: it sets the throttle and SAS until it is done', () => {
      const program = this.chosenProgram();
      if (typeof program === 'string') this.status.set(program);
      else onStart(program);
    }, 'node-delete node-warp');
    this.stopButton = button('Stop', 'Stop the program and shut the throttle', onStop, 'node-delete');
    actions.append(this.startButton, this.stopButton);

    const line = (label: string): TextCell => {
      const row = el('div', 'readout');
      const value = el('span', 'readout-value', '—');
      row.append(el('span', 'readout-label', label), value);
      this.element.append(row);
      return new TextCell(value);
    };
    this.previewRow = el('label', 'readout burn-program-check');
    this.previewCheck = el('input');
    this.previewCheck.type = 'checkbox';
    this.previewCheck.checked = true;
    this.previewRow.append(this.previewCheck, el('span', 'readout-label', 'Show the path on the map before starting'));
    this.element.append(head, kinds, help, this.planEditor.element, this.bodyRow, this.accelRow, this.fieldRow, this.coastRow, this.planRow, this.escapeRow, this.sideRow, this.previewRow, actions);
    this.running = line('Running');
    this.left = line('Δv to go');
    this.time = line('Burn time left');
    this.phase = line('Phase');
    this.phaseRow = this.element.lastElementChild as HTMLElement;
    this.distance = line('Distance');
    this.distanceRow = this.element.lastElementChild as HTMLElement;
    const status = el('div', 'pump-status', '');
    this.status = new TextCell(status);
    this.element.append(status);
    // Typing a number must not fly the ship: keys stay in the field.
    this.field.addEventListener('keydown', (event) => event.stopPropagation());
    this.accelField.addEventListener('keydown', (event) => event.stopPropagation());
    this.bodySelect.addEventListener('keydown', (event) => event.stopPropagation());
    this.choose('plan');
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  /** Opens the window, with a program kind chosen if given (the node panel's "Burn automatically" opens on Burn the node). */
  show(kind?: BurnProgramKind): void {
    this.element.hidden = false;
    if (kind) this.choose(kind);
  }

  hide(): void {
    this.element.hidden = true;
  }

  private choose(kind: BurnProgramKind): void {
    this.kind = kind;
    const field = FIELD[kind];
    if (field) {
      this.fieldLabel.set(field.label);
      this.fieldUnit.set(field.unit);
      this.field.value = String(field.initial);
      this.cruiseTyped = false;
    }
    this.help.set(HELP[kind]);
    this.status.set('');
    this.refresh();
  }

  /** The program the window's choices describe now, or why it cannot start. */
  private chosenProgram(): BurnProgram | string {
    if (this.kind === 'plan') return this.planEditor.plan();
    return programFromChoice(this.kind, Number(this.field.value), this.escape.checked, this.retrograde.checked, {
      bodyId: this.bodySelect.value || null,
      noCoast: this.noCoast.checked,
      ...(this.interstellar ? { interstellar: { accelG: Number(this.accelField.value) } } : {}),
    });
  }

  /**
   * The program to draw on the map before it starts (2026-12-17): the window's choice while the window is open, the box is ticked
   * and nothing runs; null otherwise. The same object comes back while nothing changes, so the map's path is not worked out again.
   */
  preview(): BurnProgram | null {
    if (this.element.hidden || !this.previewCheck.checked || !this.input || this.input.readout || this.input.landed) return null;
    if (this.kind === 'node' && !this.input.hasNode) return null;
    const key = this.kind === 'plan' ? `plan|${this.planEditor.revision}` : `${this.kind}|${this.field.value}|${this.escape.checked}|${this.retrograde.checked}|${this.bodySelect.value}|${this.noCoast.checked}|${this.accelField.value}|${this.interstellar}`;
    if (key !== this.previewKey) {
      this.previewKey = key;
      const program = this.chosenProgram();
      this.previewProgram = typeof program === 'string' ? null : program;
    }
    return this.previewProgram;
  }

  private previewKey = '';
  private previewProgram: BurnProgram | null = null;

  /**
   * Whether a flight plan is being made on the map (2026-12-17, the user: "click on the map and the preview is shown and you click on
   * the preview to add a burn there"): the window is on Flight plan, its path is drawn and nothing runs.
   */
  planningOnMap(): boolean {
    return !this.element.hidden && this.kind === 'plan' && this.previewCheck.checked && this.input !== null && !this.input.readout && !this.input.landed;
  }

  /** A new plan from a click on the orbit: coast to the point at `atS`, then a burn there whose handles show on the map. */
  startPlanAt(atS: number): void {
    this.show('plan');
    this.previewCheck.checked = true;
    this.planEditor.startAt(atS);
  }

  /** A burn added where the plan's drawn path passes at `atS`; returns what was done, in words. */
  addPlanBurnAt(atS: number, timeline: PlanTimeline): string {
    return this.planEditor.addBurnAt(atS, timeline);
  }

  /** The plan's step whose handles the map shows, while planning on the map. */
  planNodeStep(): number | null {
    return this.planningOnMap() ? this.planEditor.nodeStep() : null;
  }

  /** A pull of the map handles on the chosen burn (m/s along prograde and radial out). */
  adjustPlanNode(progradeMS: number, radialMS: number): void {
    this.planEditor.adjustNode(progradeMS, radialMS);
  }

  /** The chosen plan burn's Δv size (m/s). */
  planNodeDeltaV(): number {
    return this.planEditor.chosenDeltaV();
  }

  /** The chosen burn moved to where the path passes at `atS`, if it can move. */
  movePlanNode(atS: number): void {
    this.planEditor.moveNode(atS);
  }

  planNodeMovable(): boolean {
    return this.planEditor.nodeMovable();
  }

  /** Removes a step of the plan being made (2026-12-18); returns what was done, in words. */
  removePlanStep(index: number): string {
    return this.planEditor.removeStep(index);
  }

  /** Removes every step of the plan being made (2026-12-18). */
  clearPlan(): void {
    this.planEditor.clear();
  }

  /** Each plan step's time on the drawn path, shown in its row (2026-12-17). */
  showPlanSpans(spans: readonly { readonly index: number; readonly spanS: number | null; readonly burnS: number }[]): void {
    this.planEditor.showSpans(spans);
  }

  /** Chooses the plan step whose handles the map shows. */
  selectPlanStep(index: number | null): void {
    this.planEditor.select(index);
  }

  private refresh(): void {
    for (const [kind, b] of this.kindButtons) b.classList.toggle('pump-from', kind === this.kind);
    this.planEditor.element.hidden = this.kind !== 'plan';
    this.fieldRow.hidden = FIELD[this.kind] === null || (this.kind === 'apoapsis' && this.escape.checked) || (this.kind === 'flipBurn' && this.noCoast.checked);
    this.bodyRow.hidden = this.kind !== 'flipBurn';
    this.coastRow.hidden = this.kind !== 'flipBurn';
    this.accelRow.hidden = this.kind !== 'flipBurn' || !this.interstellar;
    this.planRow.hidden = this.kind !== 'flipBurn' || !this.interstellar;
    this.escapeRow.hidden = this.kind !== 'apoapsis';
    this.sideRow.hidden = this.kind !== 'deltaV';
    this.update(this.input);
  }

  /** Redraws from the flown vessel; null hides the window. */
  update(input: BurnProgramPanelInput | null): void {
    this.input = input;
    if (!input) {
      this.element.hidden = true;
      return;
    }
    if (this.element.hidden) return;
    // The bodies to fly to (rebuilt only when the list changes), the target chosen first if it is a body.
    const key = input.bodies.map((body) => body.id).join(',');
    if (key !== this.bodiesKey) {
      const kept = this.bodySelect.value;
      this.bodiesKey = key;
      this.bodySelect.replaceChildren(...input.bodies.map((body) => Object.assign(el('option'), { value: body.id, textContent: body.name })));
      if (input.bodies.some((body) => body.id === kept)) this.bodySelect.value = kept;
      else if (input.targetBodyId) this.bodySelect.value = input.targetBodyId;
    }
    this.planEditor.setTargets(input.bodies, input.targetBodyId);
    // Milestone R: a body of another star turns the cruise field into a share of light speed and shows the planner's numbers.
    const chosen = this.kind === 'flipBurn' && this.bodySelect.value ? this.bodySelect.value : null;
    const accelMS2 = Number(this.accelField.value) * G0_MS2;
    const cruiseShare = Number(this.field.value);
    const planned = chosen ? input.trip(chosen, accelMS2 > 0 ? accelMS2 : G0_MS2, this.noCoast.checked || !(cruiseShare > 0 && cruiseShare < 1) ? null : cruiseShare * SPEED_OF_LIGHT_MS) : null;
    const interstellar = planned !== null;
    if (interstellar !== this.interstellar) {
      this.interstellar = interstellar;
      this.fieldLabel.set(interstellar ? 'Cruise' : FIELD.flipBurn!.label);
      this.fieldUnit.set(interstellar ? '× c' : FIELD.flipBurn!.unit);
      this.field.value = interstellar ? '0.5' : '0';
      this.cruiseTyped = interstellar;
      this.refresh();
      return;
    }
    const navLocked = input.relativisticNavigation === false;
    if (planned) this.plan.set(navLocked ? 'The trip planner to other stars comes with the Relativistic navigation research.' : tripWords(planned, accelMS2));
    if (this.kind === 'flipBurn' && !this.interstellar && !this.cruiseTyped && this.bodySelect.value) this.field.value = (Math.floor(input.fuelCruiseMS(this.bodySelect.value) / 100) / 10).toString();
    const readout = input.readout;
    const refusal = input.landed
      ? 'Not while landed'
      : this.kind === 'flipBurn' && this.interstellar && navLocked
        ? 'Research Relativistic navigation first'
      : this.kind === 'node' && !input.hasNode
        ? 'Place a maneuver node first'
        : this.kind === 'flipBurn' && !this.noCoast.checked && !(Number(this.field.value) > 0)
          ? this.interstellar
            ? 'Enter a cruise between 0 and 1 (a share of light speed)'
            : 'Not enough Δv to get there and stop'
          : this.kind === 'flipBurn' && this.interstellar && !(Number(this.accelField.value) > 0)
            ? 'Enter a push above 0 g'
            : this.kind === 'plan'
              ? planRefusal(this.planEditor.plan())
              : null;
    this.startButton.disabled = refusal !== null;
    this.startButton.textContent = readout ? 'Replace' : 'Start';
    this.stopButton.disabled = readout === null;
    if (refusal) this.status.set(refusal);
    else if (this.refusalShown) this.status.set('');
    this.refusalShown = refusal !== null;
    const flip = readout?.flip;
    const plan = readout?.plan;
    this.phaseRow.hidden = !flip && !plan;
    this.distanceRow.hidden = !flip && !(plan && plan.distanceM !== null);
    if (!readout) {
      this.running.set('None');
      this.left.set('—');
      this.time.set('—');
      return;
    }
    if (flip) {
      this.phase.set(flip.phase === 'coast' && flip.brakeInS !== null ? `Coast · brake in ${formatClock(Math.max(0, flip.brakeInS))}` : PHASE_WORDS[flip.phase]);
      this.distance.set(`${formatDistance(flip.distanceM)} · closing ${formatSpeed(flip.closingMS)}`);
    }
    if (plan && readout.program.kind === 'plan') {
      const step = readout.program.steps[plan.index];
      const inner = flip ? ` · ${PHASE_WORDS[flip.phase]}` : '';
      const waiting = plan.resting ? (plan.restEndInS !== null ? ` · acts in ${formatClock(Math.max(0, plan.restEndInS))}` : ' · engines off') : '';
      this.phase.set(`${step ? stepWords(step) : 'Done'}${inner}${waiting}`);
      if (!flip && plan.distanceM !== null) this.distance.set(`${formatDistance(plan.distanceM)} · closing ${formatSpeed(plan.closingMS ?? 0)}`);
    }
    this.running.set(programName(readout.program));
    this.left.set(formatSpeed(readout.leftMS));
    this.time.set(readout.waitS > 0 ? `starts in ${formatClock(readout.waitS)}` : readout.burnTimeS === null ? 'No engine' : formatClock(readout.burnTimeS));
  }
}

/** The planner's numbers in a few lines: the push it flies, top speed, ship and home time, and the propellant. */
export function tripWords(plan: TripPlan, askedMS2: number): string {
  const share = (speedMS: number): string => `${(speedMS / SPEED_OF_LIGHT_MS).toFixed(3)} c`;
  const held = askedMS2 > plan.maxAccelMS2 ? ` (the engines give only ${(plan.maxAccelMS2 / G0_MS2).toFixed(2)} g)` : '';
  const fuel =
    plan.propellant.kind === 'infinite'
      ? 'none needed'
      : plan.propellant.kind === 'noEngine'
        ? 'no engine for it'
        : plan.propellant.kind === 'enough'
          ? `${formatMass(plan.propellant.neededKg)} of ${formatMass(plan.propellant.haveKg)} on board`
          : `${formatMass(plan.propellant.neededKg)}, only ${formatMass(plan.propellant.haveKg)} on board: not possible with these engines`;
  return [
    `Push ${(plan.accelMS2 / G0_MS2).toFixed(2)} g${held}, brakes at ${(plan.brakeMS2 / G0_MS2).toFixed(2)} g`,
    `Top speed ${share(plan.topSpeedMS)}, γ ${plan.topGamma.toFixed(3)}`,
    `Ship time ${formatClock(plan.shipS)} · home time ${formatClock(plan.homeS)}`,
    `Propellant: ${fuel}`,
  ].join('\n');
}

const PHASE_WORDS: Readonly<Record<FlipPhase, string>> = {
  depart: 'Leaving this sphere',
  accelerate: 'Accelerating',
  coast: 'Coasting',
  brake: 'Flipped: braking',
};

/** A running program in words: "Raise apoapsis to 1,000 km". */
export function programName(program: BurnProgram): string {
  switch (program.kind) {
    case 'apoapsis':
      return program.escape ? 'Escape' : `Apoapsis to ${formatDistance(program.altitudeM)}`;
    case 'periapsis':
      return `Periapsis to ${formatDistance(program.altitudeM)}`;
    case 'deltaV':
      return `Δv ${program.side}`;
    case 'flipBurn':
      if (program.accelMS2 !== undefined) {
        const cruise = program.cruiseMS === undefined ? '' : `, cruise ${(program.cruiseMS / SPEED_OF_LIGHT_MS).toFixed(3)} c`;
        return `Flip and burn at ${(program.accelMS2 / G0_MS2).toFixed(2)} g${cruise}`;
      }
      return `Flip and burn${program.cruiseMS === undefined ? '' : `, cruise ${formatSpeed(program.cruiseMS)}`}`;
    case 'plan':
      return `Flight plan: step ${Math.min(program.index + 1, program.steps.length)} of ${program.steps.length}`;
    default:
      return BURN_PROGRAM_NAMES[program.kind];
  }
}

/** A plan's refusal for the window's status line, or null when it can start. */
function planRefusal(plan: BurnProgram | string): string | null {
  return typeof plan === 'string' ? plan : null;
}
