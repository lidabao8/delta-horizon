import type { VesselState } from '../../sim/world/state';
import type { Catalog } from '../../sim/data/catalog';
import { isStageable } from '../../sim/data/partSchema';
import type { VesselStats } from '../../sim/vessel/deltaV';
import { staged } from '../../sim/vessel/deltaV';
import { el, TextCell } from '../dom';
import { icon } from '../icons';
import { partIconName } from '../partIcon';
import { formatClock, formatSpeed } from '../format';
import { attachStageDrag, type StageDragHost } from '../stageDrag';
import type { StageMove } from '../../sim/vessel/stageMoves';

/**
 * The staging stack (Milestone LF, A2.1): KSP's column of stage groups down
 * the left edge, each with its part icons and its figures (Isp, thrust, TWR,
 * burn time) and an orange Δv chip. Built from the vessel's blueprint and
 * the same engineer's figures the HUD's Δv readouts use, so the two agree.
 */

export interface StackIcon {
  readonly partId: string;
  readonly icon: string;
  readonly name: string;
  /** 0–1 propellant left for an engine of the burning stage, else null. */
  readonly fuel: number | null;
  /** 0–1 heat against its limit, shown above 0.25; else null. */
  readonly heat: number | null;
  readonly disabled: boolean;
}

export interface StackGroup {
  /** The stored stage number (the press that fires it). */
  readonly stage: number;
  /** The number shown, counting down to 0 as KSP does: the last group fired is 0. */
  readonly label: number;
  /** Fires on the next press of the stage key. */
  readonly next: boolean;
  /** Already fired and still burning (engines lit by earlier presses). */
  readonly burning: boolean;
  readonly icons: readonly StackIcon[];
  readonly ispS: number | null;
  readonly thrustN: number | null;
  readonly twr: number | null;
  readonly burnS: number | null;
  readonly deltaVMS: number | null;
}

export interface StackInput {
  readonly vessel: VesselState;
  readonly catalog: Catalog;
  /** The engineer's figures for the vessel now (`remainingStats`), or null (docked). */
  readonly stats: VesselStats | null;
  /** True to show the figures at the pressure around the vessel, false for vacuum. */
  readonly here: boolean;
  /** 0–1 propellant left in the burning stage. */
  readonly stageFuel: number;
  /** Heat fraction per part id. */
  readonly heat: Readonly<Record<string, number>>;
}

/** The stage groups still to come, the burning one first, last-fired at the bottom (KSP's order is top = last). */
export function stackGroups(input: StackInput): StackGroup[] {
  const { vessel, catalog } = input;
  const blueprint = staged(vessel.blueprint, catalog);
  const current = vessel.nextStage - 1;
  const byStage = new Map<number, StackIcon[]>();
  for (const part of blueprint.parts) {
    const def = catalog.parts[part.partId];
    if (!def || !isStageable(def) || part.stage === undefined) continue;
    const burningEngine = Boolean(def.engine) && part.stage <= current;
    if (part.stage < current && !burningEngine) continue;
    const stage = burningEngine ? Math.max(current, 0) : part.stage;
    const list = byStage.get(stage) ?? [];
    const heat = input.heat[part.id];
    list.push({
      partId: part.id,
      icon: partIconName(def),
      name: def.name,
      fuel: burningEngine ? input.stageFuel : null,
      heat: heat !== undefined && heat > 0.25 ? Math.min(1, heat) : null,
      disabled: vessel.disabledEngines.includes(part.id),
    });
    byStage.set(stage, list);
  }
  const stages = [...byStage.keys()].sort((a, b) => a - b);
  const top = stages.length - 1;
  return stages.map((stage, index) => {
    const figures = input.stats?.stages.find((s) => s.stage === stage) ?? (stage === Math.max(current, 0) ? input.stats?.stages[0] : undefined);
    const perf = figures ? (input.here ? figures.seaLevel : figures.vacuum) : null;
    return {
      stage,
      label: top - index,
      next: stage === vessel.nextStage,
      burning: stage <= current,
      icons: byStage.get(stage)!,
      ispS: perf?.ispS ?? null,
      thrustN: perf?.thrustN ?? null,
      twr: perf?.twrAtIgnition ?? null,
      burnS: figures?.burnTimeS ?? null,
      deltaVMS: perf?.deltaVMS ?? null,
    };
  });
}

const kN = (thrustN: number | null): string => (thrustN === null ? '0.00kN' : `${(thrustN / 1000).toFixed(thrustN >= 100_000 ? 0 : 2)}kN`);

/** The stack's view: rebuilt only when the groups' shape changes; figures and bars update in place. */
export class StagingStack {
  readonly element = el('div', 'stack');
  private shape = '';
  private rows: { figures: TextCell[]; chip: TextCell; bars: Map<string, { fuel: HTMLElement; heat: HTMLElement }>; row: HTMLElement; stage: number; burning: boolean }[] = [];
  private readonly dragHost: StageDragHost;

  /**
   * `onPartClick`: a click on a part icon (its part menu). `onMove`: a part dragged to another stage or a new one (2026-12-05).
   * `onHover`: the part under the pointer or being dragged, to mark on the vessel (null when none).
   */
  constructor(
    private readonly onPartClick: (partId: string, x: number, y: number) => void = () => {},
    onMove: (partId: string, move: StageMove) => void = () => {},
    onHover: (partId: string | null) => void = () => {},
  ) {
    this.dragHost = {
      rows: () => this.rows.map((row) => {
        const box = row.row.getBoundingClientRect();
        return { stage: row.stage, top: box.top, bottom: box.bottom, open: !row.burning, element: row.row };
      }),
      drop: onMove,
      hover: onHover,
    };
  }

  update(groups: readonly StackGroup[] | null): void {
    this.element.hidden = !groups || groups.length === 0;
    if (!groups) return;
    const shape = groups.map((g) => `${g.stage}:${g.icons.map((i) => i.partId).join(',')}`).join('|');
    if (shape !== this.shape) this.rebuild(groups, shape);
    groups.forEach((group, index) => {
      const row = this.rows[index]!;
      row.row.classList.toggle('stack-next', group.next);
      row.row.classList.toggle('stack-burning', group.burning);
      row.figures[0]!.set(group.ispS === null ? '0s' : `${Math.round(group.ispS)}s`);
      row.figures[1]!.set(kN(group.thrustN));
      row.figures[2]!.set(group.twr === null ? '0.00' : group.twr.toFixed(2));
      row.figures[3]!.set(group.burnS === null ? '0s' : formatClock(group.burnS));
      row.chip.set(group.deltaVMS === null || group.deltaVMS <= 0 ? '' : formatSpeed(group.deltaVMS).replace(' ', ''));
      for (const item of group.icons) {
        const bars = row.bars.get(item.partId);
        if (!bars) continue;
        bars.fuel.hidden = item.fuel === null;
        if (item.fuel !== null) bars.fuel.style.height = `${(item.fuel * 100).toFixed(0)}%`;
        bars.heat.hidden = item.heat === null;
        if (item.heat !== null) bars.heat.style.height = `${(item.heat * 100).toFixed(0)}%`;
      }
    });
  }

  private rebuild(groups: readonly StackGroup[], shape: string): void {
    this.shape = shape;
    this.rows = [];
    this.element.replaceChildren();
    for (const group of groups) {
      const row = el('div', 'stack-group');
      const stats = el('div', 'stack-stats');
      const figures: TextCell[] = [];
      for (const label of ['ISP', 'Thrust', 'TWR', 'Burn']) {
        const line = el('div', 'stack-stat');
        const value = el('span', 'stack-stat-value');
        line.append(el('span', 'stack-stat-label', label), value);
        stats.append(line);
        figures.push(new TextCell(value));
      }
      const chipEl = el('span', 'ctl-chip stack-chip');
      stats.append(chipEl);
      const head = el('div', 'stack-head');
      head.append(el('span', 'stack-bars', '‖'), el('span', 'stack-number', String(group.label)));
      const icons = el('div', 'stack-icons');
      const bars = new Map<string, { fuel: HTMLElement; heat: HTMLElement }>();
      for (const item of group.icons) {
        const cell = el('button', `stack-icon stack-icon-${item.icon}`);
        cell.type = 'button';
        cell.dataset.tip = item.disabled ? `${item.name} (switched off)` : item.name;
        cell.classList.toggle('stack-icon-off', item.disabled);
        const fuel = el('span', 'stack-fuel');
        const heat = el('span', 'stack-heat');
        cell.append(icon(item.icon), fuel, heat);
        cell.addEventListener('click', (event) => this.onPartClick(item.partId, event.clientX, event.clientY));
        // Burning stages' engines stay where they are; the others may be dragged to another stage.
        if (!group.burning) attachStageDrag(cell, item.partId, this.dragHost);
        else {
          cell.addEventListener('pointerenter', () => this.dragHost.hover(item.partId));
          cell.addEventListener('pointerleave', () => this.dragHost.hover(null));
        }
        bars.set(item.partId, { fuel, heat });
        icons.append(cell);
      }
      const side = el('div', 'stack-side');
      side.append(head, icons);
      row.append(stats, side);
      this.element.append(row);
      this.rows.push({ figures, chip: new TextCell(chipEl), bars, row, stage: group.stage, burning: group.burning });
    }
  }
}
