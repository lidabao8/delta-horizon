import { acrossSpanM, alongSpanM, type Assembly, type StackPart } from './assemble';

/**
 * Fairings (Milestone 10): a shell drawn around parts of the vessel, an overlay part with a size of its own. The parts
 * wholly inside it are hidden from the air: they add no drag and take no heat, the fairing does both in their place.
 * They keep their mass and their joint loads. A part counts as inside when its rectangle lies inside the fairing's.
 */

const TOLERANCE_M = 1e-6;

/** The fairings of an assembly (overlay parts with the fairing flag), or none. */
export const fairingsOf = (assembly: Assembly): readonly StackPart[] => (assembly.overlays ? assembly.overlays.filter((part) => part.def.fairing === true) : []);

const inside = (part: StackPart, fairing: StackPart): boolean =>
  part.bottomM >= fairing.bottomM - TOLERANCE_M &&
  part.bottomM + alongSpanM(part) <= fairing.bottomM + alongSpanM(fairing) + TOLERANCE_M &&
  part.acrossM - acrossSpanM(part) / 2 >= fairing.acrossM - acrossSpanM(fairing) / 2 - TOLERANCE_M &&
  part.acrossM + acrossSpanM(part) / 2 <= fairing.acrossM + acrossSpanM(fairing) / 2 + TOLERANCE_M;

const cache = new WeakMap<Assembly, ReadonlyMap<string, StackPart>>();

/** The parts hidden by a fairing, by instance id, each with the fairing that covers it. Empty (and cheap) without fairings. */
export function enclosedParts(assembly: Assembly): ReadonlyMap<string, StackPart> {
  let found = cache.get(assembly);
  if (!found) {
    const map = new Map<string, StackPart>();
    for (const fairing of fairingsOf(assembly)) {
      for (const part of assembly.allParts) if (!map.has(part.instanceId) && part !== fairing && inside(part, fairing)) map.set(part.instanceId, fairing);
    }
    found = map;
    cache.set(assembly, found);
  }
  return found;
}
