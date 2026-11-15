import type { Command } from '../../sim/world/commands';
import type { SimEvent } from '../../sim/world/events';
import { el, svg } from '../dom';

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
  readonly refusalText: string | null;
}

/** A warp factor in words: "4×", "1,000×". */
export const factorText = (factor: number): string => `${factor.toLocaleString('en-US')}×`;

/** Why a faster level was refused, for the indicator. Every reason has its words. */
export function warpRefusalText(reason: WarpRefusalReason): string {
  switch (reason) {
    case 'thrusting':
      return 'Not while the engine runs';
    case 'atmosphere':
      return 'Not inside the atmosphere';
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
  const kind = input.index < input.physicsCount ? '' : ' rails';
  const label =
    delivered !== null && delivered < factor ? `${factorText(factor)} → ${factorText(Math.round(delivered * 10) / 10)}` : `${factorText(factor)}${kind}`;
  return { arrows, label, refusalText: input.refusal ? warpRefusalText(input.refusal) : null };
}

/** The command a click on an arrow sends: that level, as the warp keys would ask for it. */
export const warpArrowCommand = (arrow: WarpArrow): Command => ({ type: 'setWarp', index: arrow.index });

/** A row of arrows, one per warp level, lit up to the current one, with the factor beside them. */
export class WarpIndicator {
  readonly element = el('div', 'warp-indicator');
  private readonly row = el('div', 'warp-arrows');
  private readonly label = el('span', 'warp-label');
  private readonly refusal = el('div', 'warp-refusal');
  private buttons: HTMLButtonElement[] = [];
  private state: WarpIndicatorState | null = null;
  private lastKey = '';

  constructor(private readonly onCommand: (command: Command) => void) {
    const head = el('div', 'warp-head');
    head.append(this.row, this.label);
    this.element.append(head, this.refusal);
    this.refusal.hidden = true;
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
    const key = `${state.label}|${state.refusalText}|${state.arrows.map((arrow) => `${arrow.lit ? 1 : 0}${arrow.notReached ? 1 : 0}`).join('')}`;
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
    this.refusal.hidden = state.refusalText === null;
    this.refusal.textContent = state.refusalText ?? '';
  }
}
