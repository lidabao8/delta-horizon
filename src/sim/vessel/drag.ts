import type { Assembly, StackPart } from './assemble';

/**
 * How much drag a stack makes, by the direction the air comes from. The two
 * end-on values already include their drag coefficients (they are Cd·A); the
 * side value is a plain area, multiplied by the side drag coefficient from
 * the tuning file when it is used.
 */
export interface DragProfile {
  /** Cd·A flying nose-first (m²). */
  readonly noseFirstM2: number;
  /** Cd·A flying tail-first (m²). */
  readonly tailFirstM2: number;
  /** Area seen from the side: the sum of diameter × height over the parts (m²). */
  readonly sideAreaM2: number;
}

const faceArea = (diameterM: number): number => (Math.PI / 4) * diameterM * diameterM;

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

const cache = new WeakMap<Assembly, DragProfile>();

/** The drag profile of a stack, from the shape of its parts. Cached per assembly. */
export function dragProfile(assembly: Assembly): DragProfile {
  let profile = cache.get(assembly);
  if (!profile) {
    const topFirst = assembly.parts;
    const bottomFirst = [...assembly.parts].reverse();
    profile = {
      noseFirstM2: endOnDrag(topFirst, (part) => part.def.drag.topCd),
      tailFirstM2: endOnDrag(bottomFirst, (part) => part.def.drag.bottomCd),
      sideAreaM2: assembly.parts.reduce((sum, part) => sum + part.diameterM * part.heightM, 0),
    };
    cache.set(assembly, profile);
  }
  return profile;
}
