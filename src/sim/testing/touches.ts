import { acrossSpanM, alongSpanM, type Assembly } from '../vessel/assemble';

/**
 * Test support: every pair of parts whose rectangles touch along an edge (gap
 * at most 0.02 m, overlap along the edge at least 0.1 m, no interpenetration
 * beyond 0.02 m), the builder's future adjacency rule. `nonTreeTouches` lists
 * the pairs that are not an attachment-tree edge: what the sim never derives.
 */
export function touches(assembly: Assembly): [string, string][] {
  const found: [string, string][] = [];
  const parts = assembly.allParts;
  for (let i = 0; i < parts.length; i += 1) {
    for (let j = i + 1; j < parts.length; j += 1) {
      const a = parts[i]!;
      const b = parts[j]!;
      const aAlong = [a.bottomM, a.bottomM + alongSpanM(a)] as const;
      const bAlong = [b.bottomM, b.bottomM + alongSpanM(b)] as const;
      const aAcross = [a.acrossM - acrossSpanM(a) / 2, a.acrossM + acrossSpanM(a) / 2] as const;
      const bAcross = [b.acrossM - acrossSpanM(b) / 2, b.acrossM + acrossSpanM(b) / 2] as const;
      const overlap = (x: readonly [number, number], y: readonly [number, number]) => Math.min(x[1], y[1]) - Math.max(x[0], y[0]);
      const alongOverlap = overlap(aAlong, bAlong);
      const acrossOverlap = overlap(aAcross, bAcross);
      // Faces meet across the axis (side by side) or along it (stacked).
      const sideBySide = Math.abs(acrossOverlap) <= 0.02 && alongOverlap >= 0.1;
      const stacked = Math.abs(alongOverlap) <= 0.02 && acrossOverlap >= 0.1;
      if (sideBySide || stacked) found.push([a.instanceId, b.instanceId]);
    }
  }
  return found;
}

/** The touching pairs that the attachment tree does not hold together. */
export function nonTreeTouches(assembly: Assembly): [string, string][] {
  return touches(assembly).filter(([a, b]) => {
    const partA = assembly.allParts.find((part) => part.instanceId === a)!;
    const partB = assembly.allParts.find((part) => part.instanceId === b)!;
    return partA.parentId !== b && partB.parentId !== a;
  });
}
