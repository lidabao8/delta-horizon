import type { Blueprint, PartInstance, Place } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { staysUpright } from '../data/partSchema';
import { isSpanPart, isSurfaceMounted, spanJoins } from './surfaceMount';
import { sizePart } from './sizing';
import { partUp } from './assemble';
import { isTuck } from './tuck';

/**
 * The free builder's pure operations (Milestone SFS, F6). A placed blueprint
 * (every part has a `place`, the root's at 0, 0) is a rocket or a piece of
 * one; positions are table meters from the root's centre, x to the right and
 * y up. Joins are worked out from geometry here, in the builder, and stored
 * as the `attachedTo` tree; the sim never derives them.
 *
 * Everything returns a new blueprint, or a reason in words.
 */

/** Two faces join when their gap is at most this (m) and they share at least `MIN_SHARED_M` of edge. */
export const JOIN_GAP_M = 0.02;
export const MIN_SHARED_M = 0.1;
/** Parts overlap past this (m), the same figure the launch check uses. */
const OVERLAP_M = 1e-6;

export interface Rect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

export type Placed = PartInstance & { readonly place: Place };
export const placedParts = (blueprint: Blueprint): Placed[] =>
  blueprint.parts.map((part) => {
    if (!part.place) throw new Error(`Part "${part.id}" of "${blueprint.name}" has no place.`);
    return part as Placed;
  });

/** Each part's rectangle on the table: its length is along its own axis, which a quarter turn lays across. */
export function rectsOf(blueprint: Blueprint, catalog: Catalog): Map<string, Rect> {
  const rects = new Map<string, Rect>();
  for (const part of placedParts(blueprint)) {
    const size = sizePart(part, blueprint, catalog);
    const sideways = part.place.rot % 2 === 1;
    const halfX = (sideways ? size.heightM : size.diameterM) / 2;
    const halfY = (sideways ? size.diameterM : size.heightM) / 2;
    rects.set(part.id, { x0: part.place.x - halfX, x1: part.place.x + halfX, y0: part.place.y - halfY, y1: part.place.y + halfY });
  }
  return rects;
}

/** Whether a part is an overlay (Milestone 8b): a small instrument inside a host, which joins nothing and overlaps nothing. */
const isOverlay = (catalog: Catalog, part: PartInstance): boolean => isSurfaceMounted(catalog.parts[part.partId], part);

const overlapOf = (a: readonly [number, number], b: readonly [number, number]): number => Math.min(a[1], b[1]) - Math.max(a[0], b[0]);

/** How two rectangles meet: stacked (one above the other), side by side, or neither; `overlapping` when they interpenetrate. */
export function contact(a: Rect, b: Rect): 'stacked' | 'side' | 'overlap' | null {
  const dx = overlapOf([a.x0, a.x1], [b.x0, b.x1]);
  const dy = overlapOf([a.y0, a.y1], [b.y0, b.y1]);
  // Overlap counts from a rounding error up (what the launch check allows); only gaps count toward the join tolerance.
  if (dx > OVERLAP_M && dy > OVERLAP_M) return 'overlap';
  if (dy <= JOIN_GAP_M && dy >= -OVERLAP_M && dx >= MIN_SHARED_M) return 'stacked';
  if (dx <= JOIN_GAP_M && dx >= -OVERLAP_M && dy >= MIN_SHARED_M) return 'side';
  return null;
}

/** Whether a part may join across this kind of face: side parts by their inner (side) face, stack decouplers and stack ports by their ends. */
function mayJoin(catalog: Catalog, part: Placed, how: 'stacked' | 'side'): boolean {
  const def = catalog.parts[part.partId]!;
  // `stacked` is along the table's y; a part turned a quarter has its axis along x.
  const axisIsY = part.place.rot % 2 === 0;
  const alongAxis = (how === 'stacked') === axisIsY;
  if (def.sideMount && def.dockingPort?.kind !== 'side') return !alongAxis;
  if (def.sideMount) return !alongAxis;
  if (def.decoupler || def.dockingPort) return alongAxis;
  return true;
}

/** Whether two placed parts are a stack decoupler tucked up under an engine (2026-12-11, `tuck.ts`): joined, not overlapping. */
function tucked(catalog: Catalog, a: Placed, ra: Rect, b: Placed, rb: Rect): boolean {
  const as = (part: Placed, rect: Rect) => ({ def: catalog.parts[part.partId]!, upright: part.place.rot === 0, rect });
  return isTuck(as(a, ra), as(b, rb));
}

/** Every pair of parts that join, by the rules above, in blueprint order. */
export function joinsOf(blueprint: Blueprint, catalog: Catalog): [string, string][] {
  const parts = placedParts(blueprint).filter((part) => !isOverlay(catalog, part));
  const rects = rectsOf(blueprint, catalog);
  const joins: [string, string][] = [];
  /** Tucked pairs, engine first. */
  const tucks: [string, string][] = [];
  for (let i = 0; i < parts.length; i += 1) {
    for (let j = i + 1; j < parts.length; j += 1) {
      const ra = rects.get(parts[i]!.id)!;
      const rb = rects.get(parts[j]!.id)!;
      const touching = contact(ra, rb);
      const isTucked = touching === 'overlap' && tucked(catalog, parts[i]!, ra, parts[j]!, rb);
      const how = isTucked ? 'stacked' : touching;
      if (how === null || how === 'overlap') continue;
      if (mayJoin(catalog, parts[i]!, how) && mayJoin(catalog, parts[j]!, how)) {
        joins.push([parts[i]!.id, parts[j]!.id]);
        if (isTucked) tucks.push(catalog.parts[parts[i]!.partId]!.decoupler ? [parts[j]!.id, parts[i]!.id] : [parts[i]!.id, parts[j]!.id]);
      }
    }
  }
  // 2026-12-19 (the user's "test 1": "exploding when decoupling"): a decoupler tucked all the way up into an engine shares the
  // engine's bottom face, so the stage under it touched the engine too, and could hang from the engine instead of the decoupler.
  // Firing the decoupler then dropped only the decoupler, into that stage. A part under a tucked decoupler joins the decoupler
  // only, never the engine above it.
  if (tucks.length === 0) return joins;
  const joinedTo = (a: string, b: string) => joins.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const cut = new Set<string>();
  for (const [engineId, decouplerId] of tucks) {
    const dec = rects.get(decouplerId)!;
    for (const [x, y] of joins) {
      const other = x === engineId ? y : y === engineId ? x : null;
      if (other === null || other === decouplerId || !joinedTo(other, decouplerId)) continue;
      if (rects.get(other)!.y1 <= dec.y0 + 1e-6) cut.add(`${x}|${y}`);
    }
  }
  return joins.filter(([x, y]) => !cut.has(`${x}|${y}`));
}

/** Pairs of parts that interpenetrate, as words. */
export function overlapsOf(blueprint: Blueprint, catalog: Catalog): string[] {
  const parts = placedParts(blueprint).filter((part) => !isOverlay(catalog, part));
  const rects = rectsOf(blueprint, catalog);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    for (let j = i + 1; j < parts.length; j += 1) {
      const ra = rects.get(parts[i]!.id)!;
      const rb = rects.get(parts[j]!.id)!;
      if (contact(ra, rb) === 'overlap' && !tucked(catalog, parts[i]!, ra, parts[j]!, rb)) out.push(`"${parts[i]!.id}" and "${parts[j]!.id}" overlap`);
    }
  }
  return out;
}

/** Translates every place so that the root's is at 0, 0 (a root with no link). */
export function normalised(blueprint: Blueprint): Blueprint {
  const parts = placedParts(blueprint);
  const root = parts.find((part) => part.attachedTo === null)!;
  const { x, y } = root.place;
  if (x === 0 && y === 0) return blueprint;
  return { ...blueprint, parts: parts.map((part) => ({ ...part, place: { ...part.place, x: part.place.x - x, y: part.place.y - y } })) };
}

/** The node of `parent` that `child` touches, in the parent's own frame, and for a side node the height along it (the old `alongM`). */
function linkBetween(parent: Placed, parentRect: Rect, childRect: Rect, catalog: Catalog, blueprint: Blueprint) {
  const toward = { x: (childRect.x0 + childRect.x1) / 2 - (parentRect.x0 + parentRect.x1) / 2, y: (childRect.y0 + childRect.y1) / 2 - (parentRect.y0 + parentRect.y1) / 2 };
  // Table directions: the parent's up, rotated into the table (rot 0: +y; across is the table's -x, so rot 1 points -x).
  const up = partUp({ turns: (parent.place.rot === 0 ? undefined : parent.place.rot) as 1 | 2 | 3 | undefined });
  const upTable = { x: -up.across, y: up.along };
  const along = toward.x * upTable.x + toward.y * upTable.y;
  const leftTable = { x: -upTable.y, y: upTable.x };
  const side = toward.x * leftTable.x + toward.y * leftTable.y;
  // The face it touches is the one it lies furthest toward (relative to the part's own half size).
  const size = sizePart(parent, blueprint, catalog);
  const halfAlong = size.heightM / 2;
  const halfSide = size.diameterM / 2;
  const alongScore = Math.abs(along) / halfAlong;
  const sideScore = Math.abs(side) / halfSide;
  if (alongScore >= sideScore) return { instanceId: parent.id, node: along > 0 ? ('top' as const) : ('bottom' as const) };
  // alongM: from the parent's top face down to the child's centre, along the parent's axis.
  const childCentreAlong = (childRect.x0 + childRect.x1) / 2 - parent.place.x;
  const childCentreAlongY = (childRect.y0 + childRect.y1) / 2 - parent.place.y;
  const centreAlong = childCentreAlong * upTable.x + childCentreAlongY * upTable.y;
  return { instanceId: parent.id, node: side > 0 ? ('left' as const) : ('right' as const), alongM: Math.max(0, halfAlong - centreAlong) };
}

export interface Retreed {
  /** The part with no link and everything that stays joined to it. */
  readonly rocket: Blueprint;
  /** What came apart from it, as pieces of their own (each root's place at 0, 0, in the rocket's frame shifted so), with where each root was. */
  readonly loose: readonly { readonly blueprint: Blueprint; readonly at: { readonly x: number; readonly y: number } }[];
}

/**
 * Works out the attachment tree from the places. A link that still holds
 * (the two parts still join) is kept, so a design's staging and feed do not
 * change when nothing near it moves; a part whose link broke is attached to
 * the nearest joined part toward the root; parts that join nothing that
 * reaches the root are cut loose as pieces of their own. `rootId` is the part
 * the rocket is rooted at.
 */
export function retree(blueprint: Blueprint, catalog: Catalog, rootId: string): Retreed {
  const overlays = blueprint.parts.filter((part) => isOverlay(catalog, part));
  if (overlays.length === 0) return retreeCore(blueprint, catalog, rootId);
  // Overlays take no part in the joins: the rest is worked out alone, then each overlay goes where its host went (loose if the host is gone).
  // A strut placed end to end ties together every part it touches (2026-12-01), so a part held only by a strut is part of the rocket.
  const core = retreeCore({ ...blueprint, parts: blueprint.parts.filter((part) => !isOverlay(catalog, part)) }, catalog, rootId, strutJoins(blueprint, catalog));
  const placeOf = (id: string): Place => (blueprint.parts.find((part) => part.id === id) as Placed).place;
  const shifted = (part: PartInstance, by: { x: number; y: number }): PartInstance => ({ ...part, place: { ...placedParts({ ...blueprint, parts: [part] })[0]!.place, x: (part as Placed).place.x - by.x, y: (part as Placed).place.y - by.y } });
  const rootShift = placeOf(rootId);
  let rocket = core.rocket;
  const loose = core.loose.map((entry) => ({ ...entry }));
  const orphans: { blueprint: Blueprint; at: { x: number; y: number } }[] = [];
  for (const overlay of overlays) {
    const hostId = overlay.attachedTo?.instanceId;
    if (hostId !== undefined && rocket.parts.some((part) => part.id === hostId)) {
      rocket = { ...rocket, parts: [...rocket.parts, shifted(overlay, rootShift)] };
      continue;
    }
    const index = loose.findIndex((entry) => entry.blueprint.parts.some((part) => part.id === hostId));
    if (index >= 0) {
      loose[index] = { ...loose[index]!, blueprint: { ...loose[index]!.blueprint, parts: [...loose[index]!.blueprint.parts, shifted(overlay, loose[index]!.at)] } };
      continue;
    }
    // Its host is gone: it lies on the table by itself.
    const at = { x: (overlay as Placed).place.x - rootShift.x, y: (overlay as Placed).place.y - rootShift.y };
    orphans.push({ blueprint: { ...blueprint, name: 'Piece', parts: [{ ...overlay, attachedTo: null, place: { ...(overlay as Placed).place, x: 0, y: 0 } }] }, at });
  }
  return { rocket, loose: [...loose, ...orphans] };
}

/** Whether the segment from `a` to `b` passes within `slack` of a rectangle (Liang–Barsky clipping against the grown rectangle). */
function segmentTouches(a: { x: number; y: number }, b: { x: number; y: number }, rect: Rect, slack: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const edges: [number, number][] = [
    [-dx, a.x - (rect.x0 - slack)],
    [dx, rect.x1 + slack - a.x],
    [-dy, a.y - (rect.y0 - slack)],
    [dy, rect.y1 + slack - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/** The joins struts placed end to end make: the parts each strut's line touches, chained together (a strut only near its ends counts). */
export function strutJoins(blueprint: Blueprint, catalog: Catalog): [string, string][] {
  // Structural beams placed end to end (2026-12-19) tie parts together the same way; cosmetic panels tie nothing.
  const struts = blueprint.parts.filter((part) => part.place && spanJoins(catalog.parts[part.partId]) && part.params?.strutDx !== undefined);
  if (struts.length === 0) return [];
  const rects = rectsOf({ ...blueprint, parts: blueprint.parts.filter((part) => !isOverlay(catalog, part)) }, catalog);
  const joins: [string, string][] = [];
  for (const strut of struts) {
    const half = { x: (strut.params!.strutDx ?? 0) / 2, y: (strut.params!.strutDy ?? 0) / 2 };
    const a = { x: strut.place!.x - half.x, y: strut.place!.y - half.y };
    const b = { x: strut.place!.x + half.x, y: strut.place!.y + half.y };
    const touched = [...rects].filter(([, rect]) => segmentTouches(a, b, rect, JOIN_GAP_M)).map(([id]) => id);
    for (let i = 1; i < touched.length; i += 1) joins.push([touched[i - 1]!, touched[i]!]);
  }
  return joins;
}

function retreeCore(blueprint: Blueprint, catalog: Catalog, rootId: string, extraJoins: readonly [string, string][] = []): Retreed {
  const parts = placedParts(blueprint);
  const byId = new Map(parts.map((part) => [part.id, part]));
  const rects = rectsOf(blueprint, catalog);
  const joined = new Map<string, Set<string>>(parts.map((part) => [part.id, new Set()]));
  for (const [a, b] of [...joinsOf(blueprint, catalog), ...extraJoins.filter(([a, b]) => byId.has(a) && byId.has(b))]) {
    joined.get(a)!.add(b);
    joined.get(b)!.add(a);
  }

  // Components of the join graph, in blueprint order.
  const component = new Map<string, number>();
  const components: string[][] = [];
  for (const part of parts) {
    if (component.has(part.id)) continue;
    const members: string[] = [];
    const queue = [part.id];
    component.set(part.id, components.length);
    while (queue.length > 0) {
      const id = queue.shift()!;
      members.push(id);
      for (const next of joined.get(id)!) if (!component.has(next)) (component.set(next, components.length), queue.push(next));
    }
    // Blueprint order, so a re-derived tree lists its parts as before (feed and staging read that order).
    members.sort((a, b) => parts.findIndex((part) => part.id === a) - parts.findIndex((part) => part.id === b));
    components.push(members);
  }

  const build = (members: readonly string[], root: string): Blueprint => {
    const inside = new Set(members);
    const parent = new Map<string, string>();
    const depth = new Map<string, number>([[root, 0]]);
    // Keep stored links that still hold and lead to the root through kept links.
    const keeps = (id: string): boolean => {
      const seen = new Set<string>();
      for (let current = id; current !== root; ) {
        if (seen.has(current)) return false;
        seen.add(current);
        const link = byId.get(current)!.attachedTo;
        if (!link || !inside.has(link.instanceId) || !joined.get(current)!.has(link.instanceId)) return false;
        current = link.instanceId;
      }
      return true;
    };
    const queue: string[] = [root];
    const kept = members.filter((id) => id !== root && keeps(id));
    for (const id of kept) parent.set(id, byId.get(id)!.attachedTo!.instanceId);
    // Depths of the kept part of the tree, then breadth first from everything reached to the rest.
    const depthOf = (id: string): number => {
      if (depth.has(id)) return depth.get(id)!;
      const d = depthOf(parent.get(id)!) + 1;
      depth.set(id, d);
      return d;
    };
    kept.forEach(depthOf);
    const reached = new Set<string>([root, ...kept]);
    const frontier = [...reached].sort((a, b) => depth.get(a)! - depth.get(b)! || members.indexOf(a) - members.indexOf(b));
    queue.splice(0, queue.length, ...frontier);
    while (queue.length > 0) {
      const id = queue.shift()!;
      for (const next of [...joined.get(id)!].sort((a, b) => members.indexOf(a) - members.indexOf(b))) {
        if (reached.has(next) || !inside.has(next)) continue;
        reached.add(next);
        parent.set(next, id);
        depth.set(next, depth.get(id)! + 1);
        queue.push(next);
      }
    }
    return {
      ...blueprint,
      parts: members
        .filter((id) => reached.has(id))
        .map((id) => {
          const part = byId.get(id)!;
          if (id === root) return { ...part, attachedTo: null };
          const wanted = parent.get(id)!;
          const old = part.attachedTo;
          if (old && old.instanceId === wanted && kept.includes(id)) return part;
          const link = linkBetween(byId.get(wanted)!, rects.get(wanted)!, rects.get(id)!, catalog, blueprint);
          return { ...part, attachedTo: link };
        }),
    };
  };

  const tidy = (bp: Blueprint): Blueprint => {
    const ids = new Set(bp.parts.map((part) => part.id));
    return { ...bp, parts: bp.parts.map((part) => (part.mirror !== undefined && !ids.has(part.mirror) ? (({ mirror: _m, ...rest }) => rest)(part) : part)) };
  };

  const rootComponent = component.get(rootId)!;
  const rocket = tidy(build(components[rootComponent]!, rootId));
  const loose = components.flatMap((members, index) => {
    if (index === rootComponent) return [];
    // A piece is rooted at the part whose link was cut, or its first part.
    const root = members.find((id) => byId.get(id)!.attachedTo !== null && !members.includes(byId.get(id)!.attachedTo!.instanceId)) ?? members[0]!;
    const piece = tidy(build(members, root));
    const at = { x: byId.get(root)!.place.x, y: byId.get(root)!.place.y };
    return [{ blueprint: normalised(piece), at }];
  });
  return { rocket: normalised(rocket), loose };
}

/** The rocket's root: the part with no link. */
export const rootOf = (blueprint: Blueprint): PartInstance => blueprint.parts.find((part) => part.attachedTo === null)!;

/** A part and everything attached beyond it, away from the root. */
export function beyond(blueprint: Blueprint, id: string): Set<string> {
  const ids = new Set<string>([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const part of blueprint.parts) {
      if (!ids.has(part.id) && part.attachedTo && ids.has(part.attachedTo.instanceId)) {
        ids.add(part.id);
        grew = true;
      }
    }
  }
  return ids;
}

const freshIds = (taken: ReadonlySet<string>, partIds: readonly string[]): string[] => {
  const used = new Set(taken);
  return partIds.map((partId) => {
    for (let n = 1; ; n += 1) {
      const id = `${partId}-${n}`;
      if (!used.has(id)) {
        used.add(id);
        return id;
      }
    }
  });
};

/** A copy of a piece with new ids (so it can join a rocket), its mirror links following. */
export function renamed(piece: Blueprint, taken: ReadonlySet<string>): Blueprint {
  const parts = piece.parts;
  // A part keeps its id unless the rocket has one of that name (a copy, or a new part).
  const clashing = parts.filter((part) => taken.has(part.id));
  const fresh = freshIds(new Set([...taken, ...parts.map((part) => part.id)]), clashing.map((part) => part.partId));
  const map = new Map(parts.map((part) => [part.id, part.id]));
  clashing.forEach((part, index) => map.set(part.id, fresh[index]!));
  return {
    ...piece,
    parts: parts.map((part) => ({
      ...part,
      id: map.get(part.id)!,
      ...(part.attachedTo ? { attachedTo: { ...part.attachedTo, instanceId: map.get(part.attachedTo.instanceId)! } } : {}),
      ...(part.mirror !== undefined && map.has(part.mirror) ? { mirror: map.get(part.mirror)! } : {}),
    })),
  };
}

/** A piece turned a quarter counter-clockwise about its root's centre, or clockwise with `clockwise`. */
export function turned(piece: Blueprint, clockwise = false): Blueprint {
  return {
    ...piece,
    parts: placedParts(piece).map((part) => {
      // A part placed end to end (a strut, beam or panel) turns its span and keeps no quarter turn of its own (2026-12-19).
      const span = part.params?.strutDx !== undefined ? { x: part.params.strutDx, y: part.params.strutDy ?? 0 } : null;
      const params = span ? { params: { ...part.params, strutDx: clockwise ? span.y + 0 : -span.y + 0, strutDy: clockwise ? -span.x + 0 : span.x + 0 } } : {};
      const rot = (turn: number): 0 | 1 | 2 | 3 => (span ? part.place.rot : (((part.place.rot + turn) % 4) as 0 | 1 | 2 | 3));
      return {
        ...part,
        ...params,
        place: clockwise ? { ...part.place, x: part.place.y + 0, y: -part.place.x + 0, rot: rot(3) } : { ...part.place, x: -part.place.y + 0, y: part.place.x, rot: rot(1) },
      };
    }),
  };
}

/** A piece mirrored left for right about its root's axis (a turned part's quarter turn mirrors too). */
export function flipped(piece: Blueprint): Blueprint {
  return {
    ...piece,
    parts: placedParts(piece).map((part) => ({
      ...part,
      // A strut placed end to end mirrors its slant too.
      ...(part.params?.strutDx !== undefined ? { params: { ...part.params, strutDx: -part.params.strutDx } } : {}),
      place: { x: 0 - part.place.x, y: part.place.y, rot: ((4 - part.place.rot) % 4) as 0 | 1 | 2 | 3, flip: !part.place.flip },
    })),
  };
}

/** Drops one-sided mirror links (2026-12-05): a part moved away from its twin no longer mirrors it, and its twin no longer it. */
export function pairedOnly(blueprint: Blueprint): Blueprint {
  const byId = new Map(blueprint.parts.map((part) => [part.id, part]));
  const oneSided = (part: PartInstance): boolean => part.mirror !== undefined && byId.get(part.mirror)?.mirror !== part.id;
  if (!blueprint.parts.some(oneSided)) return blueprint;
  return { ...blueprint, parts: blueprint.parts.map((part) => (oneSided(part) ? (({ mirror: _m, ...rest }) => rest)(part) : part)) };
}

/** A piece moved by (dx, dy). */
export const moved = (piece: Blueprint, dx: number, dy: number): Blueprint => ({
  ...piece,
  parts: placedParts(piece).map((part) => ({ ...part, place: { ...part.place, x: part.place.x + dx, y: part.place.y + dy } })),
});

/** A new one-part piece. */
export function newPiece(catalog: Catalog, partId: string, params: PartInstance['params']): Blueprint {
  if (!catalog.parts[partId]) throw new Error(`Unknown part "${partId}".`);
  return {
    formatVersion: 5,
    name: 'Piece',
    parts: [{ id: `${partId}-1`, partId, ...(params ? { params } : {}), attachedTo: null, place: { x: 0, y: 0, rot: 0, flip: false } }],
  };
}

/** The part a strut hangs from when no part is under its middle: the one under either end, else the nearest part to its middle. */
function strutHost(rocket: Blueprint, catalog: Catalog, rects: ReturnType<typeof rectsOf>, strut: PartInstance, x: number, y: number): PartInstance | undefined {
  const dx = (strut.params?.strutDx ?? 0) / 2;
  const dy = (strut.params?.strutDy ?? 0) / 2;
  const shaped = rocket.parts.filter((part) => !isOverlay(catalog, part) && rects.has(part.id));
  const inside = (px: number, py: number) => shaped.find((part) => {
    const r = rects.get(part.id)!;
    return px >= r.x0 && px <= r.x1 && py >= r.y0 && py <= r.y1;
  });
  const distance = (part: PartInstance): number => {
    const r = rects.get(part.id)!;
    return Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1));
  };
  return inside(x - dx, y - dy) ?? inside(x + dx, y + dy) ?? [...shaped].sort((a, b) => distance(a) - distance(b))[0];
}

/**
 * Puts a strut on the rocket from table point `a` to `b` (place coordinates, as `mergePiece` takes them): a surface-mounted strut
 * whose place is the middle and whose params hold the span. Refused only on an empty rocket or a strut too short to see.
 */
export function placeStrut(
  rocket: Blueprint,
  catalog: Catalog,
  a: { x: number; y: number },
  b: { x: number; y: number },
  partId = 'strut',
  widthM?: number,
): Merged {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const def = catalog.parts[partId];
  if (!def || !isSpanPart(def)) return { ok: false, reason: 'that part is not placed by its ends' };
  const name = def.strut ? 'strut' : def.name.toLowerCase();
  if (Math.hypot(dx, dy) < 0.1) return { ok: false, reason: `the ${name} is too short` };
  if (def.beam && Math.hypot(dx, dy) > def.beam.maxLengthM + 1e-9) return { ok: false, reason: `the ${name} can be at most ${def.beam.maxLengthM} m long` };
  // A beam or panel keeps the width it is given (the catalog's when none).
  const width = def.beam && widthM !== undefined && widthM !== def.diameterM ? { diameterM: widthM } : {};
  const piece: Blueprint = {
    formatVersion: rocket.formatVersion,
    name: 'Piece',
    parts: [{ id: `${partId}-1`, partId, params: { strutDx: dx, strutDy: dy, ...width }, attachedTo: null, place: { x: 0, y: 0, rot: 0, flip: false } }],
  };
  return mergePiece(rocket, piece, catalog, (a.x + b.x) / 2, (a.y + b.y) / 2);
}

const withoutWidth = (params: PartInstance['params']): PartInstance['params'] => {
  if (!params) return params;
  const { diameterM: _width, ...rest } = params;
  return rest;
};

/** How far Q or E turns a beam or panel (2026-12-19): 15°. */
export const SPAN_TURN_RAD = Math.PI / 12;

/**
 * Moves a span part's ends (a strut, beam or panel already on the rocket) to table points `a` and `b` (place coordinates), and a beam
 * or panel to width `widthM` when given; its host is found again for its new middle. Refused as `placeStrut` refuses.
 */
export function respan(rocket: Blueprint, catalog: Catalog, id: string, a: { x: number; y: number }, b: { x: number; y: number }, widthM?: number): Merged {
  const old = rocket.parts.find((part) => part.id === id);
  const def = old ? catalog.parts[old.partId] : undefined;
  if (!old || !def || !isSpanPart(def) || !isSurfaceMounted(def, old)) return { ok: false, reason: 'that part is not placed by its ends' };
  const rest = { ...rocket, parts: rocket.parts.filter((part) => part.id !== id) };
  const placed = placeStrut(rest, catalog, a, b, old.partId, widthM ?? (old.params?.diameterM ?? def.diameterM));
  if (!placed.ok) return placed;
  const newId = placed.ids[0]!;
  // The part keeps its id, its other params (none but the span and width today) and its mirror link.
  const parts = placed.rocket.parts.map((part) =>
    part.id === newId ? { ...part, id, params: { ...withoutWidth(old.params), ...part.params }, ...(old.mirror !== undefined ? { mirror: old.mirror } : {}) } : part,
  );
  return { ...placed, rocket: { ...placed.rocket, parts }, ids: [id] };
}

export type Merged =
  | { readonly ok: true; readonly rocket: Blueprint; readonly loose: Retreed['loose']; readonly ids: readonly string[] }
  | { readonly ok: false; readonly reason: string };

/**
 * Puts a piece (root at 0, 0) on the rocket with its root's centre at
 * (`x`, `y`). Refused when it overlaps something or joins nothing; what the
 * piece takes with it (its parts keep their stage numbers and params) is
 * joined by geometry. Parts of the rocket that no longer reach the root
 * come back as `loose`.
 */
export function mergePiece(rocket: Blueprint, piece: Blueprint, catalog: Catalog, x: number, y: number, restore: Pick<Lifted, 'links' | 'order'> = { links: [], order: [] }): Merged {
  const { links, order } = restore;
  // An instrument goes inside a part of the rocket, wherever it is let go; anywhere else it is not placed.
  const instrument = piece.parts.length === 1 && isOverlay(catalog, piece.parts[0]!) ? piece.parts[0]! : null;
  if (instrument) {
    const rects = rectsOf(rocket, catalog);
    const host = rocket.parts.find((part) => {
      const r = rects.get(part.id);
      return r !== undefined && !isOverlay(catalog, part) && x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
    });
    // A strut need not touch anything (2026-11-30): with no part under its middle it hangs from the part under one of its ends, or
    // else the nearest part.
    const fallback = !host && isSpanPart(catalog.parts[instrument.partId]) ? strutHost(rocket, catalog, rects, instrument, x, y) : undefined;
    if (!host && !fallback) return { ok: false, reason: 'it would join nothing' };
    const hostId = (host ?? fallback)!.id;
    const taken = new Set(rocket.parts.map((part) => part.id));
    const id = renamed(piece, taken).parts[0]!.id;
    const added: PartInstance = { ...instrument, id, attachedTo: { instanceId: hostId, node: 'overlay' }, place: { x, y, rot: 0, flip: false } };
    return { ok: true, rocket: { ...rocket, parts: [...rocket.parts, added] }, loose: [], ids: [id] };
  }
  // Legs, launch clamps and side docking ports stay upright (2026-12-04); other side parts may be turned.
  const turnedSide = piece.parts.find((part) => part.place && part.place.rot !== 0 && staysUpright(catalog.parts[part.partId]!));
  if (turnedSide) return { ok: false, reason: `"${catalog.parts[turnedSide.partId]!.name}" stays upright` };
  const taken = new Set(rocket.parts.map((part) => part.id));
  const added = moved(renamed(piece, taken), x, y);
  const rootId = rootOf(rocket).id;
  // A mirror pair cut apart by the lift is a pair again when the piece comes back as the mirror image of its twin.
  const rejoined = new Map<string, string>();
  for (const link of links) {
    const mine = added.parts.find((part) => part.id === link.piece);
    const twin = rocket.parts.find((part) => part.id === link.rest);
    if (mine?.place && twin?.place && Math.abs(mine.place.x + twin.place.x) < 1e-9 && Math.abs(mine.place.y - twin.place.y) < 1e-9) rejoined.set(link.piece, link.rest);
  }
  const combined: Blueprint = {
    ...rocket,
    parts: [
      ...rocket.parts.map((part) => {
        const partner = [...rejoined].find(([, rest]) => rest === part.id);
        return partner ? { ...part, mirror: partner[0] } : part;
      }),
      ...added.parts.map((part) => (rejoined.has(part.id) ? { ...part, mirror: rejoined.get(part.id)! } : part)),
    ],
  };
  const clash = overlapsOf(combined, catalog);
  if (clash.length > 0) return { ok: false, reason: `${clash[0]} (parts cannot overlap)` };
  const result = retree(pairedOnly(combined), catalog, rootId);
  const newIds = new Set(added.parts.map((part) => part.id));
  if (!result.rocket.parts.some((part) => newIds.has(part.id))) return { ok: false, reason: 'it would join nothing' };
  // Parts go back in the order they had (feed and staging read that order); new ones come last.
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : Infinity);
  const ordered = order.length === 0 ? result.rocket : { ...result.rocket, parts: [...result.rocket.parts].sort((a, b) => rank(a.id) - rank(b.id)) };
  return { ok: true, rocket: ordered, loose: result.loose, ids: added.parts.map((part) => part.id) };
}

export interface Lifted {
  /** What stays, with anything the lifted part was holding together that came apart as `loose`. */
  readonly rest: Blueprint;
  readonly loose: Retreed['loose'];
  /** The part (and, unless `single`, everything beyond it) as a piece of its own, root at 0, 0. */
  readonly piece: Blueprint;
  /** Where the piece's root was in the rocket's frame. */
  readonly at: { readonly x: number; readonly y: number };
  /** Mirror pairs the lift cut apart: a part of the piece and its twin that stayed (their ids), to be joined again if the piece comes back mirrored. */
  readonly links: readonly { readonly piece: string; readonly rest: string }[];
  /** The ids of the whole rocket in their order before the lift. */
  readonly order: readonly string[];
  /** When the root itself was lifted, where the new root of `rest` was in the rocket's frame (else 0, 0). */
  readonly shift: { readonly x: number; readonly y: number };
}

/**
 * Takes a part off the rocket (with what hangs beyond it unless `single`). The root comes off alone with `single` (the rest is
 * rooted again, see `rerooted`); null for the root without `single` (that is the whole rocket) or when nothing would be left.
 */
export function lift(rocket: Blueprint, catalog: Catalog, id: string, single = false): Lifted | null {
  const part = rocket.parts.find((candidate) => candidate.id === id);
  if (!part || (part.attachedTo === null && !single)) return null;
  const taking = single ? new Set([id]) : beyond(rocket, id);
  // Instruments inside the part go with it.
  for (const candidate of rocket.parts) if (isOverlay(catalog, candidate) && candidate.attachedTo && taking.has(candidate.attachedTo.instanceId)) taking.add(candidate.id);
  const placed = placedParts(rocket);
  const at = { x: placed.find((candidate) => candidate.id === id)!.place.x, y: placed.find((candidate) => candidate.id === id)!.place.y };
  const stays: Blueprint = { ...rocket, parts: rocket.parts.filter((candidate) => !taking.has(candidate.id)) };
  const out = rerooted(stays, catalog, rootOf(rocket).id);
  if (!out) return null;
  const pieceParts = rocket.parts.filter((candidate) => taking.has(candidate.id)).map((candidate) => (candidate.id === id ? { ...candidate, attachedTo: null } : candidate));
  const ids = new Set(pieceParts.map((candidate) => candidate.id));
  const pieceBlueprint: Blueprint = {
    ...rocket,
    name: 'Piece',
    parts: pieceParts.map((candidate) => (candidate.mirror !== undefined && !ids.has(candidate.mirror) ? (({ mirror: _m, ...rest }) => rest)(candidate) : candidate)),
  };
  const links = pieceParts.flatMap((candidate) => (candidate.mirror !== undefined && !ids.has(candidate.mirror) ? [{ piece: candidate.id, rest: candidate.mirror }] : []));
  return { rest: out.rocket, loose: out.loose, piece: normalised(pieceBlueprint), at, links, order: rocket.parts.map((candidate) => candidate.id), shift: out.shift };
}

/** Deletes a part, leaving what it held as loose pieces (nothing else moves). Null for the root. */
export function deletePart(rocket: Blueprint, catalog: Catalog, id: string): Retreed | null {
  const part = rocket.parts.find((candidate) => candidate.id === id);
  if (!part || part.attachedTo === null) return null;
  // Instruments inside a deleted part go with it.
  return retree({ ...rocket, parts: rocket.parts.filter((candidate) => candidate.id !== id && !(isOverlay(catalog, candidate) && candidate.attachedTo?.instanceId === id)) }, catalog, rootOf(rocket).id);
}

/** A retree that may have chosen a new root: `shift` is where that root was in the frame the parts came in (0, 0 when it stayed). */
export type Rerooted = Retreed & { readonly shift: { readonly x: number; readonly y: number } };

/**
 * Works out the tree of what is left of a rocket whose root may be gone (2026-12-05: the root is no longer special in the
 * builder). The old root keeps the rocket when it is still there; otherwise the biggest group that is left becomes the rocket
 * (a group with a command part wins a tie), rooted at its command part if it has one. Null when no part with a body is left.
 */
export function rerooted(rest: Blueprint, catalog: Catalog, oldRootId: string): Rerooted | null {
  const solid = rest.parts.filter((part) => !isOverlay(catalog, part));
  if (solid.length === 0) return null;
  if (solid.some((part) => part.id === oldRootId)) {
    const place = placedParts(rest).find((part) => part.id === oldRootId)!.place;
    return { ...retree(rest, catalog, oldRootId), shift: { x: place.x, y: place.y } };
  }
  const command = (part: PartInstance): boolean => catalog.parts[part.partId]?.command !== undefined;
  const candidates = [...solid.filter(command), ...solid.filter((part) => !command(part))];
  const covered = new Set<string>();
  let best: { result: Retreed; id: string } | null = null;
  for (const candidate of candidates) {
    if (covered.has(candidate.id)) continue;
    const result = retree(rest, catalog, candidate.id);
    for (const part of result.rocket.parts) covered.add(part.id);
    if (!best || result.rocket.parts.length > best.result.rocket.parts.length) best = { result, id: candidate.id };
  }
  const place = placedParts(rest).find((part) => part.id === best!.id)!.place;
  return { ...best!.result, shift: { x: place.x, y: place.y } };
}

/** Deletes parts, the root among them if asked (instruments inside them go too). Null when nothing with a body is left. */
export function removeParts(rocket: Blueprint, catalog: Catalog, ids: ReadonlySet<string>): Rerooted | null {
  const gone = new Set(ids);
  for (const part of rocket.parts) if (isOverlay(catalog, part) && part.attachedTo && gone.has(part.attachedTo.instanceId)) gone.add(part.id);
  return rerooted({ ...rocket, parts: rocket.parts.filter((part) => !gone.has(part.id)) }, catalog, rootOf(rocket).id);
}

/**
 * Moves parts of the rocket by (dx, dy) in one go (a drag of a box selection). Refused when they would overlap something; parts
 * that no longer reach the root are cut loose, and when every part moves the rocket simply moves (`shift` says by how much).
 */
export function moveParts(rocket: Blueprint, catalog: Catalog, ids: ReadonlySet<string>, dx: number, dy: number): ({ ok: true } & Rerooted) | { ok: false; reason: string } {
  const moving = new Set(ids);
  for (const part of rocket.parts) if (isOverlay(catalog, part) && part.attachedTo && moving.has(part.attachedTo.instanceId)) moving.add(part.id);
  if (rocket.parts.every((part) => moving.has(part.id))) return { ok: true, rocket, loose: [], shift: { x: dx, y: dy } };
  const shiftedRocket: Blueprint = {
    ...rocket,
    parts: placedParts(rocket).map((part) => (moving.has(part.id) ? { ...part, place: { ...part.place, x: part.place.x + dx, y: part.place.y + dy } } : part)),
  };
  const clash = overlapsOf(shiftedRocket, catalog);
  if (clash.length > 0) return { ok: false, reason: `${clash[0]} (parts cannot overlap)` };
  const result = rerooted(shiftedRocket, catalog, rootOf(rocket).id)!;
  return { ok: true, ...result };
}

/** The mirror image of a piece about the rocket's axis (root at x = 0), to place on the other side. */
export const twinOf = (piece: Blueprint): Blueprint => flipped(piece);

/** Links two lists of parts (as `mergePiece` returns them, in piece order) as mirror twins. */
export function pairTwins(rocket: Blueprint, first: readonly string[], second: readonly string[]): Blueprint {
  const twin = new Map<string, string>();
  first.forEach((id, index) => {
    twin.set(id, second[index]!);
    twin.set(second[index]!, id);
  });
  return { ...rocket, parts: rocket.parts.map((part) => (twin.has(part.id) ? { ...part, mirror: twin.get(part.id)! } : part)) };
}

/**
 * Turns or flips the part and what hangs beyond it about its own centre; when
 * that leaves it off the part it hung from, it is slid back so the faces meet
 * again (along the side it was on, else along the other axis).
 */
export function reorient(rocket: Blueprint, catalog: Catalog, id: string, how: 'turn' | 'turnBack' | 'flip'): Merged {
  // A beam or panel (2026-12-19) turns by `SPAN_TURN_RAD` about its middle, not by a quarter: its span turns and it stays on its host.
  const spanned = rocket.parts.find((part) => part.id === id);
  if (how !== 'flip' && spanned && catalog.parts[spanned.partId]?.beam && spanned.params?.strutDx !== undefined) {
    const angle = how === 'turn' ? SPAN_TURN_RAD : -SPAN_TURN_RAD;
    const x = spanned.params.strutDx;
    const y = spanned.params.strutDy ?? 0;
    const round = (value: number): number => Math.round(value * 1e6) / 1e6 + 0;
    const strutDx = round(x * Math.cos(angle) - y * Math.sin(angle));
    const strutDy = round(x * Math.sin(angle) + y * Math.cos(angle));
    const parts = rocket.parts.map((part) => (part.id === id ? { ...part, params: { ...part.params, strutDx, strutDy } } : part));
    return { ok: true, rocket: { ...rocket, parts }, loose: [], ids: [id] };
  }
  // The root turns the whole rocket about its centre (what hangs from it turns with it, as for any part).
  if (rootOf(rocket).id === id) {
    const whole = how === 'flip' ? flipped(rocket) : turned(rocket, how === 'turnBack');
    const turnedSide = whole.parts.find((part) => part.place && part.place.rot !== 0 && staysUpright(catalog.parts[part.partId]!));
    if (turnedSide) return { ok: false, reason: `"${catalog.parts[turnedSide.partId]!.name}" stays upright` };
    return { ok: true, rocket: whole, loose: [], ids: [id] };
  }
  const taken = lift(rocket, catalog, id);
  if (!taken) return { ok: false, reason: 'that part is not on the rocket' };
  if (taken.loose.length > 0) return { ok: false, reason: 'taking it off would cut other parts loose' };
  const piece = how === 'flip' ? flipped(taken.piece) : turned(taken.piece, how === 'turnBack');
  const first = mergePiece(taken.rest, piece, catalog, taken.at.x, taken.at.y, taken);
  if (first.ok) return first;
  const parentId = rocket.parts.find((part) => part.id === id)!.attachedTo!.instanceId;
  const parent = rectsOf(taken.rest, catalog).get(parentId);
  const mine = [...rectsOf(piece, catalog).values()];
  if (!parent || mine.length === 0) return first;
  const box = { x0: Math.min(...mine.map((r) => r.x0)), x1: Math.max(...mine.map((r) => r.x1)), y0: Math.min(...mine.map((r) => r.y0)), y1: Math.max(...mine.map((r) => r.y1)) };
  const from = rectsOf(rocket, catalog).get(id)!;
  const rightOf = (from.x0 + from.x1) / 2 > (parent.x0 + parent.x1) / 2;
  const above = (from.y0 + from.y1) / 2 > (parent.y0 + parent.y1) / 2;
  const slideX = rightOf ? parent.x1 - (taken.at.x + box.x0) : parent.x0 - (taken.at.x + box.x1);
  const slideY = above ? parent.y1 - (taken.at.y + box.y0) : parent.y0 - (taken.at.y + box.y1);
  for (const [dx, dy] of [[slideX, 0], [0, slideY]] as const) {
    const next = mergePiece(taken.rest, piece, catalog, taken.at.x + dx, taken.at.y + dy, taken);
    if (next.ok) return next;
  }
  return first;
}

/**
 * Resizes a tank (or the nose cone) on a placed rocket. A length change keeps
 * the end nearest the part it hangs from still and moves the other end,
 * carrying what hangs past it; a diameter change keeps the axis and carries
 * what hangs on its sides outward. Refused when the new size would overlap
 * something or is out of range (`Merged.reason` says so).
 */
export function resizePlaced(rocket: Blueprint, catalog: Catalog, id: string, size: { readonly lengthM?: number; readonly diameterM?: number }): Merged {
  const part = rocket.parts.find((candidate) => candidate.id === id) as Placed | undefined;
  if (!part) return { ok: false, reason: 'that part is not on the rocket' };
  const def = catalog.parts[part.partId]!;
  const range = def.tank ?? def.resize;
  if (!range) return { ok: false, reason: `"${def.name}" cannot be resized` };
  const before = sizePart(part, rocket, catalog);
  const lengthM = Math.min(range.maxLengthM, Math.max(range.minLengthM, size.lengthM ?? before.heightM));
  const diameterM = Math.min(range.maxDiameterM, Math.max(range.minDiameterM, size.diameterM ?? before.diameterM));
  const dLength = lengthM - before.heightM;
  const dDiameter = diameterM - before.diameterM;
  if (dLength === 0 && dDiameter === 0) return { ok: true, rocket, loose: [], ids: [id] };

  const placed = placedParts(rocket);
  const grow = growthOf(rocket, id);
  const up = partUp({ turns: (part.place.rot === 0 ? undefined : part.place.rot) as 1 | 2 | 3 | undefined });
  const axis = { x: -up.across, y: up.along };
  const across = { x: -axis.y, y: axis.x };
  const parent = part.attachedTo ? placed.find((candidate) => candidate.id === part.attachedTo!.instanceId) : undefined;
  // A tank hung from a part beside it keeps its face toward that part: a wider tank grows away from it.
  const beside = parent !== undefined && Math.abs((parent.place.x - part.place.x) * axis.x + (parent.place.y - part.place.y) * axis.y) < 0.05;
  const away = beside ? -Math.sign((parent!.place.x - part.place.x) * across.x + (parent!.place.y - part.place.y) * across.y) || 1 : 0;
  const shifts = new Map<string, { x: number; y: number }>([[id, { x: (grow.x * dLength) / 2 + across.x * away * (dDiameter / 2), y: (grow.y * dLength) / 2 + across.y * away * (dDiameter / 2) }]]);
  for (const child of placed.filter((candidate) => candidate.attachedTo?.instanceId === id)) {
    const rel = { x: child.place.x - part.place.x, y: child.place.y - part.place.y };
    const alongGrow = rel.x * grow.x + rel.y * grow.y;
    const side = rel.x * across.x + rel.y * across.y;
    // Centered on the axis: it moves with the tank. On a side face: the tank's move plus the change in radius, so the face toward a parent beside it stays put.
    const onSide = Math.abs(side) > before.diameterM / 2 - 0.02;
    const radial = onSide ? (dDiameter / 2) * (away + Math.sign(side)) : (dDiameter / 2) * away;
    let dx = across.x * radial;
    let dy = across.y * radial;
    if (alongGrow > before.heightM / 2 - 0.02) {
      dx += grow.x * dLength;
      dy += grow.y * dLength;
    }
    if (dx === 0 && dy === 0) continue;
    for (const moving of beyond(rocket, child.id)) shifts.set(moving, { x: dx, y: dy });
  }
  const resized: Blueprint = {
    ...rocket,
    parts: placed.map((candidate) => {
      const shift = shifts.get(candidate.id);
      const params = candidate.id === id ? { ...candidate.params, lengthM, diameterM } : candidate.params;
      const place = shift ? { ...candidate.place, x: candidate.place.x + shift.x, y: candidate.place.y + shift.y } : candidate.place;
      return { ...candidate, ...(params ? { params } : {}), place };
    }),
  };
  const clash = overlapsOf(resized, catalog);
  if (clash.length > 0) return { ok: false, reason: `${clash[0]} (parts cannot overlap)` };
  const result = retree(resized, catalog, rootOf(rocket).id);
  if (result.loose.length > 0) return { ok: false, reason: 'it would cut parts loose' };
  return { ok: true, rocket: result.rocket, loose: result.loose, ids: [id] };
}

/**
 * The way a tank grows when it is made longer, as a table direction: away
 * from the part it hangs from along its axis; for a tank hung from the side
 * (or the root), toward its tail. The builder's handle sits at that end.
 */
export function growthOf(rocket: Blueprint, id: string): { readonly x: number; readonly y: number } {
  const placed = placedParts(rocket);
  const part = placed.find((candidate) => candidate.id === id)!;
  const up = partUp({ turns: (part.place.rot === 0 ? undefined : part.place.rot) as 1 | 2 | 3 | undefined });
  const axis = { x: -up.across, y: up.along };
  const parent = part.attachedTo ? placed.find((candidate) => candidate.id === part.attachedTo!.instanceId) : undefined;
  const towardParent = parent ? (parent.place.x - part.place.x) * axis.x + (parent.place.y - part.place.y) * axis.y : 0;
  return towardParent < -0.05 ? axis : { x: -axis.x, y: -axis.y };
}
