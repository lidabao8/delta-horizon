import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { autoStage, hasManualStaging } from './staging';

/**
 * Moving parts between stages by dragging them in a staging list (2026-12-05), in the builder and in flight. A part moves with
 * its mirror twin. `into` puts it in an existing stage; `insert` makes a new stage numbered `at`, moving every stage numbered `at`
 * or more up one. Stages below `firstOpen` (already fired, in flight) never change: nothing moves into, out of or under them.
 * Afterwards the open stages are numbered again from `firstOpen` with no gaps.
 */
export type StageMove = { readonly kind: 'into'; readonly stage: number } | { readonly kind: 'insert'; readonly at: number };

export function moveToStage(blueprint: Blueprint, id: string, move: StageMove, firstOpen = 0, withTwin = true): Blueprint {
  const part = blueprint.parts.find((candidate) => candidate.id === id);
  if (!part || part.stage === undefined || part.stage < firstOpen) return blueprint;
  const target = move.kind === 'into' ? move.stage : move.at;
  if (target < firstOpen) return blueprint;
  if (move.kind === 'into' && !blueprint.parts.some((candidate) => candidate.stage === move.stage)) return blueprint;
  const twin = withTwin && part.mirror !== undefined ? blueprint.parts.find((candidate) => candidate.id === part.mirror && candidate.stage !== undefined && candidate.stage >= firstOpen) : undefined;
  const ids = new Set([id, ...(twin ? [twin.id] : [])]);
  const parts = blueprint.parts.map((candidate) => {
    if (ids.has(candidate.id)) return { ...candidate, stage: target };
    if (move.kind === 'insert' && candidate.stage !== undefined && candidate.stage >= move.at) return { ...candidate, stage: candidate.stage + 1 };
    return candidate;
  });
  // Close up the open stages from `firstOpen`.
  const open = [...new Set(parts.flatMap((candidate) => (candidate.stage !== undefined && candidate.stage >= firstOpen ? [candidate.stage] : [])))].sort((a, b) => a - b);
  const renumber = new Map(open.map((stage, index) => [stage, firstOpen + index]));
  const next = { ...blueprint, parts: parts.map((candidate) => (candidate.stage !== undefined && candidate.stage >= firstOpen ? { ...candidate, stage: renumber.get(candidate.stage)! } : candidate)) };
  const same = next.parts.every((candidate, index) => candidate.stage === blueprint.parts[index]!.stage);
  return same ? blueprint : next;
}

/** In the builder: the design's own stage numbers (taking the automatic ones first, so the design keeps its staging from then on). */
export function moveDesignPartToStage(blueprint: Blueprint, catalog: Catalog, id: string, move: StageMove): Blueprint {
  const numbered = hasManualStaging(blueprint, catalog) ? blueprint : autoStage(blueprint, catalog);
  const moved = moveToStage(numbered, id, move);
  return moved === numbered ? blueprint : moved;
}
