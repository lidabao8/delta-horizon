import type { TransferPlan, TransferPlanRefusal } from '../sim/orbit/transferPlan';
import { el, TextCell } from './dom';
import { formatClock, formatSpeed } from './format';

/**
 * The transfer planner on the map (Milestone 12p, grown from Milestone 4's Lumen helper): the next window to the targeted body,
 * what it costs, and buttons that place the node or warp to it.
 */

/** Why the planner cannot offer a window, in words. Every reason has its own. `parentName` is the body the target orbits. */
export function transferRefusalText(reason: TransferPlanRefusal, targetName: string, parentName: string): string {
  switch (reason) {
    case 'notAroundParent':
      return `Orbit ${parentName} first`;
    case 'notClosed':
      return 'Only from a closed orbit';
    case 'eccentric':
      return 'Only from a roughly circular orbit: circularize first';
    case 'wrongWay':
      return `Only from an orbit going round the same way as ${targetName}`;
    case 'sameBody':
      return `You are already orbiting ${targetName}`;
    case 'unsupported':
      return `No plan from here to ${targetName}: orbit ${parentName} or a planet next to it`;
  }
}

/** The window's line: "Window in 00:12:34 · 865.2 m/s". */
export const windowText = (plan: Extract<TransferPlan, { kind: 'window' }>, nowS: number): string =>
  `Window in ${formatClock(plan.burnAtS - nowS)} · ${formatSpeed(plan.progradeMS)}`;

/** The arrival line: "Arrives 05:33:20 after the burn · capture ≈ 612 m/s". */
export const arrivalText = (plan: Extract<TransferPlan, { kind: 'window' }>): string =>
  `Arrives ${formatClock(plan.arriveAtS - plan.burnAtS)} after the burn · capture ≈ ${formatSpeed(plan.captureMS)}`;

/** What the panel shows: a plan for a named target, or the hint to pick one. */
export type TransferView =
  | {
      readonly kind: 'plan';
      readonly plan: TransferPlan;
      readonly targetName: string;
      /** The body the plan reaches (the target's planet for a moon of another planet). */
      readonly plannedName: string;
      readonly parentName: string;
    }
  | { readonly kind: 'noTarget' };

export class TransferPanel {
  readonly element = el('div', 'transfer-panel');
  private readonly title: TextCell;
  private readonly via: HTMLElement;
  private readonly viaText: TextCell;
  private readonly line: TextCell;
  private readonly arrival: HTMLElement;
  private readonly arrivalText: TextCell;
  private readonly buttons: HTMLElement;
  private readonly place: HTMLButtonElement;
  private readonly warp: HTMLButtonElement;

  constructor(onPlace: () => void, onWarp: () => void) {
    this.element.hidden = true;
    const title = el('div', 'node-title', 'Transfer planner');
    this.title = new TextCell(title);
    this.via = el('div', 'transfer-note', '');
    this.viaText = new TextCell(this.via);
    const line = el('div', 'transfer-line', '');
    this.line = new TextCell(line);
    this.arrival = el('div', 'transfer-note', '');
    this.arrivalText = new TextCell(this.arrival);
    const button = (label: string, onClick: () => void): HTMLButtonElement => {
      const b = el('button', 'node-button transfer-place', label);
      b.type = 'button';
      b.tabIndex = -1;
      b.addEventListener('mousedown', (event) => event.preventDefault());
      b.addEventListener('click', () => onClick());
      return b;
    };
    this.place = button('Place node', onPlace);
    this.place.dataset.tip = 'Set a maneuver node at the window with its burn, aimed for an encounter';
    this.warp = button('Warp to window', onWarp);
    this.warp.dataset.tip = 'Warp until shortly before the window';
    this.buttons = el('div', 'transfer-buttons');
    this.buttons.append(this.place, this.warp);
    this.element.append(title, this.via, line, this.arrival, this.buttons);
  }

  /** Shows the view; null hides the panel. `lockedBy` names the research placing a node needs. */
  update(view: TransferView | null, nowS: number, lockedBy: string | null): void {
    this.element.hidden = view === null;
    if (!view) return;
    if (view.kind === 'noTarget') {
      this.title.set('Transfer planner');
      this.via.hidden = true;
      this.line.set('Click a moon or planet on the map and choose Set as target to plan a transfer');
      this.arrival.hidden = true;
      this.buttons.hidden = true;
      return;
    }
    const { plan } = view;
    this.title.set(`Transfer to ${view.targetName}`);
    this.buttons.hidden = false;
    const window = plan.kind === 'window' ? plan : null;
    this.via.hidden = !window || view.plannedName === view.targetName;
    if (window) this.viaText.set(`By way of ${view.plannedName}: target ${view.targetName} once there`);
    this.line.set(window ? windowText(window, nowS) : transferRefusalText(plan.kind === 'refused' ? plan.reason : 'unsupported', view.targetName, view.parentName));
    this.arrival.hidden = !window;
    if (window) this.arrivalText.set(arrivalText(window));
    this.place.disabled = !window || lockedBy !== null;
    this.place.title = lockedBy ? `Placing nodes needs the ${lockedBy} research` : '';
    this.warp.disabled = !window;
  }
}
