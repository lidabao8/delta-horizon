import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { acrossSpanM, alongSpanM, type Assembly, type StackPart } from './assemble';

/** Parts may touch; they overlap only by more than this (m), which absorbs rounding. */
const TOLERANCE_M = 1e-6;

/** Axis-aligned outline of a part in assembly coordinates (along = y, across = x). */
export interface Bounds {
  readonly alongMin: number;
  readonly alongMax: number;
  readonly acrossMin: number;
  readonly acrossMax: number;
}

export type AttachFace = 'top' | 'bottom' | 'plusAcross' | 'minusAcross';

/** The part's current bounding rectangle. */
export function partBounds(part: StackPart): Bounds {
  const along = alongSpanM(part);
  const halfAcross = acrossSpanM(part) / 2;
  return {
    alongMin: part.bottomM,
    alongMax: part.bottomM + along,
    acrossMin: part.acrossM - halfAcross,
    acrossMax: part.acrossM + halfAcross,
  };
}

/** The target inflated diameter (m) of an inflatable tank, or null for any other part. */
export function inflatedDiameterM(part: StackPart): number | null {
  const inf = part.def.tank?.inflatable;
  if (!inf) return null;
  const raw = part.inflatedDiameterM ?? inf.defaultDiameterM;
  return Math.min(inf.maxDiameterM, Math.max(inf.minDiameterM, raw));
}

/** Which face of `part` its attached neighbor `other` sits against. */
export function neighborFace(part: StackPart, other: StackPart): AttachFace {
  const a = partBounds(part);
  const b = partBounds(other);
  const above = b.alongMin >= a.alongMax - TOLERANCE_M;
  const below = b.alongMax <= a.alongMin + TOLERANCE_M;
  const plusAcross = b.acrossMin >= a.acrossMax - TOLERANCE_M;
  const minusAcross = b.acrossMax <= a.acrossMin + TOLERANCE_M;
  if (above && !plusAcross && !minusAcross) return 'top';
  if (below && !plusAcross && !minusAcross) return 'bottom';
  if (plusAcross && !above && !below) return 'plusAcross';
  if (minusAcross && !above && !below) return 'minusAcross';
  const alongGap = Math.abs(other.centreM - part.centreM) - (alongSpanM(part) + alongSpanM(other)) / 2;
  const acrossGap = Math.abs(other.acrossM - part.acrossM) - (acrossSpanM(part) + acrossSpanM(other)) / 2;
  if (alongGap > acrossGap || (alongGap === acrossGap && part.column === other.column)) {
    return other.centreM >= part.centreM ? 'top' : 'bottom';
  }
  return other.acrossM >= part.acrossM ? 'plusAcross' : 'minusAcross';
}

/**
 * The bounding rectangle of a part once inflated. Non-inflatable parts keep their normal
 * bounds; an inflatable sphere stays anchored on its attachment face and expands outward
 * away from the rest of the vessel to its `inflatedDiameterM`.
 */
export function inflatedBounds(part: StackPart, assembly: Assembly): Bounds {
  const packed = partBounds(part);
  const size = inflatedDiameterM(part);
  if (size === null) return packed;

  let anchor: AttachFace | null = null;
  if (part.parentId !== null) {
    const parent = assembly.allParts.find((candidate) => candidate.instanceId === part.parentId);
    if (parent) anchor = neighborFace(part, parent);
  } else {
    const children = assembly.allParts.filter((candidate) => candidate.parentId === part.instanceId);
    const faces = new Set(children.map((child) => neighborFace(part, child)));
    if (faces.size === 1) anchor = [...faces][0]!;
  }

  if (anchor === 'bottom') {
    return { alongMin: packed.alongMin, alongMax: packed.alongMin + size, acrossMin: part.acrossM - size / 2, acrossMax: part.acrossM + size / 2 };
  }
  if (anchor === 'top') {
    return { alongMin: packed.alongMax - size, alongMax: packed.alongMax, acrossMin: part.acrossM - size / 2, acrossMax: part.acrossM + size / 2 };
  }
  if (anchor === 'minusAcross') {
    return { alongMin: part.centreM - size / 2, alongMax: part.centreM + size / 2, acrossMin: packed.acrossMin, acrossMax: packed.acrossMin + size };
  }
  if (anchor === 'plusAcross') {
    return { alongMin: part.centreM - size / 2, alongMax: part.centreM + size / 2, acrossMin: packed.acrossMax - size, acrossMax: packed.acrossMax };
  }
  return { alongMin: part.centreM - size / 2, alongMax: part.centreM + size / 2, acrossMin: part.acrossM - size / 2, acrossMax: part.acrossM + size / 2 };
}

/**
 * Inflatable spheres are allowed only at the end of a stack or mounted on the side:
 * nothing may be attached onto a non-root inflatable sphere, and a root inflatable
 * sphere may have attachments on at most one face.
 */
export function inflatablePlacementIssues(assembly: Assembly): string[] {
  const issues: string[] = [];
  for (const part of assembly.allParts) {
    if (!part.def.tank?.inflatable) continue;
    const children = assembly.allParts.filter((other) => other.parentId === part.instanceId);
    if (part.parentId !== null) {
      if (children.length > 0) {
        issues.push(`${part.def.name} (${part.instanceId}) must be at the end of a stack or mounted on the side.`);
      }
    } else if (children.length > 1) {
      const faces = new Set(children.map((child) => neighborFace(part, child)));
      if (faces.size > 1) {
        issues.push(`${part.def.name} (${part.instanceId}) must be at the end of a stack or mounted on the side.`);
      }
    }
  }
  return issues;
}

/**
 * Blueprint-level check for the builder: whether a new part may attach to `parentId` on `node`
 * without placing an inflatable sphere in the middle of a stack or mounting parts onto it.
 */
export function canAttachAroundInflatable(blueprint: Blueprint, catalog: Catalog, parentId: string, node: string): boolean {
  const parent = blueprint.parts.find((part) => part.id === parentId);
  if (!parent || !catalog.parts[parent.partId]?.tank?.inflatable) return true;
  if (parent.attachedTo !== null) return false;
  const existingNodes = new Set<string>(
    blueprint.parts.filter((part) => part.attachedTo?.instanceId === parentId).map((part) => part.attachedTo!.node),
  );
  return existingNodes.size === 0 || (existingNodes.size === 1 && existingNodes.has(node));
}
