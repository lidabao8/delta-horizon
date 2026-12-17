/**
 * The exhaust plume's size (moved here from `render/effects/exhaust.ts` on 2026-12-17, unchanged): the renderer draws it, and the
 * sim heats the parts it touches with the same shape (`plume.ts`), so a flame seen on a part heats that part.
 */

/** How the plume's shape depends on thrust and pressure: tight and long in thick air, wide, short and faint in vacuum. */
export interface PlumeShape {
  readonly lengthM: number;
  readonly bulgeM: number;
  /** Opacity of the outer flame, 0–1. */
  readonly outerAlpha: number;
}

export function plumeShape(output: number, vacuum: number, nozzleWidthM: number): PlumeShape {
  const w = nozzleWidthM;
  const out = Math.min(1, Math.max(0, output));
  return {
    // Milestone LF: SFS's long tapered flame. 2026-12-12 (the user: lower throttle, smaller exhaust): length, width and brightness all
    // follow the output closely, so a low throttle gives a short, slim, faint flame. Later the same day (the user: smaller still at low
    // throttle, and the rest scaled down to match): about a third the length at 10%, and three quarters of the old length at full.
    // Later still (the user: full throttle the same size as it used to be, only lower throttles smaller, shrinking faster as the
    // throttle drops): full output is Milestone LF's flame again (11.3 nozzle widths long, 1 wide); below it the size falls off
    // steeply (output^1.8 for length, output^1.2 for width): 12% of the old length at 10%, 41% at half.
    lengthM: w * (0.4 + 10.9 * out ** 1.8) * (1 + 0.5 * vacuum),
    bulgeM: w * (0.3 + 0.7 * out ** 1.2) * (1 + 1.4 * vacuum),
    outerAlpha: (0.5 - 0.2 * vacuum) * (0.55 + 0.45 * out),
  };
}
