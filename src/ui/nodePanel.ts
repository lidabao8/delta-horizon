import type { NodeComponent, NodePanelFigures } from '../app/nodeEditing';
import { el, TextCell } from './dom';
import { formatClock, formatDistance, formatSpeed } from './format';
import type { TargetApproach } from '../sim/world/targetApproach';

/** The node panel's text for a closest approach: "1.20 km in 00:12:30", or why there is none; null with no target vessel. */
export function approachText(approach: TargetApproach | null, nowS: number): string | null {
  if (!approach) return null;
  if (approach.kind === 'otherSphere') return 'Around another body';
  return `${formatDistance(approach.distanceM)} in ${formatClock(Math.max(0, approach.atS - nowS))}`;
}

/** What the node panel's buttons ask for. */
export interface NodePanelActions {
  /** Change one Δv component by a step in the given direction; Shift and Alt choose the step. */
  nudge(component: NodeComponent, sign: 1 | -1, modifiers: { shiftKey: boolean; altKey: boolean }): void;
  /** Move the node later (positive) or earlier by seconds. */
  shift(seconds: number): void;
  /** Move the node by whole orbits. */
  shiftOrbits(count: 1 | -1): void;
  remove(): void;
  close(): void;
  /** Warp until it is time to start the burn. */
  warpToNode(): void;
  /** Select the node before (−1) or after (1) this one in the chain. */
  select(by: 1 | -1): void;
  /** Add a node after this one, on the path its burn leaves. */
  addAfter(): void;
  /** The same burn one orbit later (Milestone UX). */
  copyAfter(): void;
  /** Start (or stop) a "Burn the node" program (2026-12-05). */
  burnAutomatically(): void;
  /** Show or hide the path the burn really flies, on the map (2026-12-05). */
  toggleRealPath(): void;
}

/** "in 00:12:30", or "00:00:05 ago" once passed. */
const timeText = (seconds: number): string => (seconds >= 0 ? formatClock(seconds) : `${formatClock(-seconds)} ago`);

/** A button that keeps keyboard focus where it was, so Space still stages. */
function button(label: string, title: string, onClick: (event: MouseEvent) => void, className = 'node-button'): HTMLButtonElement {
  const element = el('button', className, label);
  element.type = 'button';
  element.tabIndex = -1;
  element.title = title;
  element.addEventListener('mousedown', (event) => event.preventDefault());
  element.addEventListener('click', onClick);
  return element;
}

/** The maneuver node's panel beside the map: its figures, fine Δv steps, moving it in time, and deleting it. */
export class NodePanel {
  readonly element = el('div', 'node-panel');
  private readonly prograde: TextCell;
  private readonly radial: TextCell;
  private readonly total: TextCell;
  private readonly when: TextCell;
  private readonly burn: TextCell;
  private readonly start: TextCell;
  private readonly outcome: TextCell;
  /** The closest approach to the target vessel on the path after this node; its row shows only with a target vessel. */
  private readonly approach: TextCell;
  private readonly approachRow: HTMLElement;
  private readonly orbitButtons: HTMLButtonElement[] = [];
  private readonly title: TextCell;
  private readonly previous: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly add: HTMLButtonElement;
  private readonly copy: HTMLButtonElement;
  private readonly warpButton: HTMLButtonElement;
  private readonly autoButton: HTMLButtonElement;
  private readonly realPathButton: HTMLButtonElement;
  private readonly longWarning: HTMLElement;
  /** Extra controls added by later steps (warp to the node). */
  readonly extras = el('div', 'node-extras');

  constructor(actions: NodePanelActions) {
    this.element.hidden = true;
    const head = el('div', 'node-head');
    const title = el('span', 'node-title', 'Maneuver node');
    this.title = new TextCell(title);
    this.previous = button('‹', 'The node before this one', () => actions.select(-1), 'node-close');
    this.next = button('›', 'The node after this one', () => actions.select(1), 'node-close');
    head.append(title, this.previous, this.next, button('×', 'Close (the node stays)', () => actions.close(), 'node-close'));
    this.element.append(head);

    const stepper = (label: string, component: NodeComponent): TextCell => {
      const row = el('div', 'node-row');
      const value = el('span', 'node-value', '—');
      const hint = 'Click: 10 m/s · Shift: 100 m/s · Alt: 1 m/s. The mouse wheel over its handle on the map works too.';
      row.append(
        el('span', 'readout-label', label),
        button('−', `Less ${label.toLowerCase()} Δv. ${hint}`, (event) => actions.nudge(component, -1, event)),
        value,
        button('+', `More ${label.toLowerCase()} Δv. ${hint}`, (event) => actions.nudge(component, 1, event)),
      );
      this.element.append(row);
      return new TextCell(value);
    };
    this.prograde = stepper('Prograde', 'prograde');
    this.radial = stepper('Radial', 'radial');

    const line = (label: string): TextCell => {
      const row = el('div', 'readout');
      const value = el('span', 'readout-value', '—');
      row.append(el('span', 'readout-label', label), value);
      this.element.append(row);
      return new TextCell(value);
    };
    this.total = line('Total Δv');
    this.when = line('Node in');
    this.burn = line('Burn');
    this.start = line('Start burn in');
    this.outcome = line('After');
    this.approach = line('Closest');
    this.approachRow = this.element.lastElementChild as HTMLElement;
    this.approachRow.hidden = true;
    this.longWarning = el('div', 'pump-status node-long-burn', 'Long burn: the result will differ from the plan. Use "Burn automatically" and "Show real path".');
    this.longWarning.hidden = true;
    this.element.append(this.longWarning);

    const time = el('div', 'node-time');
    const orbit = (count: 1 | -1) => {
      const b = button(count < 0 ? '−orbit' : '+orbit', count < 0 ? 'One orbit earlier' : 'One orbit later', () => actions.shiftOrbits(count));
      this.orbitButtons.push(b);
      return b;
    };
    time.append(
      orbit(-1),
      button('−1m', 'One minute earlier', () => actions.shift(-60)),
      button('−10s', 'Ten seconds earlier', () => actions.shift(-10)),
      button('−1s', 'One second earlier', () => actions.shift(-1)),
      button('+1s', 'One second later', () => actions.shift(1)),
      button('+10s', 'Ten seconds later', () => actions.shift(10)),
      button('+1m', 'One minute later', () => actions.shift(60)),
      orbit(1),
    );
    this.warpButton = button('Warp to node', 'Warp until it is time to start the burn', () => actions.warpToNode(), 'node-delete node-warp');
    this.add = button('Add node after', 'Plan another burn on the path this one leaves', () => actions.addAfter(), 'node-delete node-warp');
    this.copy = button('Copy node', 'The same burn again, one orbit later', () => actions.copyAfter(), 'node-delete node-warp');
    this.autoButton = button('Burn automatically', 'Let the ship burn this node by itself: it waits for the start, steers and stops when done', () => actions.burnAutomatically(), 'node-delete node-warp');
    this.realPathButton = button('Show real path', 'Draw on the map the path this burn really flies, thrusting all the way', () => actions.toggleRealPath(), 'node-delete node-warp');
    this.extras.append(this.warpButton, this.add, this.copy, this.autoButton, this.realPathButton);
    time.title = 'Move the node earlier or later';
    this.element.append(time, this.extras);
    this.element.append(button('Delete node', 'Remove the node (Delete key)', () => actions.remove(), 'node-delete'));
  }

  /**
   * Shows the figures, or hides the panel with null. `closedOrbit` enables
   * moving by whole orbits; `place` says which node of the chain this is.
   */
  update(
    figures: NodePanelFigures | null,
    closedOrbit: boolean,
    bodyName: (id: string) => string,
    place: { index: number; count: number } = { index: 0, count: 1 },
    /** The closest approach to the target vessel after this node: the text, or null with no target vessel. */
    approach: string | null = null,
    /** Whether a "Burn the node" program runs, and whether the real path is shown (2026-12-05). */
    burning: { readonly auto: boolean; readonly realPath: boolean } = { auto: false, realPath: false },
  ): void {
    this.element.hidden = figures === null;
    if (!figures) return;
    this.title.set(place.count > 1 ? `Maneuver node ${place.index + 1} of ${place.count}` : 'Maneuver node');
    this.previous.hidden = place.count < 2;
    this.next.hidden = place.count < 2;
    this.previous.disabled = place.index === 0;
    this.next.disabled = place.index >= place.count - 1;
    // Only the last node can be followed by a new one, and only the first can be warped to.
    this.add.disabled = place.index !== place.count - 1 || !figures.reached;
    // One orbit later exists only on a closed path (Milestone UX).
    this.copy.disabled = this.add.disabled || !closedOrbit;
    this.warpButton.disabled = place.index !== 0;
    this.prograde.set(formatSpeed(figures.progradeMS));
    this.radial.set(formatSpeed(figures.radialMS));
    this.total.set(formatSpeed(figures.totalMS));
    this.when.set(timeText(figures.timeToNodeS));
    this.burn.set(!figures.first ? '—' : figures.burnTimeS === null ? 'No engine' : formatClock(figures.burnTimeS));
    // A long burn starts well before the node and ends well after it: the panel shows the window.
    const endInS = figures.startInS !== null && figures.burnTimeS !== null ? figures.startInS + figures.burnTimeS : null;
    this.start.set(
      figures.startInS === null
        ? '—'
        : figures.longBurn && endInS !== null
          ? `${figures.startInS > 0 ? formatClock(figures.startInS) : 'Now'} → ends ${formatClock(Math.max(0, endInS))}`
          : figures.startInS > 0
            ? formatClock(figures.startInS)
            : 'Now',
    );
    this.longWarning.hidden = !figures.longBurn;
    this.autoButton.hidden = !figures.first;
    this.autoButton.textContent = burning.auto ? 'Stop auto-burn' : 'Burn automatically';
    this.realPathButton.hidden = !figures.first || !(figures.longBurn || burning.realPath);
    this.realPathButton.textContent = burning.realPath ? 'Hide real path' : 'Show real path';
    const outcome = figures.outcome;
    this.outcome.set(
      !figures.reached
        ? 'The path does not reach it'
        : outcome === null
        ? '—'
        : outcome.kind === 'encounter'
          ? `Meets ${bodyName(outcome.bodyId)}`
          : `Ap ${outcome.apoapsisAltitudeM === null ? 'escape' : formatDistance(outcome.apoapsisAltitudeM)} · Pe ${formatDistance(outcome.periapsisAltitudeM)}`,
    );
    this.approachRow.hidden = approach === null;
    if (approach !== null) this.approach.set(figures.reached ? approach : '—');
    for (const b of this.orbitButtons) b.disabled = !closedOrbit;
  }
}
