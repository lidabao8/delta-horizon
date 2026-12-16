import type { Assembly } from './assemble';

/**
 * Engines with a part other than a decoupler attached below them. Since 2026-12-16 they fire anyway, and their exhaust heats
 * that part until it burns off. Said in words for the builder's warnings.
 */
export function blockedEngineWarnings(assembly: Assembly): string[] {
  return assembly.allParts
    .filter((engine) => {
      if (!engine.def.engine) return false;
      const below = assembly.allParts.filter((part) => part.column === engine.column && part.parentId === engine.instanceId && part.centreM < engine.centreM);
      return below.some((part) => !part.def.decoupler);
    })
    .map((engine) => `${engine.def.name} (${engine.instanceId}) fires into the part below it: its exhaust will burn that part.`);
}
