import type { StageStats, VesselStats } from '../sim/vessel/deltaV';
import { el } from './dom';
import { formatClock, formatMass, formatPercent, formatSpeed } from './format';
import { guideTarget } from './guide';

/** One stage as the engineer's panel shows it. Every figure comes straight from the Δv calculation. */
export interface EngineerRow {
  readonly stage: string;
  readonly deltaVVacuum: string;
  readonly deltaVSeaLevel: string;
  readonly twrVacuum: string;
  readonly twrSeaLevel: string;
  readonly burnTime: string;
  readonly thrustLimit: string;
}

export const formatTwr = (twr: number): string => twr.toFixed(2);

export const engineerRow = (stage: StageStats): EngineerRow => ({
  stage: String(stage.stageNumber),
  deltaVVacuum: formatSpeed(stage.vacuum.deltaVMS),
  deltaVSeaLevel: formatSpeed(stage.seaLevel.deltaVMS),
  twrVacuum: formatTwr(stage.vacuum.twrAtIgnition),
  twrSeaLevel: formatTwr(stage.seaLevel.twrAtIgnition),
  burnTime: formatClock(stage.burnTimeS).slice(3),
  thrustLimit: formatPercent(stage.thrustLimit),
});

export interface EngineerSummary {
  readonly rows: readonly EngineerRow[];
  readonly totalMass: string;
  readonly totalDeltaVVacuum: string;
  readonly totalDeltaVSeaLevel: string;
}

export const engineerSummary = (stats: VesselStats): EngineerSummary => ({
  rows: stats.stages.map(engineerRow),
  totalMass: formatMass(stats.totalMassKg),
  totalDeltaVVacuum: formatSpeed(stats.totalVacuumDeltaVMS),
  totalDeltaVSeaLevel: formatSpeed(stats.totalSeaLevelDeltaVMS),
});

/** The engineer's panel: Δv, thrust-to-weight and burn time for each stage, in firing order. */
export class EngineerPanel {
  readonly element = guideTarget(el('div', 'engineer'), 'engineer');
  private readonly body = el('tbody');
  private readonly totals = el('div', 'engineer-totals');
  private last = '';

  constructor() {
    this.element.append(el('div', 'panel-title', "Engineer's panel"));
    const table = el('table', 'engineer-table');
    const head = el('tr');
    for (const label of ['Stage', 'Δv vac', 'Δv sea', 'TWR vac', 'TWR sea', 'Burn', 'Limit']) {
      head.append(el('th', undefined, label));
    }
    const thead = el('thead');
    thead.append(head);
    table.append(thead, this.body);
    this.element.append(table, this.totals, el('div', 'engineer-note', 'TWR is at ignition, against Cradle surface gravity.'));
  }

  update(stats: VesselStats): void {
    const summary = engineerSummary(stats);
    const key = JSON.stringify(summary);
    if (key === this.last) return;
    this.last = key;

    this.body.replaceChildren();
    for (const row of summary.rows) {
      const tr = el('tr');
      for (const cell of [row.stage, row.deltaVVacuum, row.deltaVSeaLevel, row.twrVacuum, row.twrSeaLevel, row.burnTime, row.thrustLimit]) {
        tr.append(el('td', undefined, cell));
      }
      this.body.append(tr);
    }
    if (summary.rows.length === 0) {
      const tr = el('tr');
      const cell = el('td', 'engineer-empty', 'No stage can fire: the lowest part must be an engine.');
      cell.colSpan = 7;
      tr.append(cell);
      this.body.append(tr);
    }
    this.totals.textContent = `Total mass ${summary.totalMass} · Total Δv ${summary.totalDeltaVVacuum} vacuum, ${summary.totalDeltaVSeaLevel} sea level`;
  }
}
