import type { PlanAim, PlanProgram, PlanStep, PlanStepProgram, PlanUntil } from '../sim/world/burnPlan';
import { MAX_PLAN_STEPS, nodeStepMS } from '../sim/world/burnPlan';
import { el } from './dom';
import { formatSpan } from './partMenu';
import { planStepCss } from '../render/mapView/planColors';

/**
 * The flight plan editor (2026-12-17), inside the burn program window: a target and a list of steps the ship flies one after the
 * other (`sim/world/burnPlan.ts`). Each step is a burn (direction, throttle, when to stop), a coast (when to stop), a guided brake
 * at the target, or one of the single programs (Circularize for the insertion, Escape...). Two ready-made plans fill the list; every
 * field can then be changed. The window draws the plan's path on the map before it starts.
 */

export type StepKind = PlanStep['kind'];
export type UntilKind = PlanUntil['kind'];
export type ProgramChoice = 'circularize' | 'escape' | 'apoapsis' | 'periapsis' | 'prograde' | 'retrograde';

/** One step as the editor holds it: every field as typed, so switching a step's kind keeps the others. */
export interface DraftStep {
  kind: StepKind;
  aim: PlanAim;
  /** Throttle, percent. */
  throttle: string;
  until: UntilKind;
  /** The end's number, in the unit `UNTIL_WORDS` gives. */
  untilValue: string;
  /** A brake step's stop distance from the target's center (km); empty: the usual arrival distance. */
  stopKm: string;
  program: ProgramChoice;
  /** Raise apoapsis / lower periapsis (km) or Δv (m/s). */
  programValue: string;
  /** A node step's Δv along prograde and radial out (m/s), set with its handles on the map. */
  progradeMS: string;
  radialMS: string;
}

export const AIM_WORDS: Readonly<Record<PlanAim, string>> = {
  toTarget: 'Toward the target',
  targetRetrograde: 'Against motion to target',
  targetPrograde: 'With motion to target',
  fromTarget: 'Away from the target',
  prograde: 'Prograde',
  retrograde: 'Retrograde',
  radialOut: 'Radial out',
  radialIn: 'Radial in',
};

/** Each end in words, its unit, and what one unit is in SI (null: no number). */
export const UNTIL_WORDS: Readonly<Record<UntilKind, { label: string; unit: string; si: number | null; burn: boolean; coast: boolean }>> = {
  halfway: { label: 'Halfway to the target', unit: '', si: null, burn: true, coast: true },
  share: { label: 'Part of the way to target', unit: '%', si: 0.01, burn: true, coast: true },
  time: { label: 'Time passed', unit: 'min', si: 60, burn: true, coast: true },
  at: { label: 'The point picked on the map', unit: '', si: null, burn: true, coast: true },
  deltaV: { label: 'Δv burned', unit: 'm/s', si: 1, burn: true, coast: false },
  speedAbove: { label: 'Speed to target above', unit: 'km/s', si: 1000, burn: true, coast: true },
  speedBelow: { label: 'Speed to target below', unit: 'km/s', si: 1000, burn: true, coast: true },
  within: { label: 'Within distance of target', unit: 'km', si: 1000, burn: true, coast: true },
  brakePoint: { label: 'Time to brake (next step)', unit: '', si: null, burn: true, coast: true },
};

const STEP_WORDS: Readonly<Record<StepKind, string>> = {
  burn: 'Burn',
  coast: 'Coast',
  brake: 'Brake to stop at target',
  program: 'Program',
  node: 'Node burn (handles on the map)',
};

const PROGRAM_WORDS: Readonly<Record<ProgramChoice, { label: string; unit: string }>> = {
  circularize: { label: 'Circularize (insertion)', unit: '' },
  escape: { label: 'Escape this sphere', unit: '' },
  apoapsis: { label: 'Raise apoapsis to', unit: 'km' },
  periapsis: { label: 'Lower periapsis to', unit: 'km' },
  prograde: { label: 'Δv prograde', unit: 'm/s' },
  retrograde: { label: 'Δv retrograde', unit: 'm/s' },
};

export const blankStep = (kind: StepKind = 'burn'): DraftStep => ({
  kind,
  aim: 'toTarget',
  throttle: '100',
  until: kind === 'coast' ? 'brakePoint' : 'halfway',
  untilValue: '10',
  stopKm: '',
  program: 'circularize',
  programValue: '100',
  progradeMS: '0',
  radialMS: '0',
});

/** The ready-made plans. */
export const TEMPLATES: readonly { readonly name: string; readonly help: string; readonly steps: () => DraftStep[] }[] = [
  {
    name: 'Flip at halfway',
    help: 'Full thrust toward the target until the brake must start (a little before halfway, a safety margin so it does not overshoot), flip, brake to a stop at the target, then circularize.',
    steps: () => [{ ...blankStep('burn'), until: 'brakePoint' }, blankStep('brake'), blankStep('program')],
  },
  {
    name: 'Burn, coast, brake',
    help: 'Full thrust toward the target for the first quarter of the way, coast with the engines off (the nose turned ahead, small drift fixes on the way), brake at the last moment, then circularize.',
    steps: () => [{ ...blankStep('burn'), until: 'share', untilValue: '25' }, blankStep('coast'), blankStep('brake'), blankStep('program')],
  },
];

/** Whether a step needs a target (the sim's rule, worked from the draft). */
function draftNeedsTarget(step: DraftStep): boolean {
  if (step.kind === 'brake') return true;
  if (step.kind === 'program' || step.kind === 'node') return false;
  if (step.until !== 'time' && step.until !== 'deltaV' && step.until !== 'at') return true;
  return step.kind === 'burn' && (step.aim === 'toTarget' || step.aim === 'fromTarget' || step.aim === 'targetPrograde' || step.aim === 'targetRetrograde');
}

/** The plan the drafts describe, or why it cannot be flown (in words, with the step's number). */
export function planFromDraft(targetId: string | null, drafts: readonly DraftStep[]): PlanProgram | string {
  if (drafts.length === 0) return 'Add a step (or choose a ready-made plan)';
  if (drafts.length > MAX_PLAN_STEPS) return `At most ${MAX_PLAN_STEPS} steps`;
  const steps: PlanStep[] = [];
  for (const [at, draft] of drafts.entries()) {
    const name = `Step ${at + 1}`;
    if (draftNeedsTarget(draft) && !targetId) return `${name} needs a target: choose one above`;
    const step = stepFromDraft(draft);
    if (typeof step === 'string') return `${name}: ${step}`;
    steps.push(step);
  }
  return { kind: 'plan', ...(targetId ? { targetId } : {}), steps, index: 0 };
}

function stepFromDraft(draft: DraftStep): PlanStep | string {
  const throttle = Number(draft.throttle) / 100;
  const throttleOk = Number.isFinite(throttle) && throttle > 0 && throttle <= 1;
  switch (draft.kind) {
    case 'burn':
    case 'coast': {
      const words = UNTIL_WORDS[draft.until];
      if (draft.kind === 'burn' && !words.burn) return `"${words.label}" is for a coast`;
      if (draft.kind === 'coast' && !words.coast) return `"${words.label}" is for a burn`;
      let until: PlanUntil;
      if (draft.until === 'at') {
        const atS = Number(draft.untilValue);
        if (!Number.isFinite(atS)) return 'pick its point on the map again';
        until = { kind: 'at', s: atS };
      } else if (words.si === null) until = { kind: draft.until } as PlanUntil;
      else {
        const value = Number(draft.untilValue);
        if (!Number.isFinite(value) || value <= 0) return `enter a ${words.label.toLowerCase()} above 0`;
        const si = value * words.si;
        if (draft.until === 'share' && si >= 1) return 'enter a part of the way below 100%';
        until =
          draft.until === 'time'
            ? { kind: 'time', s: si }
            : draft.until === 'within'
              ? { kind: 'within', m: si }
              : draft.until === 'share'
                ? { kind: 'share', share: si }
                : ({ kind: draft.until, ms: si } as PlanUntil);
      }
      if (draft.kind === 'coast') return { kind: 'coast', until };
      if (!throttleOk) return 'throttle between 1 and 100%';
      return { kind: 'burn', aim: draft.aim, throttle, until };
    }
    case 'brake': {
      if (!throttleOk) return 'throttle between 1 and 100%';
      if (draft.stopKm.trim() === '') return { kind: 'brake', throttle };
      const stopKm = Number(draft.stopKm);
      if (!Number.isFinite(stopKm) || stopKm <= 0) return 'enter a stop distance above 0 (or leave it empty)';
      return { kind: 'brake', throttle, stopM: stopKm * 1000 };
    }
    case 'program': {
      const program = programFromDraft(draft);
      return typeof program === 'string' ? program : { kind: 'program', program };
    }
    case 'node': {
      if (!throttleOk) return 'throttle between 1 and 100%';
      const progradeMS = Number(draft.progradeMS);
      const radialMS = Number(draft.radialMS);
      if (!Number.isFinite(progradeMS) || !Number.isFinite(radialMS)) return 'enter a number of m/s';
      return { kind: 'node', progradeMS, radialMS, throttle };
    }
  }
}

function programFromDraft(draft: DraftStep): PlanStepProgram | string {
  if (draft.program === 'circularize') return { kind: 'circularize' };
  if (draft.program === 'escape') return { kind: 'apoapsis', altitudeM: 0, escape: true };
  const value = Number(draft.programValue);
  if (!Number.isFinite(value)) return 'enter a number';
  if (draft.program === 'apoapsis' || draft.program === 'periapsis') return { kind: draft.program, altitudeM: value * 1000 };
  return value > 0 ? { kind: 'deltaV', side: draft.program, leftMS: value } : 'enter a Δv above 0';
}

/**
 * How long a step takes on the plan's path, in words (2026-12-17): "12 min", or with the engine's part when it runs for less
 * than all of it ("2.1 h, engine 1.6 h", as a brake step that turns first). Empty when the path ends before the step does.
 */
export function stepSpanWords(spanS: number | null, burnS: number): string {
  if (spanS === null) return burnS > 0 ? `engine ${formatSpan(burnS)} so far` : '';
  const whole = formatSpan(Math.max(0, spanS));
  if (burnS <= 0 || burnS >= spanS * 0.98) return whole;
  return `${whole}, engine ${formatSpan(burnS)}`;
}

/** A short line for a step, for the running readout ("Burn toward the target, 100%, until halfway"). */
export function stepWords(step: PlanStep): string {
  switch (step.kind) {
    case 'burn':
      return `Burn ${AIM_WORDS[step.aim].toLowerCase()}, ${Math.round(step.throttle * 100)}%`;
    case 'coast':
      return 'Coast';
    case 'brake':
      return 'Brake to stop at the target';
    case 'node':
      return `Node burn, ${Math.round(nodeStepMS(step))} m/s`;
    case 'program':
      switch (step.program.kind) {
        case 'circularize':
          return 'Circularize';
        case 'apoapsis':
          return step.program.escape ? 'Escape' : 'Raise apoapsis';
        case 'periapsis':
          return 'Lower periapsis';
        case 'deltaV':
          return `Δv ${step.program.side}`;
        case 'flipBurn':
          return 'Flip and burn';
        case 'node':
          return 'Burn the node';
      }
  }
}

/** Where a plan's path says each step began (world time, s, by step number), and when the plan ended (null: not on the path). */
export interface PlanTimeline {
  readonly starts: readonly number[];
  readonly endS: number | null;
}

/** A coast that ends at a point picked on the map (world time, s). */
const coastUntil = (atS: number): DraftStep => ({ ...blankStep('coast'), until: 'at', untilValue: String(atS) });
const nodeDraft = (): DraftStep => blankStep('node');

/**
 * When each step of a drawn plan starts, from the path's step marks (`index`: the step running from `timeS` on; the step count when
 * the plan is over). A step the path never reached starts at infinity, so no click lands in it.
 */
export function planTimeline(marks: readonly { readonly index: number; readonly timeS: number }[], stepCount: number): PlanTimeline {
  const starts: number[] = Array.from({ length: stepCount }, () => Number.POSITIVE_INFINITY);
  let endS: number | null = null;
  for (const mark of marks) {
    if (mark.index >= stepCount) endS ??= mark.timeS;
    else starts[mark.index] = Math.min(starts[mark.index]!, mark.timeS);
  }
  // Steps passed within one tick start when the next step does.
  for (let index = stepCount - 2; index >= 0; index -= 1) {
    if (starts[index] === Number.POSITIVE_INFINITY && Number.isFinite(starts[index + 1]!)) starts[index] = starts[index + 1]!;
  }
  if (endS !== null) for (let index = 0; index < stepCount; index += 1) if (!Number.isFinite(starts[index]!)) starts[index] = endS;
  return { starts, endS };
}

/**
 * The drafts without step `at` (2026-12-18, the user: "add ability to delete a plan or delete a step in the plan"). A burn picked on
 * the map goes with the coast that led to its point, when nothing else needs that coast (the step after it is a coast too, or there is
 * none). Returns the new drafts, which steps went, and what was done in words; or why nothing could be.
 */
export function removeDraftStep(drafts: readonly DraftStep[], at: number): { drafts: DraftStep[]; from: number; count: number; words: string } | string {
  const step = drafts[at];
  if (!step) return 'There is no such step';
  const before = drafts[at - 1];
  const after = drafts[at + 1];
  const withCoast = step.kind === 'node' && before?.kind === 'coast' && before.until === 'at' && (!after || after.kind === 'coast');
  const from = withCoast ? at - 1 : at;
  const count = withCoast ? 2 : 1;
  const copy = drafts.map((entry) => ({ ...entry }));
  copy.splice(from, count);
  return { drafts: copy, from, count, words: withCoast ? `Step ${at + 1} and the coast to it removed` : `Step ${at + 1} removed` };
}

/**
 * The drafts with a node burn added where the path passes at `atS` (2026-12-17, the user: "click on the preview to add a burn
 * there"): inside a coast, the coast is cut there; after the plan's end, a coast to there is added first; inside a step that burns,
 * the new burn follows that step. Returns the new drafts and the node step's number, or why it cannot be added.
 */
export function insertBurnAt(drafts: readonly DraftStep[], timeline: PlanTimeline, atS: number): { drafts: DraftStep[]; node: number; words: string } | string {
  const copy = drafts.map((step) => ({ ...step }));
  let at = -1;
  timeline.starts.forEach((startS, index) => {
    if (startS <= atS) at = index;
  });
  if (timeline.endS !== null && atS >= timeline.endS) at = copy.length;
  if (at < 0) at = 0;
  if (at >= copy.length) {
    const fromS = timeline.endS ?? timeline.starts[timeline.starts.length - 1] ?? atS;
    const added = atS - fromS > 1 ? [coastUntil(atS), nodeDraft()] : [nodeDraft()];
    if (copy.length + added.length > MAX_PLAN_STEPS) return `A plan holds at most ${MAX_PLAN_STEPS} steps`;
    copy.push(...added);
    return { drafts: copy, node: copy.length - 1, words: `Burn added as step ${copy.length}` };
  }
  const step = copy[at]!;
  if (step.kind !== 'coast') {
    if (copy.length + 1 > MAX_PLAN_STEPS) return `A plan holds at most ${MAX_PLAN_STEPS} steps`;
    copy.splice(at + 1, 0, nodeDraft());
    return { drafts: copy, node: at + 1, words: `The engines run there, so the burn goes after step ${at + 1}` };
  }
  // A coast cut at the point: to there, the burn, then the rest of the coast (a time end keeps only what is left of it).
  const rest: DraftStep[] = [];
  if (step.until === 'time') {
    const leftMin = Number(step.untilValue) - (atS - (timeline.starts[at] ?? atS)) / 60;
    if (leftMin > 1 / 60) rest.push({ ...step, untilValue: String(Math.round(leftMin * 1000) / 1000) });
  } else if (!(step.until === 'at' && Number(step.untilValue) <= atS)) rest.push(step);
  if (copy.length - 1 + 2 + rest.length > MAX_PLAN_STEPS) return `A plan holds at most ${MAX_PLAN_STEPS} steps`;
  copy.splice(at, 1, coastUntil(atS), nodeDraft(), ...rest);
  return { drafts: copy, node: at + 1, words: `Burn added as step ${at + 2}` };
}

/** A select of fixed choices. */
function select<T extends string>(choices: readonly (readonly [T, string])[], value: T, onChange: (value: T) => void): HTMLSelectElement {
  const element = el('select', 'burn-program-input plan-input');
  for (const [id, label] of choices) element.append(Object.assign(el('option'), { value: id, textContent: label }));
  element.value = value;
  element.addEventListener('change', () => onChange(element.value as T));
  element.addEventListener('keydown', (event) => event.stopPropagation());
  return element;
}

function numberInput(value: string, onInput: (value: string) => void, placeholder = ''): HTMLInputElement {
  const element = el('input', 'burn-program-input plan-number');
  element.type = 'number';
  element.step = 'any';
  element.value = value;
  element.placeholder = placeholder;
  element.addEventListener('input', () => onInput(element.value));
  element.addEventListener('keydown', (event) => event.stopPropagation());
  return element;
}

function smallButton(label: string, title: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const element = el('button', 'node-button plan-small', label);
  element.type = 'button';
  element.tabIndex = -1;
  element.title = title;
  element.disabled = disabled;
  element.addEventListener('mousedown', (event) => event.preventDefault());
  element.addEventListener('click', onClick);
  return element;
}

export class FlightPlanEditor {
  readonly element = el('div', 'flight-plan');
  private readonly targetSelect: HTMLSelectElement;
  private readonly list = el('div', 'plan-steps');
  private steps: DraftStep[] = TEMPLATES[0]!.steps();
  private targetsKey = '';
  /** Bumped on every change, so the window knows the plan (and its path) changed. */
  revision = 0;
  /** The step chosen for the map's handles (a node step), or null. */
  private selected: number | null = null;
  /** Each row's time on the drawn path (2026-12-17), filled in by `showSpans`. */
  private spanTexts: HTMLElement[] = [];

  constructor() {
    const targetRow = el('label', 'readout burn-program-field');
    this.targetSelect = el('select', 'burn-program-input');
    this.targetSelect.addEventListener('change', () => this.changed());
    this.targetSelect.addEventListener('keydown', (event) => event.stopPropagation());
    targetRow.append(el('span', 'readout-label', 'Target'), this.targetSelect);
    const templates = el('div', 'burn-program-kinds');
    templates.append(el('span', 'readout-label', 'Ready-made:'));
    for (const template of TEMPLATES) {
      templates.append(smallButton(template.name, template.help, () => {
        this.steps = template.steps();
        this.selected = null;
        this.render();
      }));
    }
    const add = smallButton('+ Add step', 'Add a step at the end', () => {
      if (this.steps.length >= MAX_PLAN_STEPS) return;
      this.steps.push(blankStep('burn'));
      this.render();
    });
    // 2026-12-18 (the user: "add ability to delete a plan or delete a step in the plan").
    const clear = smallButton('Delete plan', 'Remove every step of the plan', () => this.clear());
    const buttons = el('div', 'burn-program-kinds');
    buttons.append(add, clear);
    this.element.append(targetRow, templates, this.list, buttons);
    this.render();
  }

  /** The bodies the plan may go to (rebuilt only when the list changes), the map's target chosen first. */
  setTargets(bodies: readonly { readonly id: string; readonly name: string }[], targetBodyId: string | null): void {
    const key = bodies.map((body) => body.id).join(',');
    if (key === this.targetsKey) return;
    const kept = this.targetSelect.value;
    this.targetsKey = key;
    this.targetSelect.replaceChildren(
      Object.assign(el('option'), { value: '', textContent: 'None' }),
      ...bodies.map((body) => Object.assign(el('option'), { value: body.id, textContent: body.name })),
    );
    if (bodies.some((body) => body.id === kept)) this.targetSelect.value = kept;
    else if (targetBodyId && bodies.some((body) => body.id === targetBodyId)) this.targetSelect.value = targetBodyId;
    else this.targetSelect.value = bodies[0]?.id ?? '';
    this.changed();
  }

  /** The plan as it stands, or why it cannot start. */
  plan(): PlanProgram | string {
    return planFromDraft(this.targetSelect.value || null, this.steps);
  }

  private changed(): void {
    this.revision += 1;
  }

  /** The node step whose handles the map shows, or null. */
  nodeStep(): number | null {
    return this.selected !== null && this.steps[this.selected]?.kind === 'node' ? this.selected : null;
  }

  /** A node step's Δv along prograde and radial out (m/s), or null. */
  nodeDeltaV(index: number): { progradeMS: number; radialMS: number } | null {
    const step = this.steps[index];
    if (step?.kind !== 'node') return null;
    return { progradeMS: Number(step.progradeMS) || 0, radialMS: Number(step.radialMS) || 0 };
  }

  /** A new plan from a click on the orbit: coast to that point, then a node burn there to set with its handles. */
  startAt(atS: number): void {
    this.steps = [coastUntil(atS), nodeDraft()];
    this.selected = 1;
    this.render();
  }

  /** A burn added where the plan's path passes at `atS` (see `insertBurnAt`); returns what was done, in words. */
  addBurnAt(atS: number, timeline: PlanTimeline): string {
    const result = insertBurnAt(this.steps, timeline, atS);
    if (typeof result === 'string') return result;
    this.steps = result.drafts;
    this.selected = result.node;
    this.render();
    return result.words;
  }

  /** The selected node step's Δv changed by a pull of its handles (m/s). */
  adjustNode(progradeMS: number, radialMS: number): void {
    const index = this.nodeStep();
    if (index === null) return;
    const step = this.steps[index]!;
    // Kept to a thousandth (was a tenth, 2026-12-18), so a slow pull's small changes add up.
    const round = (value: number): string => String(Math.round(value * 1000) / 1000);
    step.progradeMS = round((Number(step.progradeMS) || 0) + progradeMS);
    step.radialMS = round((Number(step.radialMS) || 0) + radialMS);
    this.render();
  }

  /** The chosen node step's Δv size (m/s), 0 with none (2026-12-18). */
  chosenDeltaV(): number {
    const index = this.nodeStep();
    const dv = index === null ? null : this.nodeDeltaV(index);
    return dv ? Math.hypot(dv.progradeMS, dv.radialMS) : 0;
  }

  /** The selected node step moved to where the path passes at `atS`, when the coast before it ends at a picked point. */
  moveNode(atS: number): void {
    const index = this.nodeStep();
    const before = index === null ? undefined : this.steps[index - 1];
    if (before?.kind !== 'coast' || before.until !== 'at') return;
    before.untilValue = String(atS);
    this.render();
  }

  /** Whether the selected node step can be moved along the path (the coast before it ends at a picked point). */
  nodeMovable(): boolean {
    const index = this.nodeStep();
    const before = index === null ? undefined : this.steps[index - 1];
    return before?.kind === 'coast' && before.until === 'at';
  }

  /** Chooses the step whose handles the map shows (a node step). */
  select(index: number | null): void {
    if (index === this.selected) return;
    this.selected = index;
    this.render();
  }

  /** Shows each step's time on the plan's drawn path, and its engine's, in its row (text only, so typing is not disturbed). */
  showSpans(spans: readonly { readonly index: number; readonly spanS: number | null; readonly burnS: number }[]): void {
    const byIndex = new Map(spans.map((span) => [span.index, span]));
    this.spanTexts.forEach((text, index) => {
      const span = byIndex.get(index);
      const words = span ? stepSpanWords(span.spanS, span.burnS) : '';
      if (text.textContent !== words) text.textContent = words;
      text.title = words ? 'How long this step takes on the drawn path (and how long its engine runs)' : '';
    });
  }

  private render(): void {
    this.changed();
    this.spanTexts = [];
    const rows = this.steps.map((step, at) => this.row(step, at));
    this.list.replaceChildren(...rows);
  }

  private row(step: DraftStep, at: number): HTMLElement {
    const row = el('div', 'plan-step');
    // Its color on the map's path (2026-12-18).
    row.style.borderLeft = `3px solid ${planStepCss(at)}`;
    if (step.kind === 'node') {
      row.classList.toggle('plan-step-selected', at === this.selected);
      row.title = 'Its handles show on the map while it is chosen';
      row.addEventListener('mousedown', () => this.select(at));
    }
    const head = el('div', 'plan-step-head');
    const kind = select(
      (Object.keys(STEP_WORDS) as StepKind[]).map((id) => [id, STEP_WORDS[id]] as const),
      step.kind,
      (value) => {
        step.kind = value;
        if (value === 'coast' && !UNTIL_WORDS[step.until].coast) step.until = 'brakePoint';
        if (value === 'burn' && !UNTIL_WORDS[step.until].burn) step.until = 'halfway';
        this.render();
      },
    );
    const time = el('span', 'plan-step-time', '');
    this.spanTexts.push(time);
    const number = el('span', 'plan-step-number', `${at + 1}`);
    number.style.color = planStepCss(at);
    head.append(
      number,
      kind,
      time,
      smallButton('↑', 'Move up', () => this.move(at, -1), at === 0),
      smallButton('↓', 'Move down', () => this.move(at, 1), at === this.steps.length - 1),
      smallButton('×', 'Remove this step', () => {
        this.steps.splice(at, 1);
        if (this.selected !== null && this.selected >= at) this.selected = this.selected === at ? null : this.selected - 1;
        this.render();
      }),
    );
    row.append(head);
    const field = (label: string, input: HTMLElement, unit = ''): void => {
      const line = el('label', 'readout burn-program-field plan-field');
      line.append(el('span', 'readout-label', label), input);
      if (unit) line.append(el('span', 'readout-label plan-unit', unit));
      row.append(line);
    };
    const set = (key: 'throttle' | 'untilValue' | 'stopKm' | 'programValue' | 'progradeMS' | 'radialMS') => (value: string): void => {
      step[key] = value;
      this.changed();
    };
    if (step.kind === 'burn') {
      field('Direction', select((Object.keys(AIM_WORDS) as PlanAim[]).map((id) => [id, AIM_WORDS[id]] as const), step.aim, (value) => {
        step.aim = value;
        this.changed();
      }));
      field('Throttle', numberInput(step.throttle, set('throttle')), '%');
    }
    if (step.kind === 'burn' || step.kind === 'coast') {
      // A picked point can only come from the map, so that end is offered only where it is already set.
      const kinds = (Object.keys(UNTIL_WORDS) as UntilKind[]).filter(
        (id) => (step.kind === 'burn' ? UNTIL_WORDS[id].burn : UNTIL_WORDS[id].coast) && (id !== 'at' || step.until === 'at'),
      );
      field('Until', select(kinds.map((id) => [id, UNTIL_WORDS[id].label] as const), step.until, (value) => {
        step.until = value;
        this.render();
      }));
      const words = UNTIL_WORDS[step.until];
      if (words.si !== null) field('Value', numberInput(step.untilValue, set('untilValue')), words.unit);
      if (step.until === 'at') row.append(el('div', 'readout-label plan-note', 'Drag the next burn\'s ring along the path to move it'));
    }
    if (step.kind === 'node') {
      field('Prograde', numberInput(step.progradeMS, set('progradeMS')), 'm/s');
      field('Radial out', numberInput(step.radialMS, set('radialMS')), 'm/s');
      field('Throttle', numberInput(step.throttle, set('throttle')), '%');
      row.append(el('div', 'readout-label plan-note', 'Pull its handles on the map, as for a maneuver node'));
    }
    if (step.kind === 'brake') {
      field('Throttle', numberInput(step.throttle, set('throttle')), '%');
      field('Stop at', numberInput(step.stopKm, set('stopKm'), 'auto'), 'km');
    }
    if (step.kind === 'program') {
      field('Program', select((Object.keys(PROGRAM_WORDS) as ProgramChoice[]).map((id) => [id, PROGRAM_WORDS[id].label] as const), step.program, (value) => {
        step.program = value;
        this.render();
      }));
      const unit = PROGRAM_WORDS[step.program].unit;
      if (unit) field('Value', numberInput(step.programValue, set('programValue')), unit);
    }
    return row;
  }

  /** Removes every step (2026-12-18). */
  clear(): void {
    this.steps = [];
    this.selected = null;
    this.render();
  }

  /**
   * Removes step `at` (2026-12-18); a burn picked on the map goes with the coast that led to its point, when nothing else needs that
   * coast (the step after it is a coast too, or there is none). Returns what was done, in words.
   */
  removeStep(at: number): string {
    const removed = removeDraftStep(this.steps, at);
    if (typeof removed === 'string') return removed;
    const { from, count } = removed;
    this.steps = removed.drafts;
    if (this.selected !== null) {
      if (this.selected >= from && this.selected < from + count) this.selected = null;
      else if (this.selected >= from + count) this.selected -= count;
    }
    this.render();
    return removed.words;
  }

  private move(at: number, by: number): void {
    const to = at + by;
    if (to < 0 || to >= this.steps.length) return;
    const [step] = this.steps.splice(at, 1);
    this.steps.splice(to, 0, step!);
    if (this.selected === at) this.selected = to;
    else if (this.selected === to) this.selected = at;
    this.render();
  }
}
