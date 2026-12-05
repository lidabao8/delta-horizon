import type { Body } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { powerSummary } from '../power/summary';
import { assemble } from './assemble';
import { staged, vesselStats } from './deltaV';

/**
 * The builder's pre-launch checklist (Milestone UX): things a design can fly with but probably should not. Each is a sentence for
 * the warnings list; launching with any asks "Launch anyway?". Empty for the starter rocket and every sensible design.
 */
export function launchChecklist(design: Blueprint, catalog: Catalog, home: Body, looseSections = 0): string[] {
  const assembly = assemble(design, catalog);
  const parts = assembly.allParts;
  const warnings: string[] = [];
  if (!parts.some((part) => part.def.engine)) warnings.push('No engine: this rocket cannot lift off.');
  const crewed = parts.some((part) => part.def.command && !part.def.command.uncrewed);
  if (crewed && !parts.some((part) => part.def.parachute && !part.def.parachute.drogue)) warnings.push('No parachute: the capsule has no way to land gently on Cradle.');
  const power = powerSummary(assembly);
  if (power.probeOnly && power.solarFixedW === 0 && power.solarArrayW === 0 && power.fuelW === 0 && power.generatorW === 0) {
    warnings.push('No power source: the probe runs on its battery alone and goes dark when it is empty.');
  }
  const first = vesselStats(staged(design, catalog), catalog, { gravityMS2: home.mu / home.radiusM ** 2, seaLevelPressurePa: home.atmosphere?.seaLevelPressurePa ?? 0 }).stages[0];
  if (first && first.seaLevel.thrustN > 0 && first.seaLevel.thrustN < first.startMassKg * (home.mu / home.radiusM ** 2)) {
    warnings.push(`The first stage's thrust is less than the rocket's weight on ${home.name}: it will not lift off.`);
  }
  if (looseSections > 0) {
    warnings.push(
      looseSections === 1
        ? '1 part is not attached to the rocket and will stay behind.'
        : `${looseSections} parts are not attached to the rocket and will stay behind.`,
    );
  }
  return warnings;
}
