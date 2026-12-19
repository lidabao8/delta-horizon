import { isSideways, type Assembly, type StackPart } from './assemble';
import { enclosedParts } from './fairing';

/**
 * How much drag an assembly makes, by the direction the air comes from. The
 * end-on values already include their drag coefficients (they are Cd·A); the
 * side value is a plain area, multiplied by the side drag coefficient from
 * the tuning file when it is used.
 */
export interface DragProfile {
  /** Cd·A flying nose-first (m²), legs not included. */
  readonly noseFirstM2: number;
  /** Cd·A flying tail-first (m²), legs not included. */
  readonly tailFirstM2: number;
  /** Area seen from the side: the sum of diameter × height over all parts (m²). */
  readonly sideAreaM2: number;
  /** The legs' own faces, nose-first and tail-first (m²): added only while they are deployed. */
  readonly legsNoseFirstM2: number;
  readonly legsTailFirstM2: number;
  /**
   * Silhouette area (diameter × length) of the parts lying on their side,
   * which meet air along the axis with their side faces: multiplied by the
   * side drag coefficient and added to both end-on values when used. Absent
   * when no part lies on its side.
   */
  readonly lyingAreaM2?: number;
}

const faceArea = (diameterM: number): number => (Math.PI / 4) * diameterM * diameterM;

/**
 * How far a beam or panel placed end to end reaches across the axis and along it (m): its drawn strip, a span `L` long and
 * `diameterM` wide, seen along each. Null for any other part.
 */
export function beamReach(part: StackPart): { acrossM: number; alongM: number } | null {
  if (!part.def.beam || !part.strutSpan) return null;
  const sx = Math.abs(part.strutSpan.x);
  const sy = Math.abs(part.strutSpan.y);
  const length = Math.hypot(sx, sy);
  if (!(length > 1e-9)) return null;
  const w = part.diameterM;
  return { acrossM: sx + (w * sy) / length, alongM: sy + (w * sx) / length };
}

/**
 * Cd·A for air arriving along the axis, meeting `parts` in the order given.
 * The first part presents its whole face. Each later part presents only the
 * ring that sticks out beyond everything ahead of it, so a wide stage under
 * a narrow one adds a shoulder of drag while a same-width stack adds none.
 * Each face uses the coefficient of the part it belongs to.
 */
function endOnDrag(parts: readonly StackPart[], coefficient: (part: StackPart) => number): number {
  let widestM = 0;
  let total = 0;
  for (const part of parts) {
    if (part.diameterM > widestM) {
      total += coefficient(part) * (faceArea(part.diameterM) - faceArea(widestM));
      widestM = part.diameterM;
    }
  }
  return total;
}

/** A column with the parts a fairing covers taken out and the fairing put in where the first of them was. */
function withFairings(column: readonly StackPart[], enclosed: ReadonlyMap<string, StackPart>): readonly StackPart[] {
  const first = column.findIndex((part) => enclosed.has(part.instanceId));
  if (first < 0) return column;
  const result: StackPart[] = [];
  const placed = new Set<StackPart>();
  column.forEach((part) => {
    const fairing = enclosed.get(part.instanceId);
    if (!fairing) result.push(part);
    else if (!placed.has(fairing)) {
      placed.add(fairing);
      result.push(fairing);
    }
  });
  return result;
}

const cache = new WeakMap<Assembly, DragProfile>();

/**
 * The drag profile of an assembly, from the shape of its parts. Each column
 * (the core, then each side column) is walked as a stack; columns do not
 * shadow each other, so their values add. Each side part adds its own face.
 * A single stack has one column and nothing else. Cached per assembly.
 */
export function dragProfile(assembly: Assembly): DragProfile {
  let profile = cache.get(assembly);
  if (!profile) {
    const top = (part: StackPart) => part.def.drag.topCd;
    const bottom = (part: StackPart) => part.def.drag.bottomCd;
    let noseFirstM2 = 0;
    let tailFirstM2 = 0;
    let lyingAreaM2 = 0;
    // Parts a fairing covers show the air the fairing's own face instead (Milestone 10); with no fairing, `columns` is the assembly's own.
    const enclosed = enclosedParts(assembly);
    const columns = enclosed.size === 0 ? assembly.columns : assembly.columns.map((column) => withFairings(column, enclosed));
    for (const column of columns) {
      // A part lying on its side is a column of its own, and shows its whole silhouette to air along the axis.
      if (isSideways(column[0]!)) {
        lyingAreaM2 += column[0]!.diameterM * column[0]!.heightM;
        continue;
      }
      // A turned column (a docked partner the other way up) meets the air with its bottom faces first going nose-first.
      if (column[0]?.reversed) {
        noseFirstM2 += endOnDrag([...column].reverse(), bottom);
        tailFirstM2 += endOnDrag(column, top);
        continue;
      }
      noseFirstM2 += endOnDrag(column, top);
      tailFirstM2 += endOnDrag([...column].reverse(), bottom);
    }
    let legsNoseFirstM2 = 0;
    let legsTailFirstM2 = 0;
    for (const part of assembly.sideParts) {
      // A side part turned a quarter (2026-12-04) shows its whole side to air along the axis, as a lying tank does.
      if (isSideways(part) && !part.def.leg) {
        lyingAreaM2 += part.diameterM * part.heightM;
        continue;
      }
      const nose = (part.reversed ? bottom(part) : top(part)) * faceArea(part.diameterM);
      const tail = (part.reversed ? top(part) : bottom(part)) * faceArea(part.diameterM);
      if (part.def.leg) {
        legsNoseFirstM2 += nose;
        legsTailFirstM2 += tail;
      } else {
        noseFirstM2 += nose;
        tailFirstM2 += tail;
      }
    }
    // Beams and panels (2026-12-19, the user: "make them contribute to drag"): each is a strip as deep as it is wide, so air along
    // the axis meets its width times how far it reaches across, and air from the side its width times how far it reaches along.
    // Drawn behind the other parts, they add to the drag of what they cover; they do not smooth a step between widths.
    let beamSideM2 = 0;
    for (const part of assembly.overlays ?? []) {
      const reach = beamReach(part);
      if (!reach) continue;
      noseFirstM2 += top(part) * part.diameterM * reach.acrossM;
      tailFirstM2 += bottom(part) * part.diameterM * reach.acrossM;
      beamSideM2 += part.diameterM * reach.alongM;
    }
    profile = {
      noseFirstM2,
      tailFirstM2,
      // Air across the axis meets a part lying on its side with its round end.
      sideAreaM2:
        (enclosed.size === 0
          ? assembly.allParts.reduce((sum, part) => sum + (isSideways(part) ? faceArea(part.diameterM) : part.diameterM * part.heightM), 0)
          : assembly.allParts.reduce((sum, part) => sum + (enclosed.has(part.instanceId) ? 0 : isSideways(part) ? faceArea(part.diameterM) : part.diameterM * part.heightM), 0) +
            [...new Set(enclosed.values())].reduce((sum, fairing) => sum + fairing.diameterM * fairing.heightM, 0)) + beamSideM2,
      legsNoseFirstM2,
      legsTailFirstM2,
      ...(lyingAreaM2 > 0 ? { lyingAreaM2 } : {}),
    };
    cache.set(assembly, profile);
  }
  return profile;
}
