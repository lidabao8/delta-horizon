import type { Catalog } from '../sim/data/catalog';
import { MILESTONE_IDS, type TechNode } from '../sim/data/careerSchema';
import type { CareerState } from '../sim/career/state';
import { researchBlocker } from '../sim/career/tech';
import { scienceList, type ScienceListRow } from '../sim/career/experiments';
import { el, svg } from './dom';
import { icon } from './icons';
import { partIconName } from './partIcon';
import { layoutTree } from './techTree';
import { MILESTONE_NAMES } from './eventMessages';
import { formatFunds, formatMass, formatScience } from './format';
import type { Overlay } from './overlay';

/** Funds and science in one line, for the space centre and the career screens. */
export const careerSummary = (career: CareerState, scienceMode = false): string =>
  scienceMode ? formatScience(career.science) : `${formatFunds(career.funds)} · ${formatScience(career.science)}`;

/** What a node unlocks, in a few words. */
function unlockSummary(node: TechNode, catalog: Catalog): string {
  const unlocks = node.unlocks;
  const items: string[] = [];
  for (const id of unlocks.parts ?? []) items.push(catalog.parts[id]?.name ?? id);
  if (unlocks.tankMaxDiameterM || unlocks.tankMaxLengthM) {
    items.push(`tanks up to ${unlocks.tankMaxDiameterM ?? '…'} m × ${unlocks.tankMaxLengthM ?? '…'} m`);
  }
  if (unlocks.minThrustLimit !== undefined) items.push(`thrust limits down to ${Math.round(unlocks.minThrustLimit * 100)}%`);
  for (const mode of unlocks.sasModes ?? []) items.push(`SAS ${mode}`);
  if (unlocks.maneuverNodes) items.push('maneuver nodes');
  return items.join(', ');
}

export interface ResearchHost {
  career(): CareerState;
  readonly catalog: Catalog;
  research(nodeId: string): void;
  readonly scienceMode: boolean;
  close(): void;
}

/**
 * The research screen (Milestone LF, A5.4): the tech tree as KSP draws it, nodes joined by lines from what they need to what
 * they open, each node showing its part icons; a side window for the chosen node with what it gives, its cost and a green
 * Research button.
 */
export function showResearch(overlay: Overlay, host: ResearchHost, chosenId: string | null = null): void {
  const career = host.career();
  const places = layoutTree(host.catalog.tech);
  const placeOf = new Map(places.map((p) => [p.id, p]));
  const NODE_W = 150;
  const NODE_H = 64;
  const GAP_X = 70;
  const GAP_Y = 18;
  const columns = Math.max(...places.map((p) => p.column)) + 1;
  const rows = Math.max(...places.map((p) => p.row)) + 1;
  const width = columns * (NODE_W + GAP_X);
  const height = rows * (NODE_H + GAP_Y);
  const box = (id: string) => {
    const p = placeOf.get(id)!;
    return { x: p.column * (NODE_W + GAP_X) + 10, y: p.row * (NODE_H + GAP_Y) + 10 };
  };

  const tree = el('div', 'tech-tree');
  const canvas = el('div', 'tech-canvas');
  canvas.style.width = `${width + 20}px`;
  canvas.style.height = `${height + 20}px`;
  const lines = svg('svg', { class: 'tech-lines', width: width + 20, height: height + 20 });
  for (const node of host.catalog.tech) {
    for (const need of node.requires) {
      if (!placeOf.has(need)) continue;
      const a = box(need);
      const b = box(node.id);
      const x1 = a.x + NODE_W;
      const y1 = a.y + NODE_H / 2;
      const x2 = b.x;
      const y2 = b.y + NODE_H / 2;
      const mid = (x1 + x2) / 2;
      const done = career.researched.includes(need);
      lines.append(svg('path', { d: `M${x1} ${y1} H${mid} V${y2} H${x2}`, class: done ? 'tech-line tech-line-open' : 'tech-line' }));
    }
  }
  canvas.append(lines);

  const side = el('div', 'tech-side');
  const choose = (id: string) => showResearch(overlay, host, id);
  let chosen = chosenId;
  for (const node of host.catalog.tech) {
    const done = career.researched.includes(node.id);
    const blocker = done ? null : researchBlocker(career, node.id, host.catalog);
    const state = done ? 'tech-done' : blocker ? 'tech-locked' : 'tech-ready';
    if (chosen === null && state === 'tech-ready') chosen = node.id;
    const at = box(node.id);
    const cell = el('button', `tech-node ${state}${node.id === chosen ? ' tech-chosen' : ''}`);
    cell.type = 'button';
    cell.style.left = `${at.x}px`;
    cell.style.top = `${at.y}px`;
    cell.style.width = `${NODE_W}px`;
    cell.style.height = `${NODE_H}px`;
    const icons = el('span', 'tech-icons');
    for (const partId of (node.unlocks.parts ?? []).slice(0, 4)) {
      const def = host.catalog.parts[partId];
      if (def) icons.append(icon(partIconName(def)));
    }
    cell.append(el('span', 'tech-name', node.name), icons, el('span', 'tech-cost', done ? '✓' : formatScience(node.costScience)));
    cell.addEventListener('click', () => choose(node.id));
    canvas.append(cell);
  }
  tree.append(canvas);

  const node = host.catalog.tech.find((candidate) => candidate.id === chosen) ?? host.catalog.tech[0]!;
  const done = career.researched.includes(node.id);
  const blocker = done ? null : researchBlocker(career, node.id, host.catalog);
  side.append(el('div', 'tech-side-title', node.name), el('div', 'career-item-text', node.description), el('div', 'subheading', 'Unlocks'), el('div', 'career-item-unlocks', unlockSummary(node, host.catalog) || 'Nothing new to build'));
  if (done) side.append(el('div', 'tech-side-state', 'Researched'));
  else if (blocker) side.append(el('div', 'career-item-blocker', blocker));
  else {
    const button = el('button', 'button tech-research', `Research for ${formatScience(node.costScience)}`);
    button.type = 'button';
    button.addEventListener('click', () => {
      host.research(node.id);
      showResearch(overlay, host, node.id);
    });
    side.append(button);
  }
  const layout = el('div', 'tech-layout');
  layout.append(tree, side);
  overlay.show('Research and Development', [careerSummary(career, host.scienceMode), layout], [{ label: 'Done', onClick: host.close, primary: true }]);
}

export interface MissionControlHost {
  career(): CareerState;
  readonly catalog: Catalog;
  upgradeLaunchpad(): void;
  /** The least a launch can be paid from (see `fundsFloor`). */
  fundsFloor(): number;
  readonly homeBodyId: string;
  readonly scienceMode: boolean;
  close(): void;
}

/** Mission control: the milestones and their rewards, and the launchpad with its next upgrade. */
export function showMissionControl(overlay: Overlay, host: MissionControlHost): void {
  const career = host.career();
  const catalog = host.catalog;
  const milestones = el('div', 'career-list');
  for (const id of MILESTONE_IDS) {
    const reached = career.milestones.includes(id);
    const reward = catalog.career.milestones[id];
    const row = el('div', `career-item${reached ? ' career-done' : ''}`);
    const head = el('div', 'career-item-head');
    head.append(
      el('span', 'career-item-name', `${reached ? '✓ ' : ''}${MILESTONE_NAMES[id] ?? id}`),
      el('span', 'career-item-cost', reached ? 'Reached' : host.scienceMode ? formatScience(reward.science) : `${formatFunds(reward.funds)} · ${formatScience(reward.science)}`),
    );
    row.append(head);
    milestones.append(row);
  }

  if (host.scienceMode) {
    const pads = catalog.career.launchpad;
    const gates = catalog.career.scienceModePad;
    const pad = el('div', 'career-item');
    pad.append(
      el('div', 'career-item-name', `Launchpad, level ${career.launchpadLevel + 1} of ${pads.length}: launches up to ${formatMass(pads[career.launchpadLevel]!.massLimitKg)}`),
      el('div', 'career-item-text', 'There is no money in a Science game. The launchpad grows as you reach milestones:'),
      ...gates.map((gate) => el('div', `career-item-text${career.milestones.includes(gate.milestone) ? ' career-done' : ''}`, `${career.milestones.includes(gate.milestone) ? '✓ ' : ''}${MILESTONE_NAMES[gate.milestone] ?? gate.milestone}: up to ${formatMass(pads[gate.level]!.massLimitKg)}`)),
    );
    const heading = (text: string): HTMLElement => el('div', 'panel-title', text);
    const rows = scienceList(career, catalog, host.homeBodyId);
    const list = el('div', 'science-list');
    for (const row of [...rows].sort((a, b) => a.instrument.localeCompare(b.instrument) || b.worth - a.worth)) {
      const line = el('div', `science-row${row.state === 'collected' ? ' science-collected' : ''}`);
      line.append(el('span', '', `${row.state === 'collected' ? '✓ ' : row.state === 'run' ? '… ' : ''}${row.instrument}: ${row.where}`), el('span', '', formatScience(row.worth)));
      list.append(line);
    }
    overlay.show('Mission control', [careerSummary(career, true), heading('Milestones'), milestones, heading('Experiments'), list, heading('Facilities'), pad], [{ label: 'Done', onClick: host.close, primary: true }]);
    return;
  }
  const pads = catalog.career.launchpad;
  const pad = pads[career.launchpadLevel]!;
  const next = pads[career.launchpadLevel + 1];
  const launchpad = el('div', 'career-item');
  launchpad.append(
    el('div', 'career-item-name', `Launchpad, level ${career.launchpadLevel + 1} of ${pads.length}`),
    el('div', 'career-item-text', `Launches up to ${formatMass(pad.massLimitKg)}.`),
  );
  if (next) {
    const affordable = career.funds >= next.costFunds;
    const button = el('button', 'button button-small button-primary', `Upgrade to ${formatMass(next.massLimitKg)} for ${formatFunds(next.costFunds)}`);
    button.type = 'button';
    button.disabled = !affordable;
    button.addEventListener('click', () => {
      host.upgradeLaunchpad();
      showMissionControl(overlay, host);
    });
    launchpad.append(button);
    if (!affordable) launchpad.append(el('div', 'career-item-blocker', `You have ${formatFunds(career.funds)}.`));
  }

  const budget = el('div', 'career-item');
  budget.append(
    el('div', 'career-item-name', `Launch budget: at least ${formatFunds(host.fundsFloor())}`),
    el(
      'div',
      'career-item-text',
      'If your funds are lower, the program tops them up when you launch, so you can always fly. Milestones raise this budget. It does not pay for upgrades.',
    ),
  );
  const heading = (text: string): HTMLElement => el('div', 'panel-title', text);
  // The science list: every experiment the game offers, what it is worth, and whether it is collected.
  const rows = scienceList(career, catalog, host.homeBodyId);
  const worthOf = (state: ScienceListRow['state']) => rows.filter((row) => row.state === state).reduce((sum, row) => sum + row.worth, 0);
  const science = el('div', 'career-item');
  science.append(
    el('div', 'career-item-name', `Experiments: ${rows.filter((row) => row.state === 'collected').length} of ${rows.length} collected`),
    el('div', 'career-item-text', `Still open: ${formatScience(worthOf('open'))}. Run and waiting to come home: ${formatScience(worthOf('run'))}. Each instrument pays once for each place and region; most pay after a landing or a trip home.`),
  );
  const list = el('div', 'science-list');
  for (const row of [...rows].sort((a, b) => a.instrument.localeCompare(b.instrument) || b.worth - a.worth)) {
    const line = el('div', `science-row${row.state === 'collected' ? ' science-collected' : ''}`);
    line.append(el('span', '', `${row.state === 'collected' ? '✓ ' : row.state === 'run' ? '… ' : ''}${row.instrument}: ${row.where}`), el('span', '', formatScience(row.worth)));
    list.append(line);
  }
  science.append(list);
  overlay.show(
    'Mission control',
    [careerSummary(career, host.scienceMode), heading('Milestones'), milestones, heading('Science'), science, heading('Facilities'), launchpad, budget],
    [{ label: 'Done', onClick: host.close, primary: true }],
  );
}
