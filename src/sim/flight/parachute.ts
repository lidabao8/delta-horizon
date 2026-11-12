import { clamp } from '../math/angles';
import type { Assembly } from '../vessel/assemble';

/** A vessel's parachute: packed, out, or torn away. */
export type ParachuteState =
  | { readonly status: 'stowed' }
  | { readonly status: 'deployed'; readonly deployedAtS: number }
  | { readonly status: 'destroyed' };

export const STOWED: ParachuteState = { status: 'stowed' };

/** Drag area (Cd·A) of every parachute on the vessel when fully open. */
export const fullParachuteAreaM2 = (assembly: Assembly): number =>
  assembly.parts.reduce((sum, part) => sum + (part.def.parachute?.deployedDragAreaM2 ?? 0), 0);

/** The fastest airspeed the vessel's parachutes survive, or Infinity if it has none. */
export const safeParachuteSpeedMS = (assembly: Assembly): number =>
  assembly.parts.reduce(
    (slowest, part) => Math.min(slowest, part.def.parachute?.maxSafeDeploySpeedMS ?? Infinity),
    Infinity,
  );

/** How far open the parachute is, 0–1. It opens steadily over `openingTimeS`. */
export function parachuteOpenFraction(state: ParachuteState, timeS: number, openingTimeS: number): number {
  if (state.status !== 'deployed') return 0;
  return clamp((timeS - state.deployedAtS) / openingTimeS, 0, 1);
}

/** The drag area the parachute adds right now (m²). */
export const parachuteDragAreaM2 = (
  assembly: Assembly,
  state: ParachuteState,
  timeS: number,
  openingTimeS: number,
): number => fullParachuteAreaM2(assembly) * parachuteOpenFraction(state, timeS, openingTimeS);
