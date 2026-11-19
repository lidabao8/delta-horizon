import { acrossSpanM, alongSpanM, type Assembly, type StackPart } from './assemble';

/** Parts may touch; they overlap only by more than this (m), which absorbs rounding. */
const TOLERANCE_M = 1e-6;

const rangesOverlap = (minA: number, maxA: number, minB: number, maxB: number): boolean =>
  minA < maxB - TOLERANCE_M && minB < maxA - TOLERANCE_M;

const overlaps = (a: StackPart, b: StackPart): boolean =>
  rangesOverlap(a.bottomM, a.bottomM + alongSpanM(a), b.bottomM, b.bottomM + alongSpanM(b)) &&
  rangesOverlap(a.acrossM - acrossSpanM(a) / 2, a.acrossM + acrossSpanM(a) / 2, b.acrossM - acrossSpanM(b) / 2, b.acrossM + acrossSpanM(b) / 2);

/** Every pair of parts whose rectangles overlap, in words. Parts that only touch are fine. */
export function overlapIssues(assembly: Assembly): string[] {
  const issues: string[] = [];
  const parts = assembly.allParts;
  for (let i = 0; i < parts.length; i += 1) {
    for (let j = i + 1; j < parts.length; j += 1) {
      if (overlaps(parts[i]!, parts[j]!)) issues.push(`"${parts[i]!.instanceId}" and "${parts[j]!.instanceId}" overlap`);
    }
  }
  return issues;
}
