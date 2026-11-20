import type { PartDef } from '../sim/data/partSchema';

/** The groups the builder's parts grid is sorted into, in the order shown. */
export const PALETTE_GROUPS = ['Command', 'Propellant', 'Engines', 'Coupling', 'Utility', 'Power and radio', 'Science'] as const;
export type PaletteGroup = (typeof PALETTE_GROUPS)[number];

/** Which group a part belongs to. */
export function groupOf(part: PartDef): PaletteGroup {
  if (part.fairing) return 'Utility';
  if (!part.command && (part.battery || part.solar || part.fuelCell || part.antenna)) return 'Power and radio';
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
  if (part.command?.uncrewed) facts.unshift(`no crew: it needs charge to steer and run SAS (${part.command.drawW ?? 0} W, ${part.command.sasDrawW ?? 0} W more with SAS)`);
  if (part.battery) facts.unshift(`stores ${part.battery.capacityJ >= 1e6 ? `${part.battery.capacityJ / 1e6} MJ` : `${part.battery.capacityJ / 1e3} kJ`}`);
  if (part.solar) facts.unshift(`${part.solar.wattsAtHome} W in full sunlight at Cradle${part.solar.deploys ? '; opens by itself in space' : ''}; less farther out, none in shadow`);
  if (part.fuelCell) facts.unshift(`${part.fuelCell.watts} W from propellant when the sun and batteries fall short`);
  if (part.antenna && !part.command) facts.unshift(`radio, reaches ${(part.antenna.rangeM / 1e9).toFixed(part.antenna.rangeM >= 1e9 ? 0 : 2)} million km${part.antenna.relay ? '; relays other radios' : ''}`);
  if (part.fairing) facts.unshift('a shell around the parts it covers: drop it on a part and resize it; it takes their drag and heat and is jettisoned by staging');
  else if (part.overlay) facts.unshift('sits inside a part: drop it on a tank, the capsule or the probe core');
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
