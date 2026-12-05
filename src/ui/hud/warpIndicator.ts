import type { Command } from '../../sim/world/commands';
import type { SimEvent } from '../../sim/world/events';
import type { WarpTargetKind } from '../../sim/world/state';
import { el, svg } from '../dom';
import { formatClock } from '../format';

/** Why a warp level was refused, as the sim's `warpRefused` event says. */
export type WarpRefusalReason = Extract<SimEvent, { type: 'warpRefused' }>['reason'];

/** What the indicator is drawn from. */
export interface WarpIndicatorInput {
  /** Every level's factor in order: the physics levels, then the rails levels. */
  readonly levels: readonly number[];
  /** How many of them are physics levels. */
  readonly physicsCount: number;
  readonly index: number;
  /** The factor the game is actually delivering, when it falls short of the level (Milestone 4 step B5). */
  readonly deliveredFactor?: number | null;
  /** A refusal to show for a few seconds, or null. */
  readonly refusal?: WarpRefusalReason | null;
  /** Where a "warp to" is heading, and how long until it gets there. */
  readonly target?: { readonly kind: WarpTargetKind; readonly inS: number } | null;
  /** The keys of the "warp to" buttons, for their tooltips. */
  readonly warpToKeys?: Readonly<Record<'apoapsis' | 'periapsis' | 'soi', string>>;
  /** True when the flown vessel is burning with burn-warp-only engines (`burnWarpOnly` from `sim/world/burnWarp`). */
  readonly burnWarpOnly?: boolean;
  /** A running burn program's end in words (2026-12-05), shown when no "warp to" is set: warp stops there. */
  readonly programText?: string | null;
}

export interface WarpArrow {
  readonly index: number;
  readonly factor: number;
  readonly kind: 'physics' | 'rails';
  /** Up to and including the current level. */
  readonly lit: boolean;
  /** Lit, but above what the game is delivering. */
  readonly notReached: boolean;
  readonly title: string;
}

export interface WarpIndicatorState {
  readonly arrows: readonly WarpArrow[];
  /** "1×", "4×", "1,000× rails"; the delivered factor when short of the level ("16× → 11×"). */
  readonly label: string;
  /** "BURN WARP" while the flown vessel is burning at a rails level, or null. */
  readonly burnWarpTag: string | null;
  readonly refusalText: string | null;
  /** "Warping to apoapsis · 00:12:30", or null. */
  readonly targetText: string | null;
}

const TARGET_WORDS: Readonly<Record<WarpTargetKind, string>> = {
  node: 'the burn',
  point: 'the chosen point',
  apoapsis: 'apoapsis',
  periapsis: 'periapsis',
  soi: 'the next sphere',
  event: 'the chosen event',
};

/** A warp factor in words: "4×", "1,000×". */
export const factorText = (factor: number): string => `${factor.toLocaleString('en-US')}×`;

/** Why a faster level was refused, for the indicator. Every reason has its words. */
export function warpRefusalText(reason: WarpRefusalReason): string {
  switch (reason) {
    case 'thrusting':
      return 'Not while the engine or RCS fires';
    case 'atmosphere':
      return 'Not inside the atmosphere';
    case 'noNode':
      return 'No node to warp to';
    case 'nodeBeyondSphere':
      return 'Node is past a sphere change';
    case 'noApoapsis':
      return 'No apoapsis ahead';
    case 'noPeriapsis':
      return 'No periapsis ahead';
    case 'noSoiChange':
      return 'No change of sphere ahead';
    case 'notAhead':
      return 'Not a point ahead';
    case 'burnNow':
      return 'Time to burn already';
    case 'landed':
      return 'Not while landed';
    case 'lostFirst':
      return 'It is lost before then';
    case 'flying':
      return 'Only from the tracking station';
    case 'ground':
      return 'Not this close to the ground';
    case 'parachute':
      return 'Not under an open parachute';
  }
}

/** The indicator's arrows, label and refusal from the warp state. */
export function warpIndicatorState(input: WarpIndicatorInput): WarpIndicatorState {
  const delivered = input.deliveredFactor ?? null;
  const arrows = input.levels.map((factor, index): WarpArrow => {
    const kind = index < input.physicsCount ? 'physics' : 'rails';
    const lit = index <= input.index;
    return {
      index,
      factor,
      kind,
      lit,
      notReached: lit && delivered !== null && factor > delivered,
      title: `${factorText(factor)} ${kind === 'physics' ? 'physics warp' : 'rails warp (no thrust, out of the air)'}`,
    };
  });
  const factor = input.levels[input.index] ?? 1;
  const isRails = input.index >= input.physicsCount;
  const isBurnWarp = isRails && input.burnWarpOnly === true;
  const kind = isRails && !isBurnWarp ? ' rails' : '';
  const label =
    delivered !== null && delivered < factor ? `${factorText(factor)} → ${factorText(Math.round(delivered * 10) / 10)}` : `${factorText(factor)}${kind}`;
  const target = input.target ?? null;
  return {
    arrows,
    label,
    burnWarpTag: isBurnWarp ? 'BURN WARP' : null,
    refusalText: input.refusal ? warpRefusalText(input.refusal) : null,
    targetText: target ? `To ${TARGET_WORDS[target.kind]} · ${formatClock(Math.max(0, target.inS))}` : (input.programText ?? null),
  };
}

/** The command a click on an arrow sends: that level, as the warp keys would ask for it. */
export const warpArrowCommand = (arrow: WarpArrow): Command => ({ type: 'setWarp', index: arrow.index });

/** A row of arrows, one per warp level, lit up to the current one, with the factor beside them. */
export class WarpIndicator {
  readonly element = el('div', 'warp-indicator');
  private readonly row = el('div', 'warp-arrows');
  private readonly label = el('span', 'warp-label');
  private readonly burnTag = el('span', 'warp-burn-tag');
  private readonly refusal = el('div', 'warp-refusal');
  private readonly targetLine = el('div', 'warp-target');
  private readonly warpTo = el('div', 'warp-to');
  private readonly warpToButtons = new Map<'apoapsis' | 'periapsis' | 'soi', HTMLButtonElement>();
  private buttons: HTMLButtonElement[] = [];
  private state: WarpIndicatorState | null = null;
  private lastKey = '';

  constructor(private readonly onCommand: (command: Command) => void) {
    const head = el('div', 'warp-head');
    head.append(this.row, this.label, this.burnTag);
    this.burnTag.hidden = true;
    for (const [kind, label, what] of [
      ['apoapsis', 'Ap', 'Warp to the next apoapsis'],
      ['periapsis', 'Pe', 'Warp to the next periapsis'],
      ['soi', 'SOI', 'Warp to the next change of sphere of influence'],
    ] as const) {
      const button = el('button', 'warp-to-button', label);
      button.type = 'button';
      button.tabIndex = -1;
      button.title = what;
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => this.onCommand({ type: 'setWarpTarget', kind }));
      this.warpToButtons.set(kind, button);
      this.warpTo.append(button);
    }
    // Milestone LF: a KSP-style dropdown: "Warp to ▾" opens the choices, and choosing one closes it.
    const toggle = el('button', 'warp-to-label warp-to-toggle', 'Warp to ▾');
    toggle.type = 'button';
    toggle.tabIndex = -1;
    toggle.addEventListener('mousedown', (event) => event.preventDefault());
    toggle.addEventListener('click', () => this.warpTo.classList.toggle('warp-to-open'));
    for (const button of this.warpToButtons.values()) button.addEventListener('click', () => this.warpTo.classList.remove('warp-to-open'));
    this.warpTo.prepend(toggle);
    this.element.append(head, this.warpTo, this.targetLine, this.refusal);
    this.refusal.hidden = true;
    this.targetLine.hidden = true;
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', 'Time warp');
  }

  private build(count: number): void {
    this.row.replaceChildren();
    this.buttons = [];
    for (let index = 0; index < count; index += 1) {
      const button = el('button', 'warp-arrow');
      button.type = 'button';
      button.tabIndex = -1;
      const shape = svg('svg', { viewBox: '0 0 10 12', 'aria-hidden': 'true' });
      shape.append(svg('path', { d: 'M 1 1 L 9 6 L 1 11 Z' }));
      button.append(shape);
      // Keep keyboard focus off the button, so Space still stages.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        const arrow = this.state?.arrows[index];
        if (arrow) this.onCommand(warpArrowCommand(arrow));
      });
      this.buttons.push(button);
      this.row.append(button);
    }
  }

  update(input: WarpIndicatorInput): void {
    const state = warpIndicatorState(input);
    this.state = state;
    const key = `${state.label}|${state.burnWarpTag}|${state.refusalText}|${state.targetText}|${JSON.stringify(input.warpToKeys ?? null)}|${state.arrows.map((arrow) => `${arrow.lit ? 1 : 0}${arrow.notReached ? 1 : 0}`).join('')}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (this.buttons.length !== state.arrows.length) this.build(state.arrows.length);
    state.arrows.forEach((arrow, index) => {
      const button = this.buttons[index]!;
      button.className = `warp-arrow warp-${arrow.kind}${arrow.lit ? ' warp-lit' : ''}${arrow.notReached ? ' warp-short' : ''}`;
      button.title = arrow.title;
      button.setAttribute('aria-label', arrow.title);
      button.setAttribute('aria-pressed', String(arrow.index === input.index));
    });
    this.label.textContent = state.label;
    this.burnTag.hidden = state.burnWarpTag === null;
    this.burnTag.textContent = state.burnWarpTag ?? '';
    this.element.classList.toggle('warp-burn-warp', state.burnWarpTag !== null);
    this.refusal.hidden = state.refusalText === null;
    this.refusal.textContent = state.refusalText ?? '';
    this.targetLine.hidden = state.targetText === null;
    this.targetLine.textContent = state.targetText ?? '';
    for (const [kind, button] of this.warpToButtons) {
      const key = input.warpToKeys?.[kind];
      const base = kind === 'soi' ? 'Warp to the next change of sphere of influence' : `Warp to the next ${kind}`;
      button.title = key ? `${base} (${key})` : base;
    }
  }
}
