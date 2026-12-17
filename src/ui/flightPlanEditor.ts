import type { PlanAim, PlanProgram, PlanStep, PlanStepProgram, PlanUntil } from '../sim/world/burnPlan';
import { MAX_PLAN_STEPS } from '../sim/world/burnPlan';
import { el } from './dom';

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
  deltaV: { label: 'Δv burned', unit: 'm/s', si: 1, burn: true, coast: false },
  speedAbove: { label: 'Speed to target above', unit: 'km/s', si: 1000, burn: true, coast: true },
  speedBelow: { label: 'Speed to target below', unit: 'km/s', si: 1000, burn: true, coast: true },
  within: { label: 'Within distance of target', unit: 'km', si: 1000, burn: true, coast: true },
  brakePoint: { label: 'Time to brake (next step)', unit: '', si: null, burn: false, coast: true },
};

const STEP_WORDS: Readonly<Record<StepKind, string>> = {
  burn: 'Burn',
  coast: 'Coast',
  brake: 'Brake to stop at target',
  program: 'Program',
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
});

/** The ready-made plans. */
export const TEMPLATES: readonly { readonly name: string; readonly help: string; readonly steps: () => DraftStep[] }[] = [
  {
    name: 'Flip at halfway',
    help: 'Full thrust toward the target to the halfway point, flip, brake to a stop at the target, then circularize.',
    steps: () => [{ ...blankStep('burn'), until: 'halfway' }, blankStep('brake'), blankStep('program')],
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
  if (step.kind === 'program') return false;
  if (step.until !== 'time' && step.until !== 'deltaV') return true;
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
      if (words.si === null) until = { kind: draft.until } as PlanUntil;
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

/** A short line for a step, for the running readout ("Burn toward the target, 100%, until halfway"). */
export function stepWords(step: PlanStep): string {
  switch (step.kind) {
    case 'burn':
      return `Burn ${AIM_WORDS[step.aim].toLowerCase()}, ${Math.round(step.throttle * 100)}%`;
    case 'coast':
      return 'Coast';
    case 'brake':
      return 'Brake to stop at the target';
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
        this.render();
      }));
    }
    const add = smallButton('+ Add step', 'Add a step at the end', () => {
      if (this.steps.length >= MAX_PLAN_STEPS) return;
      this.steps.push(blankStep('burn'));
      this.render();
    });
    this.element.append(targetRow, templates, this.list, add);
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

  private render(): void {
    this.changed();
    const rows = this.steps.map((step, at) => this.row(step, at));
    this.list.replaceChildren(...rows);
  }

  private row(step: DraftStep, at: number): HTMLElement {
    const row = el('div', 'plan-step');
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
    head.append(
      el('span', 'plan-step-number', `${at + 1}`),
      kind,
      smallButton('↑', 'Move up', () => this.move(at, -1), at === 0),
      smallButton('↓', 'Move down', () => this.move(at, 1), at === this.steps.length - 1),
      smallButton('×', 'Remove this step', () => {
        this.steps.splice(at, 1);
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
    const set = (key: 'throttle' | 'untilValue' | 'stopKm' | 'programValue') => (value: string): void => {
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
      const kinds = (Object.keys(UNTIL_WORDS) as UntilKind[]).filter((id) => (step.kind === 'burn' ? UNTIL_WORDS[id].burn : UNTIL_WORDS[id].coast));
      field('Until', select(kinds.map((id) => [id, UNTIL_WORDS[id].label] as const), step.until, (value) => {
        step.until = value;
        this.render();
      }));
      const words = UNTIL_WORDS[step.until];
      if (words.si !== null) field('Value', numberInput(step.untilValue, set('untilValue')), words.unit);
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

  private move(at: number, by: number): void {
    const to = at + by;
    if (to < 0 || to >= this.steps.length) return;
    const [step] = this.steps.splice(at, 1);
    this.steps.splice(to, 0, step!);
    this.render();
  }
}
