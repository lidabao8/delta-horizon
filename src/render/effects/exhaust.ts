/**
 * The pure rules of the exhaust and RCS effects: how many particles there may be, how fast they are made, which RCS
 * nozzles fire for which command. No renderer here, so each rule can be tested with plain numbers.
 */

export type Quality = 'low' | 'medium' | 'high';

/**
 * The hard cap on live particles (exhaust and RCS together) at each graphics quality. Reduced flashing turns them all off.
 * Milestone LF raised it (the user set Milestone 6's 120 aside) for SFS-style smoke columns and launch clouds.
 */
export const PARTICLE_CAP: Readonly<Record<Quality, number>> = { low: 0, medium: 240, high: 600 };

export const particleCap = (quality: Quality, reducedFlashing: boolean): number => (reducedFlashing ? 0 : PARTICLE_CAP[quality]);

/** Smoke puffs per second from one engine at full output, at each quality. Few, large and soft. */
const SMOKE_RATE: Readonly<Record<Quality, number>> = { low: 0, medium: 14, high: 26 };

/**
 * Puffs per second for one engine: more with output, none in a vacuum (smoke needs air to hang in), and none for an
 * engine that is off. `pressureFraction` is 1 at the surface.
 */
export function smokeRatePerS(output: number, pressureFraction: number, quality: Quality): number {
  if (output <= 0 || pressureFraction < 0.02) return 0;
  return SMOKE_RATE[quality] * Math.min(1, output) * Math.min(1, Math.sqrt(pressureFraction) * 1.3);
}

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

/** Positions (metres below the nozzle) and sizes of the bright shock diamonds in a tight, strong plume; none in thin air. */
export function shockDiamonds(output: number, vacuum: number, nozzleWidthM: number, lengthM: number): { readonly y: number; readonly widthM: number }[] {
  if (output < 0.35 || vacuum > 0.5) return [];
  const count = Math.min(4, 2 + Math.floor(output * 2.5));
  const spacing = Math.max(nozzleWidthM * 1.05, lengthM / (count + 1.5));
  return Array.from({ length: count }, (_, i) => ({ y: spacing * (i + 0.7), widthM: nozzleWidthM * 0.5 * (1 - i / (count + 1)) }));
}

/** One nozzle of an RCS block, in the drawing's frame: which way its exhaust goes (−1, 0, 1 across; −1, 0, 1 along). */
export interface RcsNozzle {
  readonly end: 'top' | 'bottom' | 'outward';
  /** Exhaust direction in the drawing (x right, y toward the nose). */
  readonly dx: number;
  readonly dy: number;
}

/**
 * The nozzles of a block that fire for the keys held. `along` is +1 pushing toward the nose, `across` +1 pushing to the
 * vessel's left (the drawing's −x), `steer` +1 turning counter-clockwise. `outwardRight` is true when the block's
 * outward nozzle points to the drawing's +x. `aboveCentreOfMass` says which end of the vessel the block is on.
 */
export function firingNozzles(along: number, across: number, steer: number, outwardRight: boolean, aboveCentreOfMass: boolean): RcsNozzle[] {
  const fire: RcsNozzle[] = [];
  const outward = outwardRight ? 1 : -1;
  if (along > 0) fire.push({ end: 'bottom', dx: 0, dy: -1 });
  if (along < 0) fire.push({ end: 'top', dx: 0, dy: 1 });
  // Pushing left means exhaust to the right (+x), from a block whose outward nozzle points right.
  if (across > 0 && outwardRight) fire.push({ end: 'outward', dx: 1, dy: 0 });
  if (across < 0 && !outwardRight) fire.push({ end: 'outward', dx: -1, dy: 0 });
  // Turning counter-clockwise: exhaust to the right near the nose, to the left near the tail.
  if (steer !== 0 && Math.sign(steer) * (aboveCentreOfMass ? 1 : -1) * outward > 0 && !fire.some((n) => n.end === 'outward')) fire.push({ end: 'outward', dx: outward, dy: 0 });
  return fire;
}
