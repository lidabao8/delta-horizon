import type { Vec2 } from '../../sim/math/vec2';
import type { Assembly } from '../../sim/vessel/assemble';
import { drawnX } from '../flightView/vesselGraphic';

/** Which column: the core (null), or the side column held by this radial decoupler. */
export type ColumnKey = string | null;

/** Where a dragged part would go. */
export type DropTarget =
  /** Into a column at a gap (0 is above its top part), shown as a bar at height `y` across the column at `x`. */
  | { readonly kind: 'column'; readonly column: ColumnKey; readonly index: number; readonly x: number; readonly y: number; readonly halfWidth: number; /** The outer face of a free radial decoupler. */ readonly face?: true }
  /** A side part onto the side of a tank or capsule, `alongM` below its top; shown at (`x`, `y`). */
  | { readonly kind: 'side'; readonly parentId: string; readonly node: 'left' | 'right'; readonly alongM: number; readonly x: number; readonly y: number };

/** How far beyond a part's side a side part can be dropped onto it (m). */
export const SIDE_REACH_M = 1.2;
/** Side parts snap to this along their parent (m). */
export const SIDE_SNAP_M = 0.1;
/** A part's edge this close to a gap of a column (m) joins the column there. */
export const GAP_REACH_M = 0.6;
/** A part this close across (m, beyond the widest part of a column) may join it. */
export const COLUMN_REACH_ACROSS_M = 0.8;
/** A free radial decoupler's outer face takes a part whose centre is this close (m). */
export const FACE_REACH_M = 1;

/**
 * The column key of each of an assembly's columns: the core, then for a column
 * held by a radial decoupler the decoupler, and for one hanging from the side
 * of a tank or capsule (format 3) the part held.
 */
export function columnKeys(assembly: Assembly): ColumnKey[] {
  const byId = new Map(assembly.allParts.map((part) => [part.instanceId, part]));
  return assembly.columns.map((column, index) => {
    if (index === 0) return null;
    const held = column.find((part) => part.parentId !== null && byId.get(part.parentId)?.column !== index);
    const parent = held?.parentId ? byId.get(held.parentId) : undefined;
    if (!held) return null;
    return parent?.def.radialDecoupler ? parent.instanceId : held.instanceId;
  });
}

/** A main part being placed: its axis (drawing x) and the heights of its lower and upper faces, in drawing metres. */
export interface Probe {
  readonly x: number;
  readonly bottomY: number;
  readonly topY: number;
}

/**
 * Where a main part let go at `probe` would join the rocket: the gap of a
 * column that one of its faces is close to (the column must be within reach
 * across), or the outer face of a radial decoupler whose side column is still
 * empty. Null when the part is away from the rocket: it then stays where it is
 * let go.
 */
export function columnTargetAt(assembly: Assembly, probe: Probe): DropTarget | null {
  const keys = columnKeys(assembly);
  let best: DropTarget | null = null;
  let bestDistance = Infinity;
  const centreY = (probe.bottomY + probe.topY) / 2;
  assembly.columns.forEach((column, columnIndex) => {
    const x = drawnX(column[0]!);
    const halfWidth = Math.max(...column.map((part) => part.diameterM)) / 2 + 0.4;
    const lateral = Math.abs(probe.x - x);
    if (lateral > halfWidth - 0.4 + COLUMN_REACH_ACROSS_M) return;
    const bottom = column.at(-1)!.bottomM;
    const gaps: Extract<DropTarget, { kind: 'column' }>[] = column.map((part, index) => ({ kind: 'column', column: keys[columnIndex]!, index, x, y: part.bottomM + part.heightM, halfWidth }));
    gaps.push({ kind: 'column', column: keys[columnIndex]!, index: column.length, x, y: bottom, halfWidth });
    for (const gap of gaps) {
      const along = Math.min(Math.abs(gap.y - probe.bottomY), Math.abs(gap.y - probe.topY));
      if (along > GAP_REACH_M) continue;
      const distance = along + 0.3 * lateral + 0.01 * Math.abs(gap.y - centreY);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = gap;
      }
    }
  });
  const held = new Set(keys);
  for (const part of assembly.sideParts) {
    if (!part.def.radialDecoupler || held.has(part.instanceId)) continue;
    const outward = Math.sign(-drawnX(part)) || 1;
    const face: DropTarget = { kind: 'column', column: part.instanceId, index: 0, x: drawnX(part) - outward * 0.8, y: part.centreM, halfWidth: 0.6, face: true };
    const distance = Math.hypot(probe.x - face.x, centreY - face.y);
    // A face wins over a gap it is close to: it is the only place there.
    if (distance <= FACE_REACH_M && distance - 0.5 < bestDistance) {
      bestDistance = distance - 0.5;
      best = face;
    }
  }
  return best;
}

/**
 * Where a side part let go at `point` would go: beside a tank or the
 * capsule, at the point's height (in steps of `SIDE_SNAP_M`, or exactly when
 * `snap` is false). Null when the point is not beside one.
 */
export function sideTargetAt(assembly: Assembly, point: Vec2, snap = true): DropTarget | null {
  let best: DropTarget | null = null;
  let bestDistance = Infinity;
  for (const part of assembly.allParts) {
    if (!(part.def.tank || part.def.command)) continue;
    const top = part.bottomM + part.heightM;
    if (point.y < part.bottomM || point.y > top) continue;
    const fromAxis = point.x - drawnX(part);
    const beyond = Math.abs(fromAxis) - part.diameterM / 2;
    if (beyond < -part.diameterM / 4 || beyond > SIDE_REACH_M || beyond >= bestDistance) continue;
    bestDistance = beyond;
    const raw = top - point.y;
    const alongM = Math.min(part.heightM, Math.max(0, snap ? Math.round(raw / SIDE_SNAP_M) * SIDE_SNAP_M : raw));
    // Drawing −x is the sim's left.
    const node = fromAxis < 0 ? 'left' : 'right';
    best = { kind: 'side', parentId: part.instanceId, node, alongM, x: drawnX(part) + Math.sign(fromAxis || 1) * (part.diameterM / 2), y: top - alongM };
  }
  return best;
}

/**
 * Where a main part (of half width `halfWidthM`, its centre at `point`) let go
 * beside a tank or the capsule would hang from its side: its inner edge within
 * reach of the surface and its centre level with the parent. The part's centre
 * is the height held (`alongM`, in steps of `SIDE_SNAP_M` unless `snap` is
 * false). Null when it is not beside one, or sits over the parent's own width.
 */
export function surfaceTargetAt(assembly: Assembly, point: Vec2, halfWidthM: number, snap = true): DropTarget | null {
  let best: DropTarget | null = null;
  let bestGap = Infinity;
  for (const part of assembly.allParts) {
    if (!(part.def.tank || part.def.command)) continue;
    const top = part.bottomM + part.heightM;
    if (point.y < part.bottomM || point.y > top) continue;
    const fromAxis = point.x - drawnX(part);
    if (Math.abs(fromAxis) <= part.diameterM / 2) continue;
    const gap = Math.abs(fromAxis) - halfWidthM - part.diameterM / 2;
    if (gap < -0.3 || gap > 0.6 || gap >= bestGap) continue;
    bestGap = gap;
    const raw = top - point.y;
    const alongM = Math.min(part.heightM, Math.max(0, snap ? Math.round(raw / SIDE_SNAP_M) * SIDE_SNAP_M : raw));
    const node = fromAxis < 0 ? 'left' : 'right';
    best = { kind: 'side', parentId: part.instanceId, node, alongM, x: drawnX(part) + Math.sign(fromAxis) * (part.diameterM / 2), y: top - alongM };
  }
  return best;
}
