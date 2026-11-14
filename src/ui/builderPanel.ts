import type { PartDef } from '../sim/data/partSchema';
import type { StackPart } from '../sim/vessel/assemble';
import type { VesselStats } from '../sim/vessel/deltaV';
import { el } from './dom';
import { EngineerPanel } from './engineerPanel';
import { guideTarget } from './guide';
import { formatMass } from './format';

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
  launch(): void;
  /** Back to the space centre. */
  back(): void;
}

export interface BuilderPanelState {
  readonly name: string;
  readonly selected: StackPart | null;
  readonly canDeleteSelected: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Reasons the design cannot be launched; empty when it can. */
  readonly issues: readonly string[];
  readonly stats: VesselStats;
  readonly engineerPanelOpen: boolean;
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
  private readonly name = el('input', 'builder-name');
  private readonly selection = el('div', 'builder-selection');
  private readonly issues = el('ul', 'builder-issues');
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
    this.name.type = 'text';
    this.name.maxLength = 40;
    this.name.setAttribute('aria-label', 'Design name');
    this.name.addEventListener('change', () => actions.rename(this.name.value));
    this.name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.name.blur();
    });

    const palette = el('div', 'builder-palette');
    for (const part of parts) {
      const item = el('button', 'button palette-part', part.name);
      item.type = 'button';
      item.title = 'Drag onto the rocket, or click to add at the bottom';
      item.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (item.classList.contains('palette-locked')) return;
        actions.beginPaletteDrag(part.id, event);
      });
      this.paletteItems.set(part.id, item);
      palette.append(item);
    }

    this.undo = button('Undo', actions.undo);
    this.redo = button('Redo', actions.redo);
    const edit = el('div', 'builder-row');
    edit.append(this.undo, this.redo, button('New', actions.newDesign), button('Save', actions.saveDesign), button('Designs', actions.openLibrary));

    this.launch = guideTarget(button('Launch', actions.launch, 'button button-primary builder-launch'), 'launch');

    this.element.append(
      el('div', 'panel-title', 'Design'),
      this.name,
      edit,
      el('div', 'panel-title', 'Parts'),
      palette,
      el('div', 'panel-title', 'Selected part'),
      this.selection,
      this.issues,
      this.careerLine,
      this.launch,
      button('Back to space centre', actions.back, 'button builder-back'),
      el('div', 'builder-hint', 'Tab shows the engineer’s panel. Drag parts to reorder; Delete removes the selected part.'),
    );
  }

  update(state: BuilderPanelState): void {
    if (document.activeElement !== this.name && this.name.value !== state.name) this.name.value = state.name;
    this.undo.disabled = !state.canUndo;
    this.redo.disabled = !state.canRedo;
    this.launch.disabled = state.issues.length > 0;
    this.engineer.element.hidden = !state.engineerPanelOpen;
    if (state.engineerPanelOpen) this.engineer.update(state.stats);

    const lockedKey = state.lockedParts.join(',');
    if (lockedKey !== this.lockedKey) {
      this.lockedKey = lockedKey;
      for (const [id, item] of this.paletteItems) {
        const locked = state.lockedParts.includes(id);
        item.classList.toggle('palette-locked', locked);
        item.title = locked ? 'Not researched yet: see Research at the space centre' : 'Drag onto the rocket, or click to add at the bottom';
      }
    }

    const issuesKey = state.issues.join('\n');
    if (issuesKey !== this.issuesKey) {
      this.issuesKey = issuesKey;
      this.issues.replaceChildren(...state.issues.map((issue) => el('li', undefined, issue)));
    }
    this.updateSelection(state);
  }

  private updateSelection(state: BuilderPanelState): void {
    const part = state.selected;
    // Rebuild only when the selection or its size changes, so the slider keeps the pointer while dragging.
    const key = part
      ? `${part.instanceId}/${part.diameterM}/${part.heightM}/${state.canDeleteSelected}/${part.def.engine ? 'engine' : ''}/${state.minThrustLimit}`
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
    if (part.def.tank) {
      fact('Propellant', formatMass(part.propellantCapacityKg));
      fact('Diameter', `${part.diameterM.toFixed(2)} m`);
      fact('Length', `${part.heightM.toFixed(1)} m`);
    }
    this.selection.append(facts);
    if (part.def.tank) this.selection.append(el('div', 'builder-hint', 'Drag the square handles on the tank to resize it.'));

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

    const remove = button('Delete part', this.actions.deleteSelected);
    remove.disabled = !state.canDeleteSelected;
    this.selection.append(remove);
  }
}
