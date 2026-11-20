import type { PartDef } from '../sim/data/partSchema';

/** The groups the builder's parts grid is sorted into, in the order shown. */
export const PALETTE_GROUPS = ['Command', 'Propellant', 'Engines', 'Coupling', 'Utility', 'Science'] as const;
export type PaletteGroup = (typeof PALETTE_GROUPS)[number];

/** Which group a part belongs to. */
export function groupOf(part: PartDef): PaletteGroup {
  if (part.fairing) return 'Utility';
  if (part.overlay) return 'Science';
  if (part.command) return 'Command';
  if (part.tank) return 'Propellant';
  if (part.engine) return 'Engines';
  if (part.decoupler || part.radialDecoupler || part.dockingPort) return 'Coupling';
  return 'Utility';
}

export interface PaletteEntry {
  readonly id: string;
  readonly name: string;
  readonly group: PaletteGroup;
  readonly locked: boolean;
  /** Hover text: what the part is, its key figures, and what unlocks it when locked. */
  readonly details: string;
}

const figures = (part: PartDef): string => {
  const facts = [`${part.dryMassKg} kg`, `₣${part.costFunds.toLocaleString('en-US')}`];
  if (part.engine) facts.unshift(`${(part.engine.thrustVacN / 1000).toFixed(0)} kN, Isp ${part.engine.ispVacS} s (vacuum)`);
  if (part.tank) facts.unshift(`${part.tank.minDiameterM}–${part.tank.maxDiameterM} m wide, resizable`);
  if (part.fairing) facts.unshift('a shell around the parts it covers: drop it on a part and resize it; it takes their drag and heat and is jettisoned by staging');
  else if (part.overlay) facts.unshift('sits inside a part: drop it on a tank or the capsule');
  if (part.sideMount) facts.unshift('goes on the side of a tank or capsule');
  return facts.join(' · ');
};

/** The grid's model: every part, in groups (in the catalog's order within a group), with locked state and hover details. */
export function paletteModel(parts: readonly PartDef[], lockedIds: ReadonlySet<string>): { group: PaletteGroup; entries: PaletteEntry[] }[] {
  return PALETTE_GROUPS.map((group) => ({
    group,
    entries: parts
      .filter((part) => groupOf(part) === group)
      .map((part) => ({
        id: part.id,
        name: part.name,
        group,
        locked: lockedIds.has(part.id),
        details: lockedIds.has(part.id) ? `${part.name}: not researched yet (see Research at the space center)` : `${part.name}: ${figures(part)}`,
      })),
  })).filter((entry) => entry.entries.length > 0);
}
