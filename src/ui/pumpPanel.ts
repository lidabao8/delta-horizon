import type { Assembly, PropellantState } from '../sim/vessel/assemble';
import { isTrap } from '../sim/vessel/assemble';
import { formatAntimatter } from '../sim/math/antimatter';
import { pumpBlocker } from '../sim/vessel/pump';
import { el, TextCell } from './dom';
import { formatMass } from './format';

/**
 * The pumping panel (Milestone 7 step A7): the flown vessel's tanks with
 * what each holds, a tank to pump from, one to pump to, and how much. The
 * pump itself is the sim's `pumpPropellant` command, which happens at once.
 */

/** One tank as the panel lists it. */
export interface PumpTankRow {
  readonly id: string;
  /** "Tank 1" for the topmost, counting down the core column, then the side columns. */
  readonly label: string;
  readonly amountKg: number;
  readonly capacityKg: number;
  /** Milestone A (A10): a Penning trap, whose antimatter shows in its own units (ng to t). */
  readonly trap?: true;
}

/** Milestone A (A10): a row's amounts, "120 kg / 400 kg" for a tank, "3.20 g / 1.00 kg" for a trap. */
export const pumpAmountsText = (row: PumpTankRow): string => {
  const format = row.trap ? formatAntimatter : formatMass;
  return `${format(row.amountKg)} / ${format(row.capacityKg)}`;
};

/**
 * The vessel's tanks, top first: the core column, then each side column, as
 * `allParts` orders them; a docked partner's after (Milestone 7b), named by
 * `partnerName` (its prefix, `d1`, gives its name).
 */
export function pumpTankRows(assembly: Assembly, propellant: PropellantState, partnerName: (dockId: string) => string | null = () => null): PumpTankRow[] {
  return assembly.allParts
    .filter((part) => part.propellantCapacityKg > 0)
    .map((part, index) => ({
      id: part.instanceId,
      label: `Tank ${index + 1}${part.column > 0 && !part.instanceId.includes('/') ? ' (side)' : ''}${part.instanceId.includes('/') ? ` (${partnerName(part.instanceId.split('/')[0]!) ?? 'docked'})` : ''}`,
      amountKg: propellant[part.instanceId] ?? 0,
      capacityKg: part.propellantCapacityKg,
      ...(isTrap(part) ? { trap: true as const } : {}),
    }));
}

/** The amounts the panel offers, in kg; Infinity is "all that fits". */
export const PUMP_AMOUNTS_KG = [100, 1000, Infinity] as const;

/** Why the pump button cannot be pressed now, in words, or null when it can. */
export function pumpRefusalText(assembly: Assembly, propellant: PropellantState, fromId: string | null, toId: string | null, firing: boolean): string | null {
  if (!fromId || !toId) return 'Choose a tank to pump from and one to pump to';
  if (firing) return 'Not while engines or RCS fire';
  const blocker = pumpBlocker(assembly, fromId, toId);
  if (blocker === 'sameTank') return 'Choose two different tanks';
  if (blocker === 'walled') return 'A decoupler or a free docking port is between them';
  if (blocker === 'notATank') return 'Choose two tanks';
  if (blocker === 'otherFuel') return 'Those tanks hold different fuels';
  const to = assembly.allParts.find((part) => part.instanceId === toId)!;
  if ((propellant[fromId] ?? 0) <= 0) return 'That tank is empty';
  if ((propellant[toId] ?? 0) >= to.propellantCapacityKg) return 'That tank is full';
  return null;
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

/** What the panel shows each frame: null hides it. */
export interface PumpPanelInput {
  readonly assembly: Assembly;
  readonly propellant: PropellantState;
  /** Whether any engine or RCS block fires (pumping is refused then). */
  readonly firing: boolean;
  /** A docked partner's name by its dock id, for its tanks' labels (Milestone 7b). */
  readonly partnerName?: (dockId: string) => string | null;
}

/** The panel. `onPump` sends the command; `onClose` hides it. */
export class PumpPanel {
  readonly element = el('div', 'node-panel pump-panel');
  private readonly list = el('div', 'pump-list');
  private readonly status: TextCell;
  private readonly amountButtons: HTMLButtonElement[] = [];
  private from: string | null = null;
  private to: string | null = null;
  private lastKey = '';
  private lastShape = '';
  private input: PumpPanelInput | null = null;

  constructor(onPump: (fromId: string, toId: string, amountKg: number) => void, onClose: () => void) {
    this.element.hidden = true;
    const head = el('div', 'node-head');
    head.append(el('span', 'node-title', 'Pump propellant'), button('×', 'Close', onClose, 'node-close'));
    const hint = el('div', 'pump-hint', 'Click a tank to pump from, then one to pump to.');
    const amounts = el('div', 'node-time');
    for (const amountKg of PUMP_AMOUNTS_KG) {
      const label = amountKg === Infinity ? 'All that fits' : formatMass(amountKg);
      const b = button(label, `Pump ${amountKg === Infinity ? 'as much as the tank takes' : label}`, () => {
        if (this.from && this.to) onPump(this.from, this.to, amountKg);
      });
      this.amountButtons.push(b);
      amounts.append(b);
    }
    const status = el('div', 'pump-status', '');
    this.status = new TextCell(status);
    this.element.append(head, hint, this.list, amounts, status);
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  /** Opens the panel, with a tank already chosen as the source or the destination if given (the part menu's buttons). */
  show(chosen: { readonly from?: string; readonly to?: string } = {}): void {
    this.element.hidden = false;
    this.from = chosen.from ?? null;
    this.to = chosen.to ?? null;
    this.lastKey = '';
  }

  hide(): void {
    this.element.hidden = true;
  }

  /** Redraws from the vessel as it is; null (no vessel flown) hides it. */
  update(input: PumpPanelInput | null): void {
    this.input = input;
    if (!input) {
      this.element.hidden = true;
      return;
    }
    if (this.element.hidden) return;
    const rows = pumpTankRows(input.assembly, input.propellant, input.partnerName);
    if (this.from && !rows.some((row) => row.id === this.from)) this.from = null;
    if (this.to && !rows.some((row) => row.id === this.to)) this.to = null;
    const refusal = rows.length < 2 ? 'This vessel has fewer than two tanks' : pumpRefusalText(input.assembly, input.propellant, this.from, this.to, input.firing);
    const key = `${rows.map((row) => `${row.id}:${pumpAmountsText(row)}`).join('|')}/${this.from}/${this.to}/${refusal}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    // 2026-12-13: amounts change every frame while propellant flows; only a change of tanks, choice or refusal rebuilds the
    // buttons (a rebuild between press and release lost the click), otherwise their labels are set in place.
    const shape = `${rows.map((row) => row.id).join('|')}/${this.from}/${this.to}/${refusal}`;
    const labelOf = (row: (typeof rows)[number]): string =>
      `${row.id === this.from ? 'From · ' : row.id === this.to ? 'To · ' : ''}${row.label}  ${pumpAmountsText(row)}`;
    if (shape === this.lastShape && this.list.children.length === rows.length) {
      rows.forEach((row, index) => {
        const item = this.list.children[index] as HTMLElement;
        const label = labelOf(row);
        if (item.textContent !== label) item.textContent = label;
      });
      this.status.set(refusal ?? '');
      return;
    }
    this.lastShape = shape;
    this.list.replaceChildren(
      ...rows.map((row) => {
        const role = row.id === this.from ? ' pump-from' : row.id === this.to ? ' pump-to' : '';
        const tag = row.id === this.from ? 'From · ' : row.id === this.to ? 'To · ' : '';
        const item = button(
          `${tag}${row.label}  ${pumpAmountsText(row)}`,
          'Click to pump from this tank; click another to pump into it',
          () => this.choose(row.id),
          `node-button pump-tank${role}`,
        );
        return item;
      }),
    );
    for (const b of this.amountButtons) b.disabled = refusal !== null;
    this.status.set(refusal ?? '');
  }

  /** The first click chooses the source, the second the destination; clicking a chosen tank again clears it. */
  private choose(id: string): void {
    if (id === this.from) this.from = null;
    else if (id === this.to) this.to = null;
    else if (!this.from) this.from = id;
    else this.to = id;
    this.lastKey = '';
    this.update(this.input);
  }
}
