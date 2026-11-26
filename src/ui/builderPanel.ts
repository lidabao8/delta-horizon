import type { PartDef } from '../sim/data/partSchema';
import type { StackPart } from '../sim/vessel/assemble';
import type { VesselStats } from '../sim/vessel/deltaV';
import { el } from './dom';
import { EngineerPanel } from './engineerPanel';
import { guideTarget } from './guide';
import { formatMass } from './format';
import { PLANET_IDS, type BudgetLeg } from '../sim/vessel/budget';
import { paletteModel } from './paletteGroups';
import { BuilderMenu, type BuilderMenuAction, type BuilderMenuModel } from './builderMenu';

export interface BuilderPanelActions {
  /** A palette part was pressed; the scene decides whether it becomes a drag or a click. */
  beginPaletteDrag(partId: string, event: PointerEvent): void;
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
}

/** One stage in the staging list, and the parts it fires (a twin pair once). */
export interface StagingRow {
  readonly stage: number;
  readonly parts: readonly { readonly id: string; readonly label: string }[];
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

/** The builder's side panel: design name, part palette, the selected part, and the launch button. */
export class BuilderPanel {
  readonly element = el('div', 'builder-panel');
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
  private readonly staging = el('div', 'builder-staging');
  private readonly resetStaging: HTMLButtonElement;
  private stagingKey = '';
  private warningsKey = '';
  private readonly paletteItems = new Map<string, HTMLButtonElement>();
  private lockedKey = '';
  /** Career only: the design's cost and mass against the funds and the launchpad. */
  readonly careerLine = el('div', 'builder-career');
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;
  private readonly launch: HTMLButtonElement;
  private selectionKey: string | null = null;
  private issuesKey = '';

  constructor(parts: readonly PartDef[], private readonly actions: BuilderPanelActions) {
    this.menu = new BuilderMenu((action) => actions.menuAction(action));
    this.name.type = 'text';
    this.name.maxLength = 40;
    this.name.setAttribute('aria-label', 'Design name');
    this.name.addEventListener('change', () => actions.rename(this.name.value));
    this.name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.name.blur();
    });

    this.budgetSelect.addEventListener('change', () => this.budgetKey = '');
    this.symmetry = button('Mirror: on (R)', actions.toggleSymmetry);
    this.symmetry.title = 'Side parts and booster parts go on in mirrored pairs';
    this.resetStaging = button('Automatic', actions.resetStaging);
    this.resetStaging.title = 'Put the staging back to the automatic sequence';
    const palette = el('div', 'builder-palette');
    const groups: { title: HTMLElement; grid: HTMLElement; items: { name: string; item: HTMLButtonElement }[] }[] = [];
    for (const { group, entries } of paletteModel(parts, new Set())) {
      const title = el('div', 'palette-group', group);
      palette.append(title);
      const grid = el('div', 'palette-grid');
      const items: { name: string; item: HTMLButtonElement }[] = [];
      groups.push({ title, grid, items });
      for (const entry of entries) {
        const item = el('button', 'button palette-part');
        item.type = 'button';
        item.title = entry.details;
        item.dataset['details'] = entry.details;
        const picture = el('img', 'palette-thumb');
        picture.alt = '';
        picture.draggable = false;
        picture.hidden = true;
        item.append(picture, el('span', 'palette-name', entry.name));
        item.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          if (item.classList.contains('palette-locked')) return;
          actions.beginPaletteDrag(entry.id, event);
        });
        this.paletteItems.set(entry.id, item);
        items.push({ name: `${entry.name} ${group}`.toLowerCase(), item });
        grid.append(item);
      }
      palette.append(grid);
    }

    // Part search (Milestone UX): filters the grid by name (or group) as you type; a group with no match hides.
    this.search.type = 'search';
    this.search.placeholder = 'Search parts';
    this.search.setAttribute('aria-label', 'Search parts');
    this.search.addEventListener('input', () => {
      const words = this.search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      for (const { title, grid, items } of groups) {
        let shown = 0;
        for (const { name, item } of items) {
          const match = words.every((word) => name.includes(word));
          item.hidden = !match;
          if (match) shown += 1;
        }
        title.hidden = shown === 0;
        grid.hidden = shown === 0;
      }
    });
    this.search.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.search.value = '';
        this.search.dispatchEvent(new Event('input'));
        this.search.blur();
      }
    });

    this.undo = button('Undo', actions.undo);
    this.redo = button('Redo', actions.redo);
    const edit = el('div', 'builder-row');
    edit.append(this.undo, this.redo, button('New', actions.newDesign), button('Save', actions.saveDesign), button('Designs', actions.openLibrary));

    this.launch = guideTarget(button('Launch', actions.launch, 'button button-primary builder-launch'), 'launch');

    this.element.append(
      this.menu.element,
      el('div', 'panel-title', 'Design'),
      this.name,
      edit,
      el('div', 'panel-title', 'Parts'),
      this.symmetry,
      this.search,
      palette,
      this.notice,
      el('div', 'panel-title', 'Selected part'),
      this.selection,
      el('div', 'panel-title', 'Δv budget'),
      this.budgetSelect,
      this.budgetText,
      button('Δv map', actions.deltaVMap, 'button button-small'),
      el('div', 'panel-title', 'Staging'),
      this.staging,
      this.resetStaging,
      this.issues,
      this.warnings,
      this.careerLine,
      this.launch,
      button('Back to space center', actions.back, 'button builder-back'),
      el('div', 'builder-hint', 'Tab shows the engineer’s panel. Drag parts to move them, or off the rocket to leave them loose; drop one on the part list to delete it. Delete removes the selected part.'),
    );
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
      }
    }
  }

  update(state: BuilderPanelState): void {
    if (document.activeElement !== this.name && this.name.value !== state.name) this.name.value = state.name;
    this.undo.disabled = !state.canUndo;
    this.redo.disabled = !state.canRedo;
    this.launch.disabled = state.issues.length > 0;
    this.engineer.element.hidden = !state.engineerPanelOpen;
    if (state.engineerPanelOpen) this.engineer.update(state.stats, state.engineerBodies, state.engineerBodyId, this.actions.setEngineerBody, state.structureNote ?? '');
    const mirrorText = `Mirror: ${state.symmetric ? 'on' : 'off'} (R)`;
    if (this.symmetry.textContent !== mirrorText) this.symmetry.textContent = mirrorText;
    this.symmetry.classList.toggle('button-active', state.symmetric);
    this.notice.hidden = state.notice === null;
    if (state.notice !== null && this.notice.textContent !== state.notice) this.notice.textContent = state.notice;
    this.resetStaging.hidden = !state.manualStaging;
    this.updateStaging(state.staging, state.selectedStage);
    this.updateBudget(state.budget);
    const warningsKey = state.warnings.join('\n');
    if (warningsKey !== this.warningsKey) {
      this.warningsKey = warningsKey;
      this.warnings.replaceChildren(...state.warnings.map((warning) => el('li', undefined, warning)));
    }

    const lockedKey = state.lockedParts.join(',');
    if (lockedKey !== this.lockedKey) {
      this.lockedKey = lockedKey;
      for (const [id, item] of this.paletteItems) {
        const locked = state.lockedParts.includes(id);
        item.classList.toggle('palette-locked', locked);
        item.title = locked ? 'Not researched yet: see Research at the space center' : (item.dataset['details'] ?? '');
      }
    }

    const issuesKey = state.issues.join('\n');
    if (issuesKey !== this.issuesKey) {
      this.issuesKey = issuesKey;
      this.issues.replaceChildren(...state.issues.map((issue) => el('li', undefined, issue)));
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
    // The legs of this mission: the Cradle orbit and the destination's own legs (a planet's, or the Lumen ones), up to the one chosen.
    const planet = PLANET_IDS.find((id) => leg.id.startsWith(id));
    const mission = budget.legs.filter((candidate) => (planet ? candidate.id === 'cradleOrbit' || candidate.id.startsWith(planet) : candidate.id !== 'return' && !PLANET_IDS.some((id) => candidate.id.startsWith(id))));
    const rows = mission.filter((candidate) => mission.indexOf(candidate) <= mission.indexOf(leg)).map((candidate) => `${candidate.name} ${Math.round(candidate.legMS).toLocaleString('en-US')}`);
    this.budgetText.replaceChildren(
      el('div', margin >= 0 ? 'budget-ok' : 'budget-short', `Needs ${Math.round(leg.cumulativeMS).toLocaleString('en-US')} m/s · you have ${Math.round(budget.haveMS).toLocaleString('en-US')} m/s · margin ${margin >= 0 ? '+' : '−'}${Math.abs(Math.round(margin)).toLocaleString('en-US')} m/s`),
      ...(leg.id === 'return' ? [] : [el('div', 'builder-hint', `${rows.join(' + ')} (m/s)`)]),
      el('div', 'builder-hint', `Assumes ${leg.assumes}. Ascent uses vacuum Δv; allow extra for steering.`),
    );
  }

  /** The staging list: one row per stage; drag a part onto another row (or onto "New stage") to move it there. */
  private updateStaging(rows: readonly StagingRow[], selectedStage: number | null): void {
    const key = JSON.stringify([rows, selectedStage]);
    if (key === this.stagingKey) return;
    this.stagingKey = key;
    this.staging.replaceChildren();
    const dropZone = (row: HTMLElement, stage: number) => {
      row.addEventListener('dragover', (event) => {
        event.preventDefault();
        row.classList.add('staging-over');
      });
      row.addEventListener('dragleave', () => row.classList.remove('staging-over'));
      row.addEventListener('drop', (event) => {
        event.preventDefault();
        row.classList.remove('staging-over');
        const id = event.dataTransfer?.getData('text/plain');
        if (id) this.actions.setStage(id, stage);
      });
    };
    rows.forEach((row, index) => {
      const line = el('div', row.stage === selectedStage ? 'staging-row staging-selected' : 'staging-row');
      line.title = 'Click to mark this stage’s center of thrust on the rocket';
      line.addEventListener('click', () => this.actions.selectStage(row.stage));
      line.append(el('span', 'staging-number', String(index + 1)));
      for (const part of row.parts) {
        const chip = el('span', 'staging-chip', part.label);
        chip.draggable = true;
        chip.title = 'Drag to another stage';
        chip.addEventListener('dragstart', (event) => event.dataTransfer?.setData('text/plain', part.id));
        line.append(chip);
      }
      dropZone(line, row.stage);
      this.staging.append(line);
    });
    if (rows.length === 0) {
      this.staging.append(el('div', 'builder-empty', 'Nothing to stage yet.'));
      return;
    }
    const fresh = el('div', 'staging-row staging-new', 'New stage');
    dropZone(fresh, rows.at(-1)!.stage + 1);
    this.staging.append(fresh);
  }

  private updateSelection(state: BuilderPanelState): void {
    const part = state.selected;
    const info = state.selectedInfo;
    // Rebuild only when the selection or its size changes, so the slider keeps the pointer while dragging.
    const key = part
      ? `${part.instanceId}/${part.diameterM}/${part.heightM}/${state.canDeleteSelected}/${part.def.engine ? 'engine' : ''}/${state.minThrustLimit}/${JSON.stringify(info)}`
      : '';
    if (key === this.selectionKey) return;
    this.selectionKey = key;
    this.selection.replaceChildren();
    if (!part) {
      this.selection.append(el('div', 'builder-empty', 'Click a part to select it.'));
      return;
    }

    this.selection.append(el('div', 'builder-part-name', part.def.name));
    const facts = el('div', 'builder-facts');
    const fact = (label: string, value: string): void => {
      const row = el('div', 'readout');
      row.append(el('span', 'readout-label', label), el('span', 'readout-value', value));
      facts.append(row);
    };
    fact('Dry mass', formatMass(part.dryMassKg));
    if (info?.stage !== null && info?.stage !== undefined) fact('Stage', String(state.staging.findIndex((row) => row.stage === info.stage) + 1));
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
      row.append(box, el('span', undefined, 'Crossfeed: the booster feeds the core first'));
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
