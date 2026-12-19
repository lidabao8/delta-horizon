import { attachStageDrag, type StageDragHost } from './stageDrag';
import type { StageMove } from '../sim/vessel/stageMoves';
import type { PartDef } from '../sim/data/partSchema';
import type { StackPart } from '../sim/vessel/assemble';
import type { VesselStats } from '../sim/vessel/deltaV';
import { el, TextCell } from './dom';
import { icon } from './icons';
import { partIconName } from './partIcon';
import { GameWindow } from './window';
import { setRichTip } from './tooltip';
import { formatClock, formatSpeed } from './format';
import { PALETTE_GROUPS, groupOf } from './paletteGroups';
import { EngineerPanel } from './engineerPanel';
import { guideTarget } from './guide';
import { formatMass } from './format';
import { PLANET_IDS, type BudgetLeg } from '../sim/vessel/budget';
import { paletteModel } from './paletteGroups';
import { BuilderMenu, type BuilderMenuAction, type BuilderMenuModel } from './builderMenu';

export interface BuilderPanelActions {
  /** The research that unlocks a part and its cost, or null (Sandbox, or no node unlocks it). 2026-12-01. */
  researchFor(partId: string): { readonly name: string; readonly costScience: number } | null;
  /** Opens the research screen on the node that unlocks a part. */
  openResearchFor(partId: string): void;
  /** A palette part was pressed; the scene decides whether it becomes a drag or a click. */
  beginPaletteDrag(partId: string, event: PointerEvent): void;
  carryPalettePart(partId: string): void;
  rename(name: string): void;
  /** `done` is true when the slider is released, which ends the undo step. */
  setThrustLimit(fraction: number, done: boolean): void;
  undo(): void;
  redo(): void;
  newDesign(): void;
  saveDesign(): void;
  openLibrary(): void;
  deleteSelected(): void;
  toggleSymmetry(): void;
  setCrossfeed(on: boolean): void;
  /** Moves a part (and its twin) into a stage; one past the last makes a new stage. */
  setStage(partId: string, stage: number): void;
  /** A part dragged in the staging list to another stage, or between two (a new stage there). */
  moveToStage(partId: string, move: StageMove): void;
  /** The part the staging list points at (hovered or dragged), or null. */
  highlightPart(partId: string | null): void;
  resetStaging(): void;
  /** Chooses the stage whose centre of thrust the builder marks (again to go back to the first). */
  selectStage(stage: number): void;
  setEngineerBody(bodyId: string): void;
  launch(): void;
  /** Back to the space centre. */
  back(): void;
  /** The Δv map (Milestone UX). */
  deltaVMap(): void;
  /** An item of the part menu was chosen. */
  menuAction(action: BuilderMenuAction): void;
  /** Shows or hides the engineer's panel (the Δv tools). */
  toggleEngineer?(): void;
}

/** One stage in the staging list, and the parts it fires (a twin pair once). */
export interface StagingRow {
  readonly stage: number;
  readonly parts: readonly { readonly id: string; readonly label: string; readonly partId?: string }[];
}

/** What the panel says about the selected part beyond its size. */
export interface BuilderSelectionInfo {
  readonly stage: number | null;
  /** For an engine: the tanks it drains, soonest dropped first, each tier draining together. */
  readonly drainOrder: readonly (readonly string[])[];
  readonly crossfeed: boolean;
  readonly mirrored: boolean;
}

export interface BuilderPanelState {
  /** The Δv budget's legs, and the Δv the rocket has in vacuum. */
  readonly budget: { readonly legs: readonly BudgetLeg[]; readonly haveMS: number };
  readonly name: string;
  readonly selected: StackPart | null;
  readonly selectedInfo: BuilderSelectionInfo | null;
  readonly canDeleteSelected: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Reasons the design cannot be launched; empty when it can. */
  readonly issues: readonly string[];
  /** Things that do not stop a launch but the player should know (thrust that will turn the rocket). */
  readonly warnings: readonly string[];
  readonly stats: VesselStats;
  readonly engineerPanelOpen: boolean;
  readonly engineerBodyId: string;
  /** The engineer's structural preview line (Milestone 10); empty when there is nothing to say. */
  readonly structureNote?: string;
  readonly engineerBodies: readonly { readonly id: string; readonly name: string }[];
  readonly symmetric: boolean;
  /** A short note to the player, or null. */
  readonly notice: string | null;
  readonly staging: readonly StagingRow[];
  /** The stage chosen in the staging list (its press number), or null for none. */
  readonly selectedStage: number | null;
  /** Whether the player has edited the staging (so it can be put back to automatic). */
  readonly manualStaging: boolean;
  /** The lowest thrust limit research allows (0 in Sandbox). */
  readonly minThrustLimit: number;
  /** Parts not researched yet, which the palette shows as locked. */
  readonly lockedParts: readonly string[];
  /** Parts researched but not yet used (2026-12-01), marked new. */
  readonly newParts: readonly string[];
}

const button = (label: string, onClick: () => void, className = 'button button-small'): HTMLButtonElement => {
  const element = el('button', className, label);
  element.type = 'button';
  element.addEventListener('click', () => {
    onClick();
    element.blur();
  });
  return element;
};

/** A square icon button of the top bar or toolbar, KSP-style. */
const iconButton = (name: string, tip: string, onClick: () => void, className = ''): HTMLButtonElement => {
  const element = el('button', `bp-icon-button ${className}`.trim());
  element.type = 'button';
  element.dataset.tip = tip;
  element.append(icon(name));
  element.addEventListener('click', () => {
    onClick();
    element.blur();
  });
  return element;
};

const GROUP_ICONS: Readonly<Record<string, string>> = {
  Command: 'capsule',
  Propellant: 'tank',
  Engines: 'engine',
  Coupling: 'decoupler',
  Structure: 'truss',
  Utility: 'parachute',
  'Power and radio': 'battery',
  Science: 'science',
};

type SortKey = 'catalog' | 'name' | 'mass' | 'cost' | 'size';

/** The part's figures for its hover card (Milestone LF, A4.2). */
function partCardLines(part: PartDef): [string, string][] {
  const lines: [string, string][] = [
    ['Mass', formatMass(part.dryMassKg)],
    ['Size', `${part.diameterM} m × ${part.heightM} m`],
    ['Crash tolerance', `${part.crashToleranceMS} m/s`],
  ];
  if (part.maxTempK) lines.push(['Max. temp.', `${part.maxTempK.toLocaleString('en-US')} K`]);
  if (part.engine) {
    lines.push(['Thrust (vac.)', `${(part.engine.thrustVacN / 1000).toFixed(1)} kN`]);
    lines.push(['Isp (sea / vac.)', `${part.engine.ispSlS} s / ${part.engine.ispVacS} s`]);
  }
  if (part.tank) lines.push(['Width', `${part.tank.minDiameterM}–${part.tank.maxDiameterM} m (resizable)`]);
  if (part.battery) lines.push(['Stores', `${(part.battery.capacityJ / 1000).toLocaleString('en-US')} kJ`]);
  if (part.solar) lines.push(['Power', `${part.solar.wattsAtHome} W at Cradle`]);
  if (part.parachute) lines.push(['Parachute', 'opens in thin air when armed']);
  return lines;
}

/**
 * The builder's interface in KSP's assembly-building layout (Milestone LF):
 * a top bar (undo, redo, mirror; the design name; New, Load, Save, Launch,
 * Exit), the parts list on the left with category tabs and sortable columns,
 * the staging stack on the right with each stage's figures and the total Δv,
 * and windows for the selected part, the engineer's report and the Δv budget,
 * opened from a toolbar at the bottom right.
 */
export class BuilderPanel {
  readonly element = el('div', 'builder-panel bp');
  readonly engineer = new EngineerPanel();
  private readonly menu: BuilderMenu;
  private readonly name = el('input', 'builder-name');
  private readonly search = el('input', 'builder-search');
  private readonly selection = el('div', 'builder-selection');
  private readonly budgetSelect = el('select', 'builder-budget-select');
  private readonly budgetText = el('div', 'builder-budget');
  private budgetLegs: readonly BudgetLeg[] = [];
  private budgetKey = '';
  private readonly issues = el('ul', 'builder-issues');
  private readonly warnings = el('ul', 'builder-warnings');
  private readonly notice = el('div', 'builder-notice');
  private readonly symmetry: HTMLButtonElement;
  private readonly staging = el('div', 'builder-staging bp-stack');
  private partsColumn: HTMLElement | null = null;
  private stagingPanel: HTMLElement | null = null;
  private span: { left: number; right: number; atMs: number; width: number } | null = null;
  private readonly resetStaging: HTMLButtonElement;
  private stagingKey = '';
  private warningsKey = '';
  private readonly paletteItems = new Map<string, HTMLButtonElement>();
  private readonly thumbnails: Record<string, string> = {};
  private lockedKey = '';
  private newKey = '';
  private newParts: ReadonlySet<string> = new Set();
  /** Whether the list hides parts not researched yet (2026-12-01); remembered in this browser. */
  private hideLocked = readFlag('dh-hide-locked');
  private readonly hideLockedButton: HTMLButtonElement;
  /** Career only: the design's cost and mass against the funds and the launchpad. */
  readonly careerLine = el('div', 'builder-career');
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;
  private readonly launch: HTMLButtonElement;
  private selectionKey: string | null = null;
  private issuesKey = '';
  private readonly totalDv: TextCell;
  private readonly warningCount: TextCell;
  private readonly warningBadge = el('button', 'bp-warning-badge');
  private readonly selectionWindow: GameWindow;
  private readonly reportWindow: GameWindow;
  private readonly budgetWindow: GameWindow;
  private readonly craftStats = el('div', 'bp-craft-stats');
  private readonly grid = el('div', 'palette-grid bp-grid');
  private readonly tabs = el('div', 'bp-tabs');
  private group: string | null = null;
  private sort: SortKey = 'catalog';
  private readonly defs: ReadonlyMap<string, PartDef>;
  private readonly order: readonly PartDef[];

  constructor(parts: readonly PartDef[], private readonly actions: BuilderPanelActions) {
    this.menu = new BuilderMenu((action) => actions.menuAction(action));
    this.defs = new Map(parts.map((part) => [part.id, part]));
    this.order = parts.filter((part) => !part.retired);
    this.name.type = 'text';
    this.name.maxLength = 40;
    this.name.setAttribute('aria-label', 'Design name');
    this.name.addEventListener('change', () => actions.rename(this.name.value));
    this.name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.name.blur();
    });
    this.budgetSelect.addEventListener('change', () => (this.budgetKey = ''));

    // ---- Top bar
    const top = el('div', 'bp-top');
    this.undo = iconButton('undo', 'Undo', actions.undo);
    this.redo = iconButton('redo', 'Redo', actions.redo);
    this.symmetry = iconButton('mirror', 'Mirror: side parts and boosters go on in mirrored pairs', actions.toggleSymmetry, 'bp-round');
    this.symmetry.dataset.tipKey = 'R';
    const left = el('div', 'bp-top-left');
    left.append(this.undo, this.redo, this.symmetry);
    const center = el('div', 'bp-top-center');
    center.append(this.name);
    const right = el('div', 'bp-top-right');
    this.launch = guideTarget(iconButton('launch', 'Launch', actions.launch, 'bp-green'), 'launch');
    right.append(
      iconButton('newDesign', 'New design', actions.newDesign, 'bp-cyan'),
      iconButton('load', 'Load a design or subassembly', actions.openLibrary, 'bp-yellow'),
      iconButton('save', 'Save the design', actions.saveDesign, 'bp-blue'),
      this.launch,
      iconButton('exit', 'Back to the space center', actions.back, 'bp-red'),
    );
    top.append(left, center, right);

    // ---- Parts list (left): category tabs, search, sortable heads, grid
    const partsPanel = el('div', 'bp-parts');
    const tab = (name: string, tip: string, groupName: string | null) => {
      const b = iconButton(name, tip, () => {
        this.group = this.group === groupName ? null : groupName;
        this.refilter();
      }, 'bp-tab');
      b.dataset.group = groupName ?? '';
      this.tabs.append(b);
    };
    tab('snap', 'All parts', null);
    for (const group of PALETTE_GROUPS) if (this.order.some((part) => groupOf(part) === group)) tab(GROUP_ICONS[group] ?? 'part', group, group);
    const main = el('div', 'bp-parts-main');
    this.search.type = 'search';
    this.search.placeholder = 'Enter search…';
    this.search.setAttribute('aria-label', 'Search parts');
    this.search.addEventListener('input', () => this.refilter());
    this.search.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.search.value = '';
        this.refilter();
        this.search.blur();
      }
    });
    const heads = el('div', 'bp-heads');
    for (const [key, label] of [['name', 'Name'], ['mass', 'Mass'], ['cost', 'Cost'], ['size', 'Size']] as const) {
      const head = button(label, () => {
        this.sort = this.sort === key ? 'catalog' : key;
        for (const h of heads.children) h.classList.toggle('bp-head-on', (h as HTMLElement).dataset.key === this.sort);
        this.refilter();
      }, 'bp-head');
      head.dataset.key = key;
      heads.append(head);
    }
    for (const part of this.order) {
      const item = el('button', 'button palette-part');
      item.type = 'button';
      item.dataset['partId'] = part.id;
      const picture = el('img', 'palette-thumb');
      picture.alt = '';
      picture.draggable = false;
      picture.hidden = true;
      item.append(picture, el('span', 'palette-name', part.name));
      item.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (item.classList.contains('palette-locked')) return;
        actions.beginPaletteDrag(part.id, event);
      });
      item.addEventListener('dblclick', () => {
        if (!item.classList.contains('palette-locked')) actions.carryPalettePart(part.id);
      });
      // A locked part opens the research that unlocks it (2026-12-01).
      item.addEventListener('click', () => {
        if (item.classList.contains('palette-locked')) actions.openResearchFor(part.id);
      });
      setRichTip(item, () => this.partCard(part, item.classList.contains('palette-locked')));
      this.paletteItems.set(part.id, item);
      this.grid.append(item);
    }
    this.hideLockedButton = button('Hide locked', () => {
      this.hideLocked = !this.hideLocked;
      writeFlag('dh-hide-locked', this.hideLocked);
      this.hideLockedButton.classList.toggle('bp-head-on', this.hideLocked);
      this.refilter();
    }, 'bp-head bp-hide-locked');
    this.hideLockedButton.dataset.tip = 'Hide the parts not researched yet';
    this.hideLockedButton.classList.toggle('bp-head-on', this.hideLocked);
    this.hideLockedButton.hidden = true;
    heads.append(this.hideLockedButton);
    main.append(this.search, heads, this.grid, this.notice);
    const funds = el('div', 'bp-funds');
    const fundsInner = el('div', 'hazard');
    const fundsBox = el('div', 'hazard-inner bp-funds-inner');
    fundsBox.append(this.careerLine);
    fundsInner.append(fundsBox);
    this.warningBadge.type = 'button';
    this.warningBadge.dataset.tip = "Warnings: open the engineer's report";
    const warnCount = el('span');
    this.warningBadge.append(icon('warning'), warnCount);
    this.warningCount = new TextCell(warnCount);
    this.warningBadge.addEventListener('click', () => this.toggle(this.reportWindow));
    funds.append(fundsInner, this.warningBadge);
    partsPanel.append(this.tabs, main);
    const partsColumn = el('div', 'bp-parts-column');
    partsColumn.append(partsPanel, funds);
    this.partsColumn = partsColumn;

    // ---- Staging (right)
    const stagingPanel = el('div', 'bp-staging');
    this.stagingPanel = stagingPanel;
    this.resetStaging = button('RESET', actions.resetStaging, 'bp-reset');
    this.resetStaging.dataset.tip = 'Put the staging back to the automatic sequence';
    const total = el('div', 'hazard bp-total');
    const totalInner = el('div', 'hazard-inner bp-total-inner');
    total.append(totalInner);
    this.totalDv = new TextCell(totalInner);
    const foot = el('div', 'bp-staging-foot');
    foot.append(total, this.resetStaging);
    stagingPanel.append(this.staging, foot);

    // ---- Windows
    this.selectionWindow = new GameWindow({ id: 'builder-selected', title: 'Selected part', className: 'bp-window', at: { x: 0, y: 0 } });
    this.selectionWindow.body.append(this.selection);
    this.reportWindow = new GameWindow({ id: 'builder-report', title: "Engineer's Report", onClose: () => this.toggle(this.reportWindow), className: 'bp-window bp-report' });
    this.reportWindow.body.append(el('div', 'subheading', 'Craft Stats'), this.craftStats, el('div', 'subheading', 'Design checklist'), this.issues, this.warnings);
    this.budgetWindow = new GameWindow({ id: 'builder-budget', title: 'Δv budget', onClose: () => this.toggle(this.budgetWindow), className: 'bp-window bp-budget' });
    this.budgetWindow.body.append(this.budgetSelect, this.budgetText, button('Δv map', actions.deltaVMap, 'button button-small'));
    this.budgetWindow.element.hidden = true;
    // The report opens only when asked for (its toolbar button, or the warning badge), not over a new design.
    this.reportWindow.element.hidden = true;

    // ---- Toolbar (bottom right)
    const toolbar = el('div', 'bp-toolbar');
    toolbar.append(
      iconButton('engineer', "Engineer's report", () => this.toggle(this.reportWindow)),
      iconButton('deltaV', 'Δv tools: the figures for every stage', () => actions.toggleEngineer?.()),
      iconButton('map', 'Δv budget for a destination', () => this.toggle(this.budgetWindow)),
    );
    (toolbar.lastElementChild as HTMLElement).dataset.tipKey = '';
    (toolbar.children[1] as HTMLElement).dataset.tipKey = 'Tab';

    const hint = el('div', 'builder-hint bp-hint', 'Drag parts onto the rocket; drop one on the parts list to delete it. Tab: Δv tools.');
    this.element.append(this.menu.element, top, partsColumn, stagingPanel, this.selectionWindow.element, this.reportWindow.element, this.budgetWindow.element, toolbar, hint);
    this.refilter();
  }

  private toggle(win: GameWindow): void {
    win.element.hidden = !win.element.hidden;
  }

  /** Re-applies the category tab, the search words and the sort to the parts grid. */
  private refilter(): void {
    const words = this.search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (const b of this.tabs.children) b.classList.toggle('bp-tab-on', ((b as HTMLElement).dataset.group || null) === this.group);
    const sorted = [...this.order];
    const by: Record<SortKey, (p: PartDef) => number | string> = {
      catalog: (p) => this.order.indexOf(p),
      name: (p) => p.name,
      mass: (p) => p.dryMassKg,
      cost: (p) => p.costFunds,
      size: (p) => p.diameterM,
    };
    const key = by[this.sort];
    sorted.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return typeof ka === 'string' ? ka.localeCompare(kb as string) : (ka as number) - (kb as number);
    });
    for (const part of sorted) {
      const item = this.paletteItems.get(part.id)!;
      const group = groupOf(part);
      const text = `${part.name} ${group}`.toLowerCase();
      const hiddenLocked = this.hideLocked && item.classList.contains('palette-locked');
      item.hidden = hiddenLocked || !((this.group === null || this.group === group) && words.every((word) => text.includes(word)));
      this.grid.append(item);
    }
  }

  /** The hover card for a part in the list: name, picture, figures, what it does, cost. */
  private partCard(part: PartDef, locked: boolean): HTMLElement {
    const card = el('div', 'part-card');
    card.append(el('div', 'part-card-title', part.name));
    const body = el('div', 'part-card-body');
    const picture = el('div', 'part-card-picture');
    if (this.thumbnails[part.id]) {
      const img = el('img');
      img.src = this.thumbnails[part.id]!;
      picture.append(img);
    } else picture.append(icon(partIconName(part)));
    const stats = el('div', 'part-card-stats');
    for (const [label, value] of partCardLines(part)) {
      const line = el('div');
      line.append(el('b', undefined, `${label}: `), document.createTextNode(value));
      stats.append(line);
    }
    body.append(picture, stats);
    const details = paletteModel([part], new Set(locked ? [part.id] : [])).at(0)?.entries.at(0)?.details ?? '';
    card.append(body, el('div', 'part-card-text', details.replace(`${part.name}: `, '')));
    const foot = el('div', 'part-card-foot');
    const research = locked ? this.actions.researchFor(part.id) : null;
    const lockedText = research ? `Research ${research.name} (${Math.round(research.costScience)} science): click to open it` : 'Not researched yet';
    foot.append(el('span', 'part-card-cost', `Cost: ₣${part.costFunds.toLocaleString('en-US')}`), el('span', 'part-card-more', locked ? lockedText : this.newParts.has(part.id) ? 'New: drag onto the rocket' : 'Drag onto the rocket'));
    card.append(foot);
    return card;
  }

  /** Shows the part menu at a screen position. */
  showMenu(model: BuilderMenuModel, x: number, y: number): void {
    this.menu.show(model, x, y);
  }

  /** Gives the parts grid its pictures (image data URLs by part id). */
  setThumbnails(urls: Readonly<Record<string, string>>): void {
    for (const [id, item] of this.paletteItems) {
      const picture = item.querySelector('img');
      if (picture && urls[id]) {
        picture.src = urls[id];
        picture.hidden = false;
        this.thumbnails[id] = urls[id];
      }
    }
  }

  /**
   * The screen strip between the parts list and the staging column (2026-12-05), where the rocket stands: on a narrow screen a fixed
   * share of the width put it behind the parts list. Measured at most twice a second, or when the width changes.
   */
  freeSpan(screenWidth: number): { readonly left: number; readonly right: number } | null {
    const now = performance.now();
    if (!this.span || this.span.width !== screenWidth || now - this.span.atMs >= 500) {
      const left = this.partsColumn?.getBoundingClientRect().right ?? 0;
      const right = this.stagingPanel?.getBoundingClientRect().left ?? screenWidth;
      this.span = { left, right, atMs: now, width: screenWidth };
    }
    return this.span.right - this.span.left > 80 ? this.span : null;
  }

  update(state: BuilderPanelState): void {
    if (document.activeElement !== this.name && this.name.value !== state.name) this.name.value = state.name;
    this.undo.disabled = !state.canUndo;
    this.redo.disabled = !state.canRedo;
    this.launch.disabled = state.issues.length > 0;
    this.launch.dataset.tip = state.issues.length > 0 ? `Cannot launch: ${state.issues[0]}` : 'Launch';
    this.engineer.element.hidden = !state.engineerPanelOpen;
    if (state.engineerPanelOpen) this.engineer.update(state.stats, state.engineerBodies, state.engineerBodyId, this.actions.setEngineerBody, state.structureNote ?? '');
    this.symmetry.classList.toggle('bp-round-on', state.symmetric);
    this.symmetry.dataset.tip = `Mirror ${state.symmetric ? 'on' : 'off'}: side parts and boosters go on in mirrored pairs`;
    this.notice.hidden = state.notice === null;
    if (state.notice !== null && this.notice.textContent !== state.notice) this.notice.textContent = state.notice;
    this.resetStaging.disabled = !state.manualStaging;
    this.updateStaging(state.staging, state.selectedStage, state.stats);
    this.updateBudget(state.budget);
    this.totalDv.set(formatSpeed(state.stats.totalVacuumDeltaVMS).replace(' ', ''));
    const warningsKey = state.warnings.join('\n');
    if (warningsKey !== this.warningsKey) {
      this.warningsKey = warningsKey;
      this.warnings.replaceChildren(...state.warnings.map((warning) => el('li', undefined, warning)));
    }
    this.warningCount.set(String(state.issues.length + state.warnings.length));
    this.warningBadge.classList.toggle('bp-warning-on', state.issues.length + state.warnings.length > 0);

    const lockedKey = state.lockedParts.join(',');
    if (lockedKey !== this.lockedKey) {
      this.lockedKey = lockedKey;
      for (const [id, item] of this.paletteItems) item.classList.toggle('palette-locked', state.lockedParts.includes(id));
      this.hideLockedButton.hidden = state.lockedParts.length === 0;
      this.refilter();
    }
    const newKey = state.newParts.join(',');
    if (newKey !== this.newKey) {
      this.newKey = newKey;
      this.newParts = new Set(state.newParts);
      for (const [id, item] of this.paletteItems) item.classList.toggle('palette-new', this.newParts.has(id));
    }

    const issuesKey = state.issues.join('\n');
    if (issuesKey !== this.issuesKey) {
      this.issuesKey = issuesKey;
      this.issues.replaceChildren(...state.issues.map((issue) => el('li', undefined, issue)));
    }
    const stageCount = state.staging.length;
    const craftKey = `${formatMass(state.stats.totalMassKg)}|${stageCount}`;
    if (this.craftStats.dataset.key !== craftKey) {
      this.craftStats.dataset.key = craftKey;
      this.craftStats.replaceChildren(
        ...[
          ['Mass', formatMass(state.stats.totalMassKg)],
          ['Stages', String(stageCount)],
          ['Δv (vac.)', formatSpeed(state.stats.totalVacuumDeltaVMS)],
        ].map(([label, value]) => {
          const row = el('div', 'ctl-stat');
          row.append(el('span', 'ctl-stat-label', label!), el('span', 'ctl-stat-value', value!));
          return row;
        }),
      );
    }
    this.updateSelection(state);
  }

  /** The Δv budget: a destination picker, what it needs and what the rocket has. */
  private updateBudget(budget: BuilderPanelState['budget']): void {
    if (this.budgetLegs.length !== budget.legs.length) {
      this.budgetLegs = budget.legs;
      this.budgetSelect.replaceChildren(...budget.legs.map((leg) => {
        const option = el('option', undefined, leg.name);
        option.value = leg.id;
        return option;
      }));
      this.budgetSelect.value = 'lumenLanding';
    }
    const leg = budget.legs.find((candidate) => candidate.id === this.budgetSelect.value) ?? budget.legs[0];
    if (!leg) return;
    const key = `${leg.id}/${Math.round(budget.haveMS)}`;
    if (key === this.budgetKey) return;
    this.budgetKey = key;
    const margin = budget.haveMS - leg.cumulativeMS;
    const planet = PLANET_IDS.find((id) => leg.id.startsWith(id));
    const mission = budget.legs.filter((candidate) => (planet ? candidate.id === 'cradleOrbit' || candidate.id.startsWith(planet) : candidate.id !== 'return' && !PLANET_IDS.some((id) => candidate.id.startsWith(id))));
    const rows = mission.filter((candidate) => mission.indexOf(candidate) <= mission.indexOf(leg)).map((candidate) => `${candidate.name} ${Math.round(candidate.legMS).toLocaleString('en-US')}`);
    this.budgetText.replaceChildren(
      el('div', margin >= 0 ? 'budget-ok' : 'budget-short', `Needs ${Math.round(leg.cumulativeMS).toLocaleString('en-US')} m/s · you have ${Math.round(budget.haveMS).toLocaleString('en-US')} m/s · margin ${margin >= 0 ? '+' : '−'}${Math.abs(Math.round(margin)).toLocaleString('en-US')} m/s`),
      ...(leg.id === 'return' ? [] : [el('div', 'builder-hint', `${rows.join(' + ')} (m/s)`)]),
      el('div', 'builder-hint', `Assumes ${leg.assumes}. Ascent uses vacuum Δv; allow extra for steering.`),
    );
  }

  /**
   * The staging stack, KSP-style: the last stage at the top, the first at the bottom, numbered down to 0; each stage's
   * figures (vacuum) and an orange Δv chip beside its part icons. Drag an icon onto another stage (or "New stage").
   */
  private updateStaging(rows: readonly StagingRow[], selectedStage: number | null, stats: VesselStats): void {
    const key = JSON.stringify([rows, selectedStage, stats.stages.map((s) => [s.stage, Math.round(s.vacuum.deltaVMS), Math.round(s.burnTimeS)])]);
    if (key === this.stagingKey) return;
    this.stagingKey = key;
    this.staging.replaceChildren();
    const boxes: { stage: number; element: HTMLElement }[] = [];
    const host: StageDragHost = {
      rows: () => boxes.map((box) => {
        const rect = box.element.getBoundingClientRect();
        return { stage: box.stage, top: rect.top, bottom: rect.bottom, open: true, element: box.element };
      }),
      drop: (partId, move) => this.actions.moveToStage(partId, move),
      hover: (partId) => this.actions.highlightPart(partId),
    };
    if (rows.length === 0) {
      this.staging.append(el('div', 'builder-empty', 'Nothing to stage yet.'));
      return;
    }
    [...rows].reverse().forEach((row, reversedIndex) => {
      const index = rows.length - 1 - reversedIndex;
      const label = rows.length - 1 - index;
      const figures = stats.stages.find((s) => s.stage === row.stage);
      const line = el('div', row.stage === selectedStage ? 'staging-row bp-stage staging-selected' : 'staging-row bp-stage');
      line.dataset.tip = 'Click to mark this stage’s center of thrust on the rocket';
      line.addEventListener('click', () => this.actions.selectStage(row.stage));
      const head = el('div', 'bp-stage-head');
      head.append(el('span', 'stack-bars', '‖'), el('span', 'staging-number', String(label)));
      if (figures && figures.vacuum.deltaVMS > 0) head.append(el('span', 'ctl-chip', formatSpeed(figures.vacuum.deltaVMS).replace(' ', '')));
      const chips = el('div', 'bp-stage-icons');
      for (const part of row.parts) {
        const def = part.partId ? this.defs.get(part.partId) : undefined;
        const chip = el('span', `staging-chip stack-icon${def ? '' : ' staging-chip-text'}`);
        if (def) chip.append(icon(partIconName(def)));
        else chip.textContent = part.label;
        chip.dataset.tip = `${part.label}: drag to another stage, or between two for a new one`;
        attachStageDrag(chip, part.id, host);
        chips.append(chip);
      }
      line.append(head, chips);
      if (figures) {
        const fig = el('div', 'bp-stage-figures');
        fig.textContent = `ISP ${Math.round(figures.vacuum.ispS)}s · TWR ${figures.seaLevel.twrAtIgnition.toFixed(2)} · Burn ${formatClock(figures.burnTimeS)}`;
        line.append(fig);
      }
      boxes.push({ stage: row.stage, element: line });
      this.staging.append(line);
    });
  }

  private updateSelection(state: BuilderPanelState): void {
    const part = state.selected;
    const info = state.selectedInfo;
    this.selectionWindow.element.hidden = !part;
    // Rebuild only when the selection or its size changes, so the slider keeps the pointer while dragging.
    const key = part
      ? `${part.instanceId}/${part.diameterM}/${part.heightM}/${state.canDeleteSelected}/${part.def.engine ? 'engine' : ''}/${state.minThrustLimit}/${JSON.stringify(info)}`
      : '';
    if (key === this.selectionKey) return;
    this.selectionKey = key;
    this.selection.replaceChildren();
    if (!part) return;
    this.selectionWindow.setTitle(part.def.name);

    const facts = el('div', 'builder-facts');
    const fact = (label: string, value: string): void => {
      const row = el('div', 'ctl-stat');
      row.append(el('span', 'ctl-stat-label', label), el('span', 'ctl-stat-value', value));
      facts.append(row);
    };
    fact('Dry mass', formatMass(part.dryMassKg));
    if (info?.stage !== null && info?.stage !== undefined) fact('Stage', String(state.staging.length - 1 - state.staging.findIndex((row) => row.stage === info.stage)));
    if (info?.mirrored) fact('Mirrored', 'with its twin');
    if (part.def.tank || part.def.resize) {
      if (part.def.tank) fact('Propellant', formatMass(part.propellantCapacityKg));
      fact('Diameter', `${part.diameterM.toFixed(2)} m`);
      fact('Length', `${part.heightM.toFixed(1)} m`);
    }
    this.selection.append(facts);
    if (part.def.tank || part.def.resize) this.selection.append(el('div', 'builder-hint', 'Drag the square handles to resize it.'));

    if (part.def.engine) {
      const row = el('label', 'builder-slider');
      const value = el('span', 'readout-value', `${Math.round(part.thrustLimit * 100)}%`);
      const slider = el('input');
      slider.type = 'range';
      slider.min = String(Math.max(1, Math.round(state.minThrustLimit * 100)));
      slider.max = '100';
      slider.step = '1';
      slider.value = String(Math.round(part.thrustLimit * 100));
      slider.addEventListener('input', () => {
        value.textContent = `${slider.value}%`;
        this.actions.setThrustLimit(Number(slider.value) / 100, false);
      });
      slider.addEventListener('change', () => this.actions.setThrustLimit(Number(slider.value) / 100, true));
      const head = el('div', 'gauge-head');
      head.append(el('span', 'readout-label', 'Thrust limit'), value);
      row.append(head, slider);
      this.selection.append(row);
    }

    if (part.def.radialDecoupler) {
      const row = el('label', 'builder-check');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = info?.crossfeed ?? false;
      box.addEventListener('change', () => this.actions.setCrossfeed(box.checked));
      row.append(box, el('span', undefined, part.def.radialDecoupler.fixed ? 'Crossfeed: fuel flows through the mount' : 'Crossfeed: the booster feeds the core first'));
      this.selection.append(row);
    }
    if (part.def.engine && info) {
      if (info.drainOrder.length === 0) {
        this.selection.append(el('div', 'builder-hint', 'Cannot fire here: something is attached below it.'));
      } else {
        const list = el('ol', 'builder-feed');
        for (const tier of info.drainOrder) list.append(el('li', undefined, tier.join(', ')));
        this.selection.append(el('div', 'readout-label', 'Draws on, in this order'), list);
      }
    }

    const remove = button('Delete part', this.actions.deleteSelected);
    remove.disabled = !state.canDeleteSelected;
    this.selection.append(remove);
  }
}

/** A remembered yes/no in this browser; false when storage is unavailable. */
function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
}
