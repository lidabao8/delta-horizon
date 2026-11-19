import { withoutPlaces } from './placement';
import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import { BLUEPRINT_FORMAT_VERSION } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { hasSideNodes } from '../data/partSchema';
import { clamp } from '../math/angles';
import { assemble } from './assemble';
import {
  type ColumnKey,
  columnParts,
  compactStages,
  freshId,
  hasManualStaging,
  heldIndexOf,
  rechain,
  restage,
  subtree,
  tidyMirrors,
} from './builder';
import { overlapIssues } from './overlap';
import { columnThrough } from './tree';

/**
 * Milestone 5, step A1: moving a part with everything attached beyond it.
 *
 * A *section* is a part and what hangs beyond it (away from the rocket's
 * root), taken off a rocket. Its parts keep their params, stage numbers and
 * mirror links; the section's root has no attachment. With mirror symmetry a
 * section may hold two roots, a mirrored pair of sections, which go back on
 * a mirrored pair of places together.
 *
 * All operations are pure and return either the result or a reason in words.
 */

export interface Section {
  readonly parts: readonly PartInstance[];
  /** One root, or two (a mirrored pair). Their `attachedTo` is null. */
  readonly roots: readonly string[];
}

export type Detached =
  | { readonly ok: true; readonly rest: Blueprint; readonly section: Section }
  /** The picked part was the rocket's root: the whole rocket moves, there is no rest. */
  | { readonly ok: true; readonly rest: null; readonly section: Section }
  | { readonly ok: false; readonly reason: string };

/** Where a section can be put. */
export type Place =
  /** Into a column at a gap (0 is above its top part). */
  | { readonly kind: 'column'; readonly column: ColumnKey; readonly index: number }
  /** A side part on the side of a tank or capsule, `alongM` below its top. */
  | { readonly kind: 'side'; readonly parentId: string; readonly node: 'left' | 'right'; readonly alongM: number }
  /** A main part off the axis on the bottom or top face of another part, `acrossM` to the vessel's left (negative: right) of its axis. */
  | { readonly kind: 'node'; readonly parentId: string; readonly node: 'top' | 'bottom'; readonly acrossM: number };

export type Attached =
  | { readonly ok: true; readonly blueprint: Blueprint; /** The ids of the section's roots as they now are. */ readonly ids: readonly string[] }
  | { readonly ok: false; readonly reason: string };

const byId = (parts: readonly PartInstance[], id: string): PartInstance | undefined => parts.find((part) => part.id === id);
const opposite = (node: 'left' | 'right'): 'left' | 'right' => (node === 'left' ? 'right' : 'left');
const asBlueprint = (name: string, parts: readonly PartInstance[]): Blueprint => ({ formatVersion: BLUEPRINT_FORMAT_VERSION, name, parts: [...parts] });

/** The parts a section holds beyond `rootId`, itself included. */
function piece(parts: readonly PartInstance[], rootId: string): PartInstance[] {
  const ids = subtree(asBlueprint('piece', parts), rootId);
  return parts.filter((part) => ids.has(part.id));
}

/** Drops mirror links that point outside `parts`. */
function tidyWithin(parts: readonly PartInstance[]): PartInstance[] {
  const ids = new Set(parts.map((part) => part.id));
  return parts.map((part) => {
    if (part.mirror === undefined || ids.has(part.mirror)) return part;
    const { mirror: _gone, ...rest } = part;
    return rest;
  });
}

const flipEnd = (node: PartInstance['attachedTo'] extends infer L ? (L extends { node: infer N } ? N : never) : never) =>
  node === 'top' ? 'bottom' : node === 'bottom' ? 'top' : node;

/**
 * The same rocket with the command capsule as its root (the rest of the code
 * roots the core column at its top part, so a parachute can sit above the
 * capsule). "Beyond" a part means away from the capsule, so a parachute is a
 * section of its own and the capsule is the only part that holds the whole
 * rocket. Only links along the core column (top and bottom) are turned round;
 * a design with no capsule, or the capsule not in the core, is returned as it is.
 */
export function rootedAtCommand(blueprint: Blueprint, catalog: Catalog): Blueprint {
  blueprint = withoutPlaces(blueprint);
  const command = blueprint.parts.find((part) => catalog.parts[part.partId]?.command);
  if (!command || command.attachedTo === null) return blueprint;
  const path: PartInstance[] = [];
  for (let at: PartInstance | undefined = command; at; at = at.attachedTo ? byId(blueprint.parts, at.attachedTo.instanceId) : undefined) path.push(at);
  // path[0] is the capsule, the last is the old root; every link on the way must be along the column.
  if (path.slice(0, -1).some((part) => part.attachedTo!.node !== 'top' && part.attachedTo!.node !== 'bottom')) return blueprint;
  const links = new Map<string, PartInstance['attachedTo']>();
  links.set(command.id, null);
  for (let i = 1; i < path.length; i += 1) {
    const child = path[i - 1]!;
    links.set(path[i]!.id, { instanceId: child.id, node: flipEnd(child.attachedTo!.node) });
  }
  return { ...blueprint, parts: blueprint.parts.map((part) => (links.has(part.id) ? { ...part, attachedTo: links.get(part.id)! } : part)) };
}

/**
 * Takes a part and everything beyond it off the rocket. With `symmetric` and
 * a twin that is not part of the same section, the twin's section comes too.
 * The root of the rocket takes the whole rocket (`rest` is null).
 */
export function detachSection(original: Blueprint, catalog: Catalog, id: string, symmetric = true): Detached {
  original = withoutPlaces(original);
  const blueprint = rootedAtCommand(original, catalog);
  const part = byId(blueprint.parts, id);
  if (!part) return { ok: false, reason: `There is no part "${id}".` };
  if (part.attachedTo === null) {
    return { ok: true, rest: null, section: { parts: tidyWithin(blueprint.parts), roots: [id] } };
  }
  const taken = subtree(blueprint, id);
  let roots = [id];
  const twin = symmetric && part.mirror ? byId(blueprint.parts, part.mirror) : undefined;
  if (twin && !taken.has(twin.id) && twin.attachedTo !== null) {
    for (const gone of subtree(blueprint, twin.id)) taken.add(gone);
    roots = [id, twin.id];
  }
  const parts = blueprint.parts.filter((p) => taken.has(p.id)).map((p) => (roots.includes(p.id) ? { ...p, attachedTo: null } : p));
  const restParts = blueprint.parts.filter((p) => !taken.has(p.id));
  const rest = tidyMirrors({ ...blueprint, parts: restParts });
  // The rest keeps its stage numbers, gaps and all, so that putting the section back restores them;
  // whoever leaves the section somewhere else closes the gaps up (`compactStages`).
  return { ok: true, rest, section: { parts: tidyWithin(parts), roots } };
}

/** A section as a blueprint of its own, for assembling and drawing it (its first root is the root). */
export function sectionBlueprint(name: string, section: Section, rootIndex = 0): Blueprint {
  const rootId = section.roots[rootIndex]!;
  return asBlueprint(name, tidyWithin(piece(section.parts, rootId)));
}

/** Gives a piece fresh ids that do not clash with `blueprint` (or each other). Returns the parts and the new root id. */
function renamed(blueprint: Blueprint, parts: readonly PartInstance[], rootId: string, taken: Set<string>): { parts: PartInstance[]; rootId: string } {
  const map = new Map<string, string>();
  const used = new Set([...blueprint.parts.map((p) => p.id), ...taken]);
  for (const part of parts) {
    if (!used.has(part.id)) {
      map.set(part.id, part.id);
      used.add(part.id);
    } else {
      const fresh = freshId(blueprint, part.partId, used);
      map.set(part.id, fresh);
      used.add(fresh);
    }
  }
  for (const id of map.values()) taken.add(id);
  const out = parts.map((part) => ({
    ...part,
    id: map.get(part.id)!,
    ...(part.attachedTo ? { attachedTo: { ...part.attachedTo, instanceId: map.get(part.attachedTo.instanceId) ?? part.attachedTo.instanceId } } : {}),
    ...(part.mirror !== undefined ? { mirror: map.get(part.mirror) ?? part.mirror } : {}),
  }));
  return { parts: out, rootId: map.get(rootId)! };
}

const flipped = (p: { parts: PartInstance[]; rootId: string }): { parts: PartInstance[]; rootId: string } => ({ ...p, parts: mirrored(p.parts) });

/** The same piece seen in a mirror: everything on a left node is on a right node, and the reverse. */
function mirrored(parts: PartInstance[]): PartInstance[] {
  return parts.map((part) => {
    const link = part.attachedTo;
    if (!link) return part;
    if (link.node === 'left' || link.node === 'right') return { ...part, attachedTo: { ...link, node: opposite(link.node) } };
    // An off-axis attachment on a top or bottom face swings to the other side of the axis.
    if (link.acrossM) return { ...part, attachedTo: { ...link, acrossM: -link.acrossM } };
    return part;
  });
}

/** Pairs each part of `a` with the same part of `b` (same order, as a clone has) as mirror twins, unless it already has one. */
function pairUp(a: PartInstance[], b: PartInstance[]): void {
  a.forEach((part, index) => {
    if (part.mirror !== undefined || b[index]!.mirror !== undefined) return;
    a[index] = { ...part, mirror: b[index]!.id };
    b[index] = { ...b[index]!, mirror: part.id };
  });
}

/** Stage numbers of the incoming parts: kept (within what exists) in a manually staged design, dropped otherwise. */
function withStages(before: Blueprint, after: Blueprint, incoming: ReadonlySet<string>, catalog: Catalog): Blueprint {
  if (!hasManualStaging(before, catalog)) {
    return { ...after, parts: after.parts.map((part) => (incoming.has(part.id) && part.stage !== undefined ? (({ stage: _s, ...rest }) => rest)(part) : part)) };
  }
  const highest = Math.max(-1, ...before.parts.flatMap((part) => (part.stage === undefined ? [] : [part.stage])));
  return restage(before, compactStages({ ...after, parts: after.parts.map((part) => (incoming.has(part.id) && part.stage !== undefined ? { ...part, stage: Math.min(part.stage, highest + 1) } : part)) }), catalog);
}

/**
 * Puts a section back on a rocket at `place`, refusing with a reason when it
 * does not fit. A main-part section goes into a column; a side-part section
 * onto the side of a tank or capsule. A pair goes onto a mirrored pair of
 * places; a single section with `symmetric` on gets a twin copy.
 */
export function attachSection(blueprint: Blueprint, catalog: Catalog, section: Section, place: Place, symmetric = true): Attached {
  blueprint = withoutPlaces(blueprint);
  const rootPart = byId(section.parts, section.roots[0]!);
  const rootDef = rootPart ? catalog.parts[rootPart.partId] : undefined;
  if (!rootPart || !rootDef) return { ok: false, reason: 'That section is empty.' };
  const pair = section.roots.length === 2;
  const isSide = Boolean(rootDef.sideMount);
  if (isSide && place.kind === 'node') return { ok: false, reason: `The ${rootDef.name.toLowerCase()} goes on the side of a tank or the capsule.` };
  if (isSide && place.kind !== 'side') return { ok: false, reason: `The ${rootDef.name.toLowerCase()} goes on the side of a tank or the capsule.` };
  // A main part may go in a column, or (format 3) hang from the side of a tank or capsule; the capsule only in a column.
  if (!isSide && place.kind === 'side' && rootDef.command) return { ok: false, reason: 'The capsule cannot hang from the side of another part.' };
  if (!isSide && place.kind === 'side' && rootDef.decoupler) return { ok: false, reason: 'A stack decoupler goes in a column: use a radial decoupler on the side.' };

  // The pieces to place: the section's own, and a cloned twin if one is wanted and not there.
  const taken = new Set<string>();
  const first = renamed(blueprint, piece(section.parts, section.roots[0]!), section.roots[0]!, taken);
  let second: { parts: PartInstance[]; rootId: string } | null = null;
  if (pair) second = renamed(blueprint, piece(section.parts, section.roots[1]!), section.roots[1]!, taken);

  let next: Blueprint;
  let ids: string[];

  if (place.kind === 'side' || place.kind === 'node') {
    const parent = byId(blueprint.parts, place.parentId);
    const parentDef = parent ? catalog.parts[parent.partId] : undefined;
    let linkA: NonNullable<PartInstance['attachedTo']>;
    let linkB: NonNullable<PartInstance['attachedTo']> | null;
    const twinParentId = parent && symmetric ? (parent.mirror ?? parent.id) : null;
    if (place.kind === 'side') {
      if (!parent || !parentDef || !hasSideNodes(parentDef)) return { ok: false, reason: 'There is no side to put it on there.' };
      const lengthM = parentDef.tank ? (parent.params?.lengthM ?? parentDef.heightM) : parentDef.heightM;
      const alongM = clamp(place.alongM, 0, lengthM);
      linkA = { instanceId: place.parentId, node: place.node, alongM };
      linkB = twinParentId ? { instanceId: twinParentId, node: opposite(place.node), alongM } : null;
    } else {
      if (!parent || !parentDef || parentDef.sideMount) return { ok: false, reason: 'There is no face to put it on there.' };
      if (!place.acrossM) return { ok: false, reason: 'Off the axis only: a part on the axis goes in the column.' };
      linkA = { instanceId: place.parentId, node: place.node, acrossM: place.acrossM };
      // A twin goes to the other side of the same part's axis, or onto the parent's own twin at the same offset.
      linkB = twinParentId ? { instanceId: twinParentId, node: place.node, acrossM: parent!.mirror ? place.acrossM : -place.acrossM } : null;
    }
    if (pair && !symmetric) return { ok: false, reason: 'This is a mirrored pair: turn mirror on to place it.' };
    let pieceB = second;
    if (symmetric && !pieceB) pieceB = flipped(renamed(blueprint, piece(section.parts, section.roots[0]!), section.roots[0]!, taken));
    const a = first.parts.map((part) => (part.id === first.rootId ? { ...part, attachedTo: linkA } : part));
    const b = pieceB && linkB ? pieceB.parts.map((part) => (part.id === pieceB!.rootId ? { ...part, attachedTo: linkB } : part)) : [];
    if (b.length > 0) pairUp(a, b);
    if (b.length > 0) {
      const ai = a.findIndex((part) => part.id === first.rootId);
      const bi = b.findIndex((part) => part.id === pieceB!.rootId);
      a[ai] = { ...a[ai]!, mirror: pieceB!.rootId };
      b[bi] = { ...b[bi]!, mirror: first.rootId };
    }
    next = { ...blueprint, parts: [...blueprint.parts, ...a, ...b] };
    ids = [first.rootId, ...(b.length > 0 ? [pieceB!.rootId] : [])];
  } else {
    // A column off the axis on a face runs away from that face: nothing goes between it and the part it hangs from.
    const keyPart = place.column === null ? undefined : byId(blueprint.parts, place.column);
    const faceLink = keyPart?.attachedTo;
    if (faceLink?.acrossM && (faceLink.node === 'top' || faceLink.node === 'bottom') && !catalog.parts[keyPart!.partId]?.radialDecoupler) {
      const columnLength = columnParts(blueprint, place.column, catalog).length;
      if (faceLink.node === 'bottom' ? place.index === 0 : place.index === columnLength) {
        return { ok: false, reason: 'Nothing goes between a part and the face it hangs from.' };
      }
    }
    const twinColumn = place.column !== null && symmetric ? byId(blueprint.parts, place.column)?.mirror : undefined;
    if (pair && !twinColumn) return { ok: false, reason: 'This is a mirrored pair: it goes on a mirrored pair of places, with mirror on.' };
    let pieceB = second;
    if (twinColumn && !pieceB) pieceB = flipped(renamed(blueprint, piece(section.parts, section.roots[0]!), section.roots[0]!, taken));
    const a = [...first.parts];
    const b = pieceB && twinColumn ? [...pieceB.parts] : [];
    if (b.length > 0) pairUp(a, b);
    if (b.length > 0) {
      const ai = a.findIndex((part) => part.id === first.rootId);
      const bi = b.findIndex((part) => part.id === pieceB!.rootId);
      a[ai] = { ...a[ai]!, mirror: pieceB!.rootId };
      b[bi] = { ...b[bi]!, mirror: first.rootId };
    }

    const insert = (into: Blueprint, key: ColumnKey, parts: PartInstance[], rootId: string): Blueprint => {
      const merged: Blueprint = { ...into, parts: [...into.parts, ...parts] };
      const own = columnThrough(merged, byId(merged.parts, rootId)!);
      const order = columnParts(into, key, catalog).map((part) => byId(merged.parts, part.id)!);
      const held = heldIndexOf(into, key, catalog);
      const at = clamp(place.index, 0, order.length);
      order.splice(at, 0, ...own);
      // An empty side column is held by the section's root; otherwise the held part stays held.
      const heldAt = order.length === own.length ? own.findIndex((part) => part.id === rootId) : at <= held ? held + own.length : held;
      return rechain(merged, key, order, heldAt, catalog);
    };
    next = insert(blueprint, place.column, a, first.rootId);
    if (b.length > 0) next = insert(next, twinColumn!, b, pieceB!.rootId);
    ids = [first.rootId, ...(b.length > 0 ? [pieceB!.rootId] : [])];
  }

  const cloned = new Set(next.parts.filter((part) => !blueprint.parts.some((old) => old.id === part.id)).map((part) => part.id));
  next = withStages(blueprint, tidyMirrors(next), cloned, catalog);
  if (overlapIssues(assemble(next, catalog)).length > overlapIssues(assemble(blueprint, catalog)).length) {
    return { ok: false, reason: 'There is no room there: parts would overlap.' };
  }
  return { ok: true, blueprint: next, ids };
}
