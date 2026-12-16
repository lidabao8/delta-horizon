import type { TablePart } from './builderRegroup';

/** How close (m) two places must be to count as each other's mirror image. */
const SAME_M = 1e-3;

/**
 * A part's mirror twin on the table (2026-12-16, the user: "still duplicates forming when mirror mode building"): the linked
 * twin if it has one, else an unlinked part of the same kind and size lying exactly at its mirror image across the axis
 * (x = 0), the same way up. A pair can lose its link (a twin that could not go down, "Remove symmetry", an older design);
 * without this, picking one up in mirror mode made a new twin while the old one stayed, and the two piled up.
 */
export function twinOnTable(parts: readonly TablePart[], part: TablePart): TablePart | undefined {
  if (part.mirror !== undefined) {
    const linked = parts.find((candidate) => candidate.id === part.mirror);
    if (linked) return linked;
  }
  if (Math.abs(part.place.x) < SAME_M) return undefined;
  const sameParams = (a: TablePart, b: TablePart): boolean => JSON.stringify(a.params ?? {}) === JSON.stringify(b.params ?? {});
  return parts.find(
    (candidate) =>
      candidate.id !== part.id &&
      candidate.mirror === undefined &&
      candidate.partId === part.partId &&
      Math.abs(candidate.place.x + part.place.x) < SAME_M &&
      Math.abs(candidate.place.y - part.place.y) < SAME_M &&
      sameParams(candidate, part),
  );
}
