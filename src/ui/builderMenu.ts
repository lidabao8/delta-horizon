import { el } from './dom';

/**
 * The builder's part menu (Milestone 5 step A5): a right click on a placed
 * part lists what can be changed about it. The model is pure; the scene says
 * what each item does.
 */

export interface BuilderMenuFacts {
  readonly name: string;
  readonly isEngine: boolean;
  readonly thrustLimit: number;
  readonly isRadialDecoupler: boolean;
  readonly crossfeed: boolean;
  readonly isTank: boolean;
  /** A real tank (not a nose cone): its colour scheme's name, and the next one's (Milestone LF). */
  readonly skin?: { readonly name: string; readonly nextName: string; readonly next: string | null; readonly swatches?: readonly { readonly id: string | null; readonly name: string; readonly color: number; readonly band: number }[]; readonly current?: string | null };
  /** A stack decoupler's taper: its top width as a percent of its bottom one, and what a click sets next (as a fraction). */
  /** A landing leg's launch state: whether it is deployed at launch (click toggles). */
  readonly legAtLaunch?: { readonly deployed: boolean };
  /** A beam or panel (2026-12-20): whether it draws in front of the other parts (click toggles). */
  readonly layer?: { readonly front: boolean };
  readonly taper?: { readonly percent: number; readonly nextPercent: number; readonly next: number };
  /** The part's place in the staging list (1 is the first press), or null when the stage key does not fire it. */
  readonly stageNumber: number | null;
  readonly stageCount: number;
  readonly canDelete: boolean;
  /** Whether the part can be turned and flipped (legs, clamps and side ports stay upright). */
  readonly canTurn?: boolean;
  /** A beam or panel (2026-12-19): it turns by this many degrees, not a quarter. */
  readonly turnStepDeg?: number;
  readonly mirrored: boolean;
  /** The lowest thrust limit research allows (0 in Sandbox). */
  readonly minThrustLimit: number;
  /** An Inflatable Sphere's inflated size (Milestone F): now, and the range it may be set within (m). */
  readonly inflatedSize?: { readonly diameterM: number; readonly minM: number; readonly maxM: number };
  /** The part's action group (Milestone UX), 1 to 9, or null; undefined where groups do not apply. */
  readonly group?: number | null;
}

export type BuilderMenuAction =
  | { readonly kind: 'thrust'; readonly fraction: number }
  | { readonly kind: 'crossfeed'; readonly on: boolean }
  | { readonly kind: 'resize'; readonly lengthDeltaM?: number; readonly diameterDeltaM?: number }
  | { readonly kind: 'stage'; readonly stage: number }
  | { readonly kind: 'turn' }
  | { readonly kind: 'turnBack' }
  | { readonly kind: 'flip' }
  | { readonly kind: 'delete' }
  | { readonly kind: 'unmirror' }
  | { readonly kind: 'skin'; readonly skin: string | null }
  | { readonly kind: 'taper'; readonly topFraction: number }
  | { readonly kind: 'legLaunch'; readonly deployed: boolean }
  /** A beam or panel: draw it in front of the other parts or behind them (2026-12-20). */
  | { readonly kind: 'layer'; readonly front: boolean }
  /** An Inflatable Sphere's inflated diameter (Milestone F). */
  | { readonly kind: 'inflatedSize'; readonly diameterM: number }
  /** Save the part and everything hanging from it to the library as a subassembly (Milestone UX). */
  | { readonly kind: 'subassembly' }
  /** Put the part in an action group, 1 to 9, or none (Milestone UX). */
  | { readonly kind: 'group'; readonly group: number | null };

export interface BuilderMenuItem {
  /** A row of colour swatches (a tank's schemes) shown in place of a button; each applies its own action. */
  readonly swatches?: readonly { readonly name: string; readonly color: number; readonly band: number; readonly selected: boolean; readonly action: BuilderMenuAction }[];
  readonly label: string;
  readonly action: BuilderMenuAction;
  readonly active?: boolean;
  readonly disabled?: boolean;
}

export interface BuilderMenuModel {
  readonly title: string;
  readonly items: readonly BuilderMenuItem[];
}

/** What the menu offers for a part. */
export function builderMenuModel(facts: BuilderMenuFacts): BuilderMenuModel {
  const items: BuilderMenuItem[] = [];
  if (facts.isEngine) {
    for (const fraction of [1, 0.75, 0.5, 0.25]) {
      items.push({
        label: `Thrust limit ${Math.round(fraction * 100)}%`,
        action: { kind: 'thrust', fraction },
        active: Math.abs(facts.thrustLimit - fraction) < 0.005,
        disabled: fraction < facts.minThrustLimit,
      });
    }
  }
  if (facts.isRadialDecoupler) {
    items.push({ label: facts.crossfeed ? 'Crossfeed: on (turn off)' : 'Crossfeed: off (turn on)', action: { kind: 'crossfeed', on: !facts.crossfeed } });
  }
  if (facts.inflatedSize) {
    const { diameterM, minM, maxM } = facts.inflatedSize;
    items.push(
      { label: `Inflated size ${diameterM} m: larger (+1 m)`, action: { kind: 'inflatedSize', diameterM: diameterM + 1 }, disabled: diameterM >= maxM },
      { label: `Inflated size ${diameterM} m: smaller (−1 m)`, action: { kind: 'inflatedSize', diameterM: diameterM - 1 }, disabled: diameterM <= minM },
    );
  } else if (facts.isTank) {
    items.push(
      { label: 'Longer (+0.5 m)', action: { kind: 'resize', lengthDeltaM: 0.5 } },
      { label: 'Shorter (−0.5 m)', action: { kind: 'resize', lengthDeltaM: -0.5 } },
      { label: 'Wider (+0.25 m)', action: { kind: 'resize', diameterDeltaM: 0.25 } },
      { label: 'Narrower (−0.25 m)', action: { kind: 'resize', diameterDeltaM: -0.25 } },
    );
  }
  if (facts.stageNumber !== null) {
    items.push(
      { label: `Fire earlier (now stage ${facts.stageNumber})`, action: { kind: 'stage', stage: facts.stageNumber - 2 }, disabled: facts.stageNumber <= 1 },
      { label: 'Fire later', action: { kind: 'stage', stage: facts.stageNumber }, disabled: false },
    );
  }
  if (facts.canTurn) {
    items.push(
      { label: `Turn left ${facts.turnStepDeg !== undefined ? `${facts.turnStepDeg}°` : 'a quarter'} (E)`, action: { kind: 'turn' } },
      { label: `Turn right ${facts.turnStepDeg !== undefined ? `${facts.turnStepDeg}°` : 'a quarter'} (Q)`, action: { kind: 'turnBack' } },
      { label: 'Flip (F)', action: { kind: 'flip' } },
    );
  }
  if (facts.group !== undefined) {
    // One item that steps through none, 1 to 9: keys 1 to 9 act on a group in flight.
    const next = facts.group === null ? 1 : facts.group === 9 ? null : facts.group + 1;
    items.push({ label: `Action group: ${facts.group ?? 'none'} (click for ${next ?? 'none'})`, action: { kind: 'group', group: next } });
  }
  if (facts.skin?.swatches) {
    items.push({
      label: `Color: ${facts.skin.name}`,
      action: { kind: 'skin', skin: facts.skin.next },
      swatches: facts.skin.swatches.map((swatch) => ({ name: swatch.name, color: swatch.color, band: swatch.band, selected: swatch.id === (facts.skin!.current ?? null), action: { kind: 'skin', skin: swatch.id } })),
    });
  } else if (facts.skin) items.push({ label: `Color: ${facts.skin.name} (click for ${facts.skin.nextName})`, action: { kind: 'skin', skin: facts.skin.next } });
  if (facts.taper) items.push({ label: `Taper: ${facts.taper.percent}% at the top (click for ${facts.taper.nextPercent}%)`, action: { kind: 'taper', topFraction: facts.taper.next } });
  if (facts.legAtLaunch) items.push({ label: `At launch: ${facts.legAtLaunch.deployed ? 'deployed' : 'retracted'} (click for ${facts.legAtLaunch.deployed ? 'retracted' : 'deployed'})`, action: { kind: 'legLaunch', deployed: !facts.legAtLaunch.deployed } });
  if (facts.layer) items.push({ label: `Layer: ${facts.layer.front ? 'in front of' : 'behind'} other parts (click for ${facts.layer.front ? 'behind' : 'in front'})`, action: { kind: 'layer', front: !facts.layer.front } });
  items.push({ label: 'Save as subassembly', action: { kind: 'subassembly' } });
  if (facts.mirrored) items.push({ label: 'Remove symmetry', action: { kind: 'unmirror' } });
  items.push({ label: facts.mirrored ? 'Delete (and its twin)' : 'Delete', action: { kind: 'delete' }, disabled: !facts.canDelete });
  return { title: facts.name, items };
}

/** A small popup at the pointer; one item click runs the action and closes it. */
export class BuilderMenu {
  readonly element = el('div', 'part-menu builder-menu');

  constructor(private readonly onPick: (action: BuilderMenuAction) => void) {
    this.element.hidden = true;
    window.addEventListener('pointerdown', (event) => {
      if (!this.element.hidden && !this.element.contains(event.target as Node)) this.hide();
    });
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  show(model: BuilderMenuModel, x: number, y: number): void {
    this.element.replaceChildren(el('div', 'panel-title', model.title));
    for (const item of model.items) {
      if (item.swatches) {
        // A row of coloured swatches: click one to paint the tank that colour.
        const swatchRow = el('div', 'swatch-row');
        swatchRow.append(el('div', 'swatch-label', item.label));
        const grid = el('div', 'swatch-grid');
        for (const swatch of item.swatches) {
          const button = el('button', swatch.selected ? 'swatch swatch-on' : 'swatch');
          button.type = 'button';
          button.title = swatch.name;
          const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
          button.style.background = `linear-gradient(90deg, ${hex(swatch.color)} 0 70%, ${hex(swatch.band)} 70% 100%)`;
          button.addEventListener('click', () => {
            this.hide();
            this.onPick(swatch.action);
          });
          grid.append(button);
        }
        swatchRow.append(grid);
        this.element.append(swatchRow);
        continue;
      }
      const row = el('button', item.active ? 'button button-small button-active' : 'button button-small', item.label);
      row.type = 'button';
      row.disabled = item.disabled === true;
      row.addEventListener('click', () => {
        this.hide();
        this.onPick(item.action);
      });
      this.element.append(row);
    }
    // Outside the panel, which has its own positioning context.
    if (this.element.parentElement !== document.body) document.body.append(this.element);
    this.element.hidden = false;
    this.element.style.left = `${Math.min(x, window.innerWidth - 200)}px`;
    this.element.style.top = `${Math.min(y, window.innerHeight - 40 * (model.items.length + 1))}px`;
  }

  hide(): void {
    this.element.hidden = true;
  }
}
