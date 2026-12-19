import type { Catalog } from '../sim/data/catalog';
import { MILESTONE_IDS, type TechNode } from '../sim/data/careerSchema';
import type { CareerState } from '../sim/career/state';
import { allowed, researchBlocker } from '../sim/career/tech';
import { parseSubjectKey, scienceList, type ScienceListRow } from '../sim/career/experiments';
import { GOAL_ORDER, MILESTONE_HOW, nextGoal } from './milestoneGuide';
import { el, svg } from './dom';
import { icon } from './icons';
import { partIconName } from './partIcon';
import { ERA_BRANCHES, eraLabels, layoutTree, treeCurve } from './techTree';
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
  if (unlocks.starTargets) items.push('other stars as map targets');
  if (unlocks.relativisticNavigation) items.push('the trip planner to other stars and the ship clock');
  if (unlocks.unlimitedLaunchMass) items.push('a launchpad with no weight limit');
  else if (unlocks.launchMassLimitKg) items.push(`a launchpad for rockets up to ${formatMass(unlocks.launchMassLimitKg)}`);
  return items.join(', ');
}

export interface ResearchHost {
  career(): CareerState;
  readonly catalog: Catalog;
  research(nodeId: string): void;
  readonly scienceMode: boolean;
  close(): void;
}

/** One colour per branch of the research tree (2026-12-01), told apart by hue and by brightness. */
const BRANCH_COLORS = ['#e8963c', '#4fa3e0', '#7cc95a', '#d46ab0', '#e6cf4a', '#5fc8c0', '#b08be0', '#e0705a'];

/** Why a node cannot be researched yet, as a kind the screen can draw (2026-12-01). */
export type NodeState = 'done' | 'ready' | 'needsScience' | 'needsMilestone' | 'needsResearch';

/** A node's state: researched, ready, short of science only, waiting for a milestone, or waiting for other research. */
export function nodeState(career: CareerState, node: TechNode, scienceMode = false): NodeState {
  if (career.researched.includes(node.id)) return 'done';
  if (node.requires.some((id) => !career.researched.includes(id))) return 'needsResearch';
  // Science games need no milestones for research (Milestone KS).
  if (scienceMode) return career.science < node.costScience ? 'needsScience' : 'ready';
  const unreached = (node.requiresMilestones ?? []).some((id) => !career.milestones.includes(id));
  const anyOf = node.requiresAnyMilestone ?? [];
  if (unreached || (anyOf.length > 0 && !anyOf.some((id) => career.milestones.includes(id)))) return 'needsMilestone';
  return career.science < node.costScience ? 'needsScience' : 'ready';
}

/** The milestones a node still waits for, by name. */
const missingMilestones = (career: CareerState, node: TechNode): string[] => {
  const all = (node.requiresMilestones ?? []).filter((id) => !career.milestones.includes(id)).map((id) => MILESTONE_NAMES[id] ?? id);
  const anyOf = node.requiresAnyMilestone ?? [];
  if (anyOf.length > 0 && !anyOf.some((id) => career.milestones.includes(id))) all.push(anyOf.map((id) => MILESTONE_NAMES[id] ?? id).join(' or '));
  return all;
};

/**
 * A line from one node to another that keeps out of the boxes (2026-12-01): right into the gap after the source column,
 * along the gap between rows above the target, and into the target from the gap before its column. Next-door columns
 * take the simple path through their shared gap.
 */
export function treeLinePath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  size: { nodeW: number; nodeH: number; gapX: number; gapY: number },
): string {
  const x1 = from.x + size.nodeW;
  const y1 = from.y + size.nodeH / 2;
  const x2 = to.x;
  const y2 = to.y + size.nodeH / 2;
  const afterSource = x1 + size.gapX / 2;
  const beforeTarget = x2 - size.gapX / 2;
  if (beforeTarget - afterSource < 1) return `M${x1} ${y1} H${afterSource} V${y2} H${x2}`;
  // A lane in the gap between rows, just above the target's row; a little offset by source so lanes do not merge.
  const lane = to.y - size.gapY / 2;
  return `M${x1} ${y1} H${afterSource} V${lane} H${beforeTarget} V${y2} H${x2}`;
}

/** The research screen's view (2026-12-01), kept while the game runs: zoom and where the tree was scrolled to. */
const researchView = { zoom: 1, left: 0, top: 0 };

/**
 * The research screen (Milestone LF, A5.4): the tech tree as KSP draws it, nodes joined by lines from what they need to what
 * they open, each node showing its part icons; a side window for the chosen node with what it gives, its cost and a green
 * Research button. 2026-12-01: a node waiting for a milestone shows a lock and the milestone; one short of science shows
 * its cost in red; lines keep to the gaps; the tree pans by dragging, zooms with the wheel, and has a Fit button.
 */
export function showResearch(overlay: Overlay, host: ResearchHost, chosenId: string | null = null): void {
  const career = host.career();
  const places = layoutTree(host.catalog.tech);
  const placeOf = new Map(places.map((p) => [p.id, p]));
  const NODE_W = 150;
  const NODE_H = 74;
  const GAP_X = 70;
  const GAP_Y = 22;
  const size = { nodeW: NODE_W, nodeH: NODE_H, gapX: GAP_X, gapY: GAP_Y };
  const columns = Math.max(...places.map((p) => p.column)) + 1;
  const rows = Math.max(...places.map((p) => p.row)) + 1;
  const width = columns * (NODE_W + GAP_X);
  const height = rows * (NODE_H + GAP_Y);
  const box = (id: string) => {
    const p = placeOf.get(id)!;
    return { x: p.column * (NODE_W + GAP_X) + 10, y: p.row * (NODE_H + GAP_Y) + 10 + GAP_Y / 2 };
  };

  const tree = el('div', 'tech-tree');
  const sizer = el('div', 'tech-sizer');
  const canvas = el('div', 'tech-canvas');
  const fullW = width + 20;
  const fullH = height + 20 + GAP_Y;
  canvas.style.width = `${fullW}px`;
  canvas.style.height = `${fullH}px`;
  const lines = svg('svg', { class: 'tech-lines', width: fullW, height: fullH });
  // 2026-12-01: a tree, not a grid. Each branch from the start has its colour; a node's line to the parent it hangs from is a
  // full curve in that colour, its other requirements thin dashed curves.
  const branches = [...new Set(places.map((p) => p.branch).filter((b): b is string => b !== null))];
  const drawnColor = (id: string | null): string => (id === null ? '#9aa0a8' : BRANCH_COLORS[branches.indexOf(id) % BRANCH_COLORS.length]!);
  // Milestone X: a node of an interstellar-era branch takes that branch's colour; the others keep the drawn branch's.
  const eraOf = new Map(host.catalog.tech.map((node) => [node.id, node.branch]));
  const nodeColor = (id: string): string => {
    const era = eraOf.get(id);
    return era ? ERA_BRANCHES[era].color : drawnColor(placeOf.get(id)!.branch);
  };
  for (const node of host.catalog.tech) {
    const place = placeOf.get(node.id)!;
    for (const need of node.requires) {
      if (!placeOf.has(need)) continue;
      const done = career.researched.includes(need);
      const main = need === place.parent;
      const path = svg('path', {
        d: treeCurve(box(need), box(node.id), size),
        class: `tech-line${main ? ' tech-line-main' : ' tech-line-extra'}${done ? ' tech-line-open' : ''}`,
      });
      if (main) path.setAttribute('style', `--branch: ${nodeColor(node.id)}`);
      lines.append(path);
    }
  }
  canvas.append(lines);

  const side = el('div', 'tech-side');
  const choose = (id: string) => {
    researchView.left = tree.scrollLeft;
    researchView.top = tree.scrollTop;
    showResearch(overlay, host, id);
  };
  let chosen = chosenId;
  for (const node of host.catalog.tech) {
    const state = nodeState(career, node, host.scienceMode);
    if (chosen === null && state === 'ready') chosen = node.id;
    const at = box(node.id);
    const cell = el('button', `tech-node tech-${state}${state === 'needsResearch' || state === 'needsMilestone' ? ' tech-locked' : ''}${node.id === chosen ? ' tech-chosen' : ''}`);
    cell.type = 'button';
    cell.style.left = `${at.x}px`;
    cell.style.top = `${at.y}px`;
    cell.style.width = `${NODE_W}px`;
    cell.style.height = `${NODE_H}px`;
    cell.style.setProperty('--branch', nodeColor(node.id));
    const icons = el('span', 'tech-icons');
    for (const partId of (node.unlocks.parts ?? []).slice(0, 4)) {
      const def = host.catalog.parts[partId];
      if (def) icons.append(icon(partIconName(def)));
    }
    if (node.unlocks.launchMassLimitKg !== undefined || node.unlocks.unlimitedLaunchMass) icons.append(icon('launch'));
    const cost = state === 'done' ? '✓' : formatScience(node.costScience);
    cell.append(el('span', 'tech-name', node.name), icons, el('span', 'tech-cost', cost));
    // Any node still waiting for a milestone names it, even while it also waits for other research.
    const gates = state === 'done' || host.scienceMode ? [] : missingMilestones(career, node);
    if (gates.length > 0) cell.append(el('span', 'tech-gate', `🔒 ${gates.join(', ')}`));
    cell.dataset.tip =
      state === 'needsMilestone'
        ? `Needs the milestone ${missingMilestones(career, node).join(' and ')}`
        : state === 'needsScience'
          ? `Needs ${formatScience(node.costScience - career.science)} more science`
          : state === 'needsResearch'
            ? 'Research what it needs first'
            : node.name;
    cell.addEventListener('click', () => choose(node.id));
    canvas.append(cell);
  }
  // Milestone X: each era branch's name above its first node, in the branch's colour.
  for (const label of eraLabels(host.catalog.tech, places)) {
    const at = box(label.id);
    const name = el('span', 'tech-era', ERA_BRANCHES[label.branch].name);
    name.style.left = `${at.x}px`;
    name.style.top = `${at.y - GAP_Y + 3}px`;
    name.style.color = ERA_BRANCHES[label.branch].color;
    canvas.append(name);
  }
  sizer.append(canvas);
  tree.append(sizer);

  // Zoom and pan (2026-12-01).
  const applyZoom = (zoom: number): void => {
    researchView.zoom = Math.min(1.6, Math.max(0.35, zoom));
    canvas.style.transform = `scale(${researchView.zoom})`;
    sizer.style.width = `${fullW * researchView.zoom}px`;
    sizer.style.height = `${fullH * researchView.zoom}px`;
  };
  applyZoom(researchView.zoom);
  tree.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rect = tree.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const before = researchView.zoom;
      // A pinch arrives as a wheel with Ctrl; both zoom about the pointer.
      applyZoom(before * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015)));
      const k = researchView.zoom / before;
      tree.scrollLeft = (tree.scrollLeft + px) * k - px;
      tree.scrollTop = (tree.scrollTop + py) * k - py;
    },
    { passive: false },
  );
  // Dragging the tree pans it; the pointer is captured so the listeners stay on the tree (re-drawn on every choice).
  let drag: { x: number; y: number; left: number; top: number; moved: boolean } | null = null;
  tree.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY, left: tree.scrollLeft, top: tree.scrollTop, moved: false };
  });
  tree.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) tree.setPointerCapture(event.pointerId);
    drag.moved = true;
    tree.classList.add('tech-dragging');
    tree.scrollLeft = drag.left - dx;
    tree.scrollTop = drag.top - dy;
  });
  const endDrag = (): void => {
    if (drag?.moved) {
      // A drag is not a click on the node it ended over.
      const stop = (event: Event): void => {
        event.stopPropagation();
        event.preventDefault();
      };
      tree.addEventListener('click', stop, { capture: true, once: true });
      window.setTimeout(() => tree.removeEventListener('click', stop, { capture: true }), 0);
    }
    drag = null;
    tree.classList.remove('tech-dragging');
  };
  tree.addEventListener('pointerup', endDrag);
  tree.addEventListener('pointercancel', endDrag);
  const tools = el('div', 'tech-tools');
  const toolButton = (label: string, tip: string, onClick: () => void): HTMLButtonElement => {
    const button = el('button', 'button button-small', label);
    button.type = 'button';
    button.dataset.tip = tip;
    button.addEventListener('click', onClick);
    return button;
  };
  tools.append(
    toolButton('−', 'Zoom out (or scroll on the tree)', () => applyZoom(researchView.zoom / 1.2)),
    toolButton('+', 'Zoom in', () => applyZoom(researchView.zoom * 1.2)),
    toolButton('Fit', 'Show the whole tree', () => {
      applyZoom(Math.min(tree.clientWidth / fullW, tree.clientHeight / fullH));
      tree.scrollLeft = 0;
      tree.scrollTop = 0;
    }),
  );
  const legend = el('div', 'tech-legend');
  for (const [cls, text] of [
    ['tech-ready', 'Ready'],
    ['tech-needsScience', 'Needs more science'],
    ['tech-needsMilestone', 'Needs a milestone'],
    ['tech-needsResearch', 'Needs other research'],
    ['tech-done', 'Researched'],
  ] as const) {
    if (cls === 'tech-needsMilestone' && host.scienceMode) continue;
    const item = el('span', 'tech-legend-item');
    item.append(el('span', `tech-swatch ${cls}`), document.createTextNode(text));
    legend.append(item);
  }
  tools.append(legend);

  const node = host.catalog.tech.find((candidate) => candidate.id === chosen) ?? host.catalog.tech[0]!;
  const state = nodeState(career, node, host.scienceMode);
  const blocker = state === 'done' ? null : researchBlocker(career, node.id, host.catalog, host.scienceMode);
  const [what = node.description, opens] = node.description.split(' Opens: ');
  side.append(el('div', 'tech-side-title', node.name), el('div', 'career-item-text', what));
  if (opens) side.append(el('div', 'subheading', 'Opens up'), el('div', 'career-item-text', opens.charAt(0).toUpperCase() + opens.slice(1)));
  side.append(el('div', 'subheading', 'Unlocks'), el('div', 'career-item-unlocks', unlockSummary(node, host.catalog) || 'Nothing new to build'));
  if (state === 'done') side.append(el('div', 'tech-side-state', 'Researched'));
  else if (blocker) {
    side.append(el('div', 'career-item-blocker', blocker));
    if (state === 'needsMilestone') {
      const ids = (node.requiresMilestones ?? []).filter((id) => !career.milestones.includes(id));
      for (const id of ids) side.append(el('div', 'career-item-text', `${MILESTONE_NAMES[id] ?? id}: ${MILESTONE_HOW[id]}`));
    }
  } else {
    const button = el('button', 'button tech-research', `Research for ${formatScience(node.costScience)}`);
    button.type = 'button';
    button.addEventListener('click', () => {
      host.research(node.id);
      choose(node.id);
    });
    side.append(button);
  }
  const main = el('div', 'tech-main');
  main.append(tools, tree);
  const layout = el('div', 'tech-layout');
  layout.append(main, side);
  overlay.show('Research and Development', [careerSummary(career, host.scienceMode), layout], [{ label: 'Done', onClick: host.close, primary: true }]);
  // Put the tree back where it was (re-drawn on every choice), or bring the chosen node into view the first time.
  requestAnimationFrame(() => {
    if (chosenId !== null) {
      tree.scrollLeft = researchView.left;
      tree.scrollTop = researchView.top;
    }
    const at = box(node.id);
    const z = researchView.zoom;
    const visible = at.x * z >= tree.scrollLeft && (at.x + NODE_W) * z <= tree.scrollLeft + tree.clientWidth && at.y * z >= tree.scrollTop && (at.y + NODE_H) * z <= tree.scrollTop + tree.clientHeight;
    if (!visible) {
      tree.scrollLeft = Math.max(0, (at.x + NODE_W / 2) * z - tree.clientWidth / 2);
      tree.scrollTop = Math.max(0, (at.y + NODE_H / 2) * z - tree.clientHeight / 2);
    }
  });
}

export interface MissionControlHost {
  career(): CareerState;
  readonly catalog: Catalog;
  /** The least a launch can be paid from (see `fundsFloor`). */
  fundsFloor(): number;
  readonly homeBodyId: string;
  readonly scienceMode: boolean;
  close(): void;
}

/** Mission control: the milestones (how to reach each, and the next goal marked), the science list by body, and the facilities. */
export function showMissionControl(overlay: Overlay, host: MissionControlHost): void {
  const career = host.career();
  const catalog = host.catalog;
  const goal = nextGoal(career.milestones);
  const milestones = el('div', 'career-list mission-milestones');
  const order = [...GOAL_ORDER, ...MILESTONE_IDS.filter((id) => !GOAL_ORDER.includes(id))];
  for (const id of order) {
    const reached = career.milestones.includes(id);
    const reward = catalog.career.milestones[id];
    const row = el('div', `career-item${reached ? ' career-done' : ''}${id === goal ? ' career-next' : ''}`);
    const head = el('div', 'career-item-head');
    head.append(
      el('span', 'career-item-name', `${reached ? '✓ ' : ''}${MILESTONE_NAMES[id] ?? id}${id === goal ? ' · next goal' : ''}`),
      el('span', 'career-item-cost', reached ? 'Reached' : host.scienceMode ? 'Achievement' : `${formatFunds(reward.funds)} · ${formatScience(reward.science)}`),
    );
    row.append(head);
    if (!reached) row.append(el('div', 'career-item-text', MILESTONE_HOW[id]));
    milestones.append(row);
  }
  const heading = (text: string): HTMLElement => el('div', 'panel-title', text);
  const science = scienceSection(career, catalog, host.homeBodyId);

  // The launchpad (2026-12-01): its limit is set by the launchpad branch of the research tree, in both modes.
  const limitKg = allowed(career, catalog).launchMassLimitKg;
  const nextPad = catalog.tech.find((node) => !career.researched.includes(node.id) && (node.unlocks.launchMassLimitKg !== undefined || node.unlocks.unlimitedLaunchMass));
  const launchpad = el('div', 'career-item');
  launchpad.append(
    el('div', 'career-item-name', Number.isFinite(limitKg) ? `Launchpad: rockets up to ${formatMass(limitKg)}` : 'Launchpad: no weight limit'),
    el(
      'div',
      'career-item-text',
      nextPad
        ? `Research ${nextPad.name} (${formatScience(nextPad.costScience)}) to raise it to ${nextPad.unlocks.unlimitedLaunchMass ? 'any weight' : formatMass(nextPad.unlocks.launchMassLimitKg!)}.`
        : 'The launch complex is finished.',
    ),
  );
  if (host.scienceMode) {
    overlay.show('Mission control', [careerSummary(career, true), heading('Milestones'), milestones, heading('Science'), science, heading('Facilities'), launchpad], [{ label: 'Done', onClick: host.close, primary: true }]);
    return;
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
  overlay.show(
    'Mission control',
    [careerSummary(career, host.scienceMode), heading('Milestones'), milestones, heading('Science'), science, heading('Facilities'), launchpad, budget],
    [{ label: 'Done', onClick: host.close, primary: true }],
  );
}

/** Remembered while the game runs: whether the science list shows only what is still to collect. */
let openOnly = false;

/** "3.5 / 10.8 science": what is collected of a cap. */
const ofCap = (collected: number, cap: number): string => `${collected.toLocaleString('en-US', { maximumFractionDigits: 1 })} / ${formatScience(cap)}`;

/** A subject counts as done when what is left of it would pay under a tenth of a point. */
const SUBJECT_DONE = 0.1;

/**
 * The science list (Milestone KS, KSP's "science archives"): every subject of the experiments researched so far, grouped by
 * body, each with what is collected of its cap. Bodies already worked at (and the home world) start open; the rest are folded.
 */
export function scienceSection(career: CareerState, catalog: Catalog, homeBodyId: string): HTMLElement {
  const box = el('div', 'career-item science-section');
  const usable = allowed(career, catalog).parts;
  const usableExperiments = new Set(catalog.partList.filter((part) => part.instrument && (!usable || usable.has(part.id))).map((part) => part.instrument!.id));
  const allRows = scienceList(career, catalog);
  const rows = allRows.filter((row) => usableExperiments.has(row.experimentId));
  const hidden = new Set(allRows.filter((row) => !usableExperiments.has(row.experimentId)).map((row) => row.experiment));
  const left = (row: ScienceListRow): number => Math.max(0, row.cap - row.collected);
  const done = (row: ScienceListRow): boolean => left(row) < SUBJECT_DONE;
  const sum = (list: readonly ScienceListRow[], value: (row: ScienceListRow) => number): number => list.reduce((total, row) => total + value(row), 0);
  box.append(
    el('div', 'career-item-name', `Science collected: ${ofCap(sum(rows, (row) => row.collected), sum(rows, (row) => row.cap))}`),
    el(
      'div',
      'career-item-text',
      'Each experiment pays once per situation, and per biome where it cares: landed or flying low for a crew report, landed for a seismometer, and so on. A result brought home pays most of what is left; sent by radio, only part (all of it for a crew report). Repeating a subject pays less each time.',
    ),
  );
  if (hidden.size > 0) box.append(el('div', 'career-item-text', `Not researched yet: ${[...hidden].join(', ')}.`));

  const toggle = el('label', 'science-toggle');
  const check = el('input');
  check.type = 'checkbox';
  check.checked = openOnly;
  toggle.append(check, document.createTextNode(' Show only what is still to collect'));
  box.append(toggle);

  // Worked at: the home world, and any body with something collected.
  const visited = new Set<string>([homeBodyId, ...Object.keys(career.scienceCollected).map((key) => parseSubjectKey(key).bodyId)]);
  const groups = el('div', 'science-groups');
  const draw = (): void => {
    groups.replaceChildren();
    const bodyIds = [...new Set(rows.map((row) => row.bodyId))];
    bodyIds.sort((a, b) => Number(visited.has(b)) - Number(visited.has(a)));
    for (const bodyId of bodyIds) {
      const bodyRows = rows.filter((row) => row.bodyId === bodyId);
      const shown = openOnly ? bodyRows.filter((row) => !done(row)) : bodyRows;
      const name = catalog.bodies[bodyId]?.name ?? bodyId;
      const group = el('details', 'science-group');
      group.open = visited.has(bodyId);
      const summary = el('summary', 'science-group-head');
      summary.append(
        el('span', 'science-group-name', `${name}${visited.has(bodyId) ? '' : ' · not visited'}`),
        el('span', 'science-group-count', ofCap(sum(bodyRows, (row) => row.collected), sum(bodyRows, (row) => row.cap))),
      );
      group.append(summary);
      const list = el('div', 'science-list');
      for (const row of [...shown].sort((a, b) => a.experiment.localeCompare(b.experiment) || b.cap - a.cap)) {
        const line = el('div', `science-row${done(row) ? ' science-collected' : row.collected > 0 ? ' science-sent' : ''}`);
        const value = done(row) ? `✓ ${formatScience(row.collected)}` : ofCap(row.collected, row.cap);
        line.append(el('span', '', `${row.experiment}: ${row.where}`), el('span', '', value));
        list.append(line);
      }
      if (shown.length === 0) list.append(el('div', 'science-row science-collected', 'Everything here is collected.'));
      group.append(list);
      groups.append(group);
    }
  };
  check.addEventListener('change', () => {
    openOnly = check.checked;
    draw();
  });
  draw();
  box.append(groups);
  return box;
}
