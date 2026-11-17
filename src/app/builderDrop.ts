import type { Blueprint } from '../sim/data/blueprintSchema';
import type { Catalog } from '../sim/data/catalog';
import type { Vec2 } from '../sim/math/vec2';
import type { LoosePiece, Workbench } from '../sim/save/workbench';
import { compactStages, hasManualStaging, rechain } from '../sim/vessel/builder';
import { attachSection, sectionBlueprint, type Place, type Section } from '../sim/vessel/sections';
import { coreColumn } from '../sim/vessel/tree';

/**
 * What letting go of a carried section does (Milestone 5 step A2), as a pure
 * decision so every path can be tested: join the rocket at a place, stay
 * loose where it is, be deleted on the parts list, or go back as it was.
 */

export interface DropInput {
  readonly catalog: Catalog;
  readonly workbench: Workbench;
  readonly origin: 'new' | 'placed' | 'loose';
  readonly section: Section;
  /** The rocket without the section (the rocket itself for a new part or a loose piece). */
  readonly rest: Blueprint;
  readonly looseIndex: number | null;
  readonly symmetric: boolean;
  /** Whether the pointer moved at all between pressing and letting go. */
  readonly moved: boolean;
  /** Where it was let go. */
  readonly where: 'rocketArea' | 'palette' | 'elsewhere';
  /** Where the carried root's centre is, in table metres. */
  readonly centre: Vec2;
  /** The place it would join, from the targeting, or null when it is away from the rocket. */
  readonly place: Place | null;
  /** The table x of the rocket's axis (a mirrored twin left loose goes to the other side of it). */
  readonly axisX: number;
  readonly rootName: string;
}

export type DropResult =
  | { readonly kind: 'nothing' }
  /** Said to the player; nothing changes. */
  | { readonly kind: 'note'; readonly text: string }
  | { readonly kind: 'commit'; readonly workbench: Workbench; /** The id to select afterwards, or null. */ readonly select: string | null };

/** The rocket with its core column relinked from the top (the root of every design the builder makes) and its stage gaps closed. */
export function settled(design: Blueprint, catalog: Catalog): Blueprint {
  const relinked = rechain(design, null, coreColumn(design));
  return hasManualStaging(relinked, catalog) ? compactStages(relinked) : relinked;
}

export function decideDrop(input: DropInput): DropResult {
  const { workbench, origin, section } = input;
  if (!input.moved) return origin === 'new' ? { kind: 'note', text: `Drag the ${input.rootName.toLowerCase()} onto the rocket.` } : { kind: 'nothing' };
  const looseWithout = workbench.loose.filter((_, index) => index !== input.looseIndex);
  if (input.where === 'palette') {
    if (origin === 'new') return { kind: 'nothing' };
    if (origin === 'placed') return { kind: 'commit', workbench: { ...workbench, design: settled(input.rest, input.catalog) }, select: null };
    return { kind: 'commit', workbench: { ...workbench, loose: looseWithout }, select: null };
  }
  if (input.where === 'elsewhere') return { kind: 'nothing' };
  if (input.place) {
    const result = attachSection(input.rest, input.catalog, section, input.place, input.symmetric);
    if (!result.ok) return { kind: 'note', text: result.reason };
    return { kind: 'commit', workbench: { ...workbench, design: result.blueprint, loose: looseWithout }, select: result.ids[0] ?? null };
  }
  // Away from the rocket: it stays where it was let go (a twin on the other side of the rocket's axis).
  const pieces: LoosePiece[] = section.roots.map((_root, index) => ({
    blueprint: sectionBlueprint('Loose', section, index),
    xM: index === 0 ? input.centre.x : 2 * input.axisX - input.centre.x,
    yM: input.centre.y,
  }));
  const design = origin === 'placed' ? settled(input.rest, input.catalog) : workbench.design;
  return { kind: 'commit', workbench: { ...workbench, design, loose: [...looseWithout, ...pieces] }, select: null };
}
