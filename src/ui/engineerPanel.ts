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
  private readonly bodySelect = el('select', 'engineer-body');
  private readonly note = el('div', 'engineer-note');
  private onBody: (bodyId: string) => void = () => {};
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
    this.bodySelect.setAttribute('aria-label', 'Body for TWR and sea level');
    this.bodySelect.addEventListener('change', () => {
      this.onBody(this.bodySelect.value);
      this.bodySelect.blur();
    });
    const bodyRow = el('label', 'engineer-body-row');
    bodyRow.append(el('span', 'readout-label', 'Measured on'), this.bodySelect);
    this.element.append(bodyRow, table, this.totals, this.note);
  }

  update(
    stats: VesselStats,
    bodies: readonly { readonly id: string; readonly name: string }[] = [],
    bodyId = '',
    onBody: (bodyId: string) => void = () => {},
    structureNote = '',
  ): void {
    this.onBody = onBody;
    const bodyKey = bodies.map((body) => body.id).join(',');
    if (this.bodySelect.dataset['bodies'] !== bodyKey) {
      this.bodySelect.dataset['bodies'] = bodyKey;
      this.bodySelect.replaceChildren(...bodies.map((body) => Object.assign(el('option', undefined, body.name), { value: body.id })));
    }
    if (this.bodySelect.value !== bodyId) this.bodySelect.value = bodyId;
    const bodyName = bodies.find((body) => body.id === bodyId)?.name ?? 'Cradle';
    const summary = engineerSummary(stats);
    const key = JSON.stringify([summary, bodyId, structureNote]);
    if (key === this.last) return;
    this.last = key;
    this.note.textContent = `TWR is at ignition, against ${bodyName}'s surface gravity; "sea" is at its surface pressure.${structureNote ? ` ${structureNote}` : ''}`;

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
