import type { Assembly } from './assemble';

/**
 * Engines that can never fire where they are: a part other than a decoupler
 * is attached below them (an engine fires when it is the last part of its
 * column, or the one above a decoupler that is dropped). Said in words for
 * the builder's warnings.
 */
export function blockedEngineWarnings(assembly: Assembly): string[] {
  return assembly.allParts
    .filter((engine) => {
      if (!engine.def.engine) return false;
      const below = assembly.allParts.filter((part) => part.column === engine.column && part.parentId === engine.instanceId && part.centreM < engine.centreM);
      return below.some((part) => !part.def.decoupler);
    })
    .map((engine) => `${engine.def.name} (${engine.instanceId}) cannot fire here: something is attached below it.`);
}
