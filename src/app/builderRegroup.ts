import type { Blueprint, PartInstance } from '../sim/data/blueprintSchema';
import type { Catalog } from '../sim/data/catalog';
import type { LoosePiece } from '../sim/save/workbench';
import { pairedOnly, placedParts, renamed, retree, type Placed } from '../sim/vessel/freeBuilder';
import { isSurfaceMounted } from '../sim/vessel/surfaceMount';
import type { Vec2 } from '../sim/math/vec2';

/**
 * No root in the builder (2026-12-11, the user: "no root system for parts"). Every part lies on the table where it was put; after
 * each change the builder works out from geometry alone which parts touch, and the group they make is the rocket. Parts that touch
 * nothing of it lie loose, each on its own. The attachment tree the flight code needs is derived here, from the places, every time.
 *
 * The group that is the rocket: the one holding the part the rocket was based on before, while that part is still on the table (so
 * the rocket does not jump to another group mid-build); otherwise the biggest group (one with a command part wins a tie), based on
 * its command part if it has one.
 */

/** A part with its place in table metres (the mirror axis at x = 0). */
export type TablePart = Placed;

export interface Regrouped {
  /** The rocket, its base part's place at 0, 0; null when nothing with a body is on the table. */
  readonly rocket: Blueprint | null;
  /** Where the rocket's base part's centre is on the table. */
  readonly rootAt: Vec2;
  /** Every part not in the rocket, one loose piece each (an instrument stays inside a loose part it sits in only while joined). */
  readonly loose: readonly LoosePiece[];
}

const isOverlay = (catalog: Catalog, part: PartInstance): boolean => isSurfaceMounted(catalog.parts[part.partId], part);

/**
 * Every part of a set of blueprints, each placed on the table at `at` (where its base part's centre is), with ids made unique
 * (earlier blueprints keep theirs).
 */
export function tablePartsOf(pieces: readonly { readonly blueprint: Blueprint; readonly at: Vec2 }[]): TablePart[] {
  const taken = new Set<string>();
  const out: TablePart[] = [];
  for (const { blueprint, at } of pieces) {
    const unique = blueprint.parts.some((part) => taken.has(part.id)) ? renamed(blueprint, taken) : blueprint;
    for (const part of placedParts(unique)) {
      taken.add(part.id);
      out.push({ ...part, place: { ...part.place, x: part.place.x + at.x, y: part.place.y + at.y } });
    }
  }
  return out;
}

/** A loose piece as one loose piece for each of its parts, each where it lay (a part keeps its turn and flip, loses its links). */
export function explodeLoose(piece: LoosePiece): LoosePiece[] {
  if (piece.blueprint.parts.length <= 1) return [piece];
  return piece.blueprint.parts.map((part) => {
    const { mirror: _mirror, stage: _stage, attachedTo: _attached, place, ...rest } = part;
    const at = place ?? { x: 0, y: 0, rot: 0, flip: false };
    return {
      blueprint: { ...piece.blueprint, name: 'Piece', parts: [{ ...rest, attachedTo: null, place: { x: 0, y: 0, rot: at.rot, flip: at.flip } }] },
      xM: piece.xM + at.x,
      yM: piece.yM + at.y,
    };
  });
}

/** A single part lying alone on the table, as a loose piece. */
const alone = (part: TablePart, name: string): LoosePiece => ({
  blueprint: { formatVersion: 5, name, parts: [{ ...part, attachedTo: null, place: { ...part.place, x: 0, y: 0 } }] },
  xM: part.place.x,
  yM: part.place.y,
});

/**
 * Works out the rocket and the loose parts from parts lying on the table. `name` is the design's name; `oldRootId` the part the rocket
 * was based on; `order`, when given, is the order parts should keep in the rocket (fuel feed and staging read it), new ones last.
 */
export function regroup(parts: readonly TablePart[], catalog: Catalog, name: string, oldRootId: string | null, order: readonly string[] = []): Regrouped {
  const rank = new Map(order.map((id, index) => [id, index]));
  const ordered = order.length === 0 ? [...parts] : [...parts].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
  const solid = ordered.filter((part) => !isOverlay(catalog, part));
  if (solid.length === 0) return { rocket: null, rootAt: { x: 0, y: 0 }, loose: ordered.map((part) => alone(part, 'Piece')) };
  const all: Blueprint = pairedOnly({ formatVersion: 5, name, parts: ordered });

  let rootId: string;
  if (oldRootId !== null && solid.some((part) => part.id === oldRootId)) rootId = oldRootId;
  else {
    const command = (part: PartInstance): boolean => catalog.parts[part.partId]?.command !== undefined;
    const candidates = [...solid.filter(command), ...solid.filter((part) => !command(part))];
    const covered = new Set<string>();
    let best: { id: string; size: number; command: boolean } | null = null;
    for (const candidate of candidates) {
      if (covered.has(candidate.id)) continue;
      const group = retree(all, catalog, candidate.id).rocket.parts.filter((part) => !isOverlay(catalog, part));
      for (const part of group) covered.add(part.id);
      const entry = { id: candidate.id, size: group.length, command: group.some(command) };
      if (!best || entry.size > best.size || (entry.size === best.size && entry.command && !best.command)) best = entry;
    }
    rootId = best!.id;
  }

  // Measured from the base part, so the tree and the loose pieces come out in the rocket's own frame.
  const base = ordered.find((part) => part.id === rootId)!.place;
  const rootAt = { x: base.x, y: base.y };
  const local: Blueprint = { ...all, parts: placedParts(all).map((part) => ({ ...part, place: { ...part.place, x: part.place.x - rootAt.x, y: part.place.y - rootAt.y } })) };
  const result = retree(local, catalog, rootId);
  const loose = result.loose.flatMap((entry) => explodeLoose({ blueprint: entry.blueprint, xM: rootAt.x + entry.at.x, yM: rootAt.y + entry.at.y }));
  return { rocket: result.rocket, rootAt, loose };
}
