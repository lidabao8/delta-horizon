import type { Assembly, StackPart } from './assemble';
import { inflatedBounds, partBounds, type Bounds } from './inflatableRules';

/** Parts may touch; they overlap only by more than this (m), which absorbs rounding. */
const TOLERANCE_M = 1e-6;

const rangesOverlap = (minA: number, maxA: number, minB: number, maxB: number): boolean =>
  minA < maxB - TOLERANCE_M && minB < maxA - TOLERANCE_M;

const boxesOverlap = (a: Bounds, b: Bounds): boolean =>
  rangesOverlap(a.alongMin, a.alongMax, b.alongMin, b.alongMax) &&
  rangesOverlap(a.acrossMin, a.acrossMax, b.acrossMin, b.acrossMax);

const isInflatable = (part: StackPart): boolean => Boolean(part.def.tank?.inflatable);

/**
 * Every pair of parts whose rectangles overlap, in words. Parts that only touch are fine.
 * Inflatable tanks are also checked at their inflated outline so the builder catches
 * collisions that would happen once the sphere inflates.
 */
export function overlapIssues(assembly: Assembly): string[] {
  const issues: string[] = [];
  const parts = assembly.allParts;
  const packed = parts.map((part) => partBounds(part));
  const inflated = parts.map((part) => inflatedBounds(part, assembly));
  for (let i = 0; i < parts.length; i += 1) {
    for (let j = i + 1; j < parts.length; j += 1) {
      if (boxesOverlap(packed[i]!, packed[j]!)) {
        issues.push(`"${parts[i]!.instanceId}" and "${parts[j]!.instanceId}" overlap`);
      } else if ((isInflatable(parts[i]!) || isInflatable(parts[j]!)) && boxesOverlap(inflated[i]!, inflated[j]!)) {
        issues.push(`"${parts[i]!.instanceId}" and "${parts[j]!.instanceId}" overlap when inflated`);
      }
    }
  }
  return issues;
}
