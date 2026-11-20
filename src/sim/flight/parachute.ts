import { clamp } from '../math/angles';
import type { Assembly } from '../vessel/assemble';

/**
 * A vessel's parachute: packed, armed (waiting to open by itself), out, or
 * torn away.
 */
export type ParachuteState =
  | { readonly status: 'stowed' }
  | { readonly status: 'armed'; readonly drogueAtS?: number }
  | { readonly status: 'deployed'; readonly deployedAtS: number; readonly drogueAtS?: number }
  | { readonly status: 'destroyed' };

export const STOWED: ParachuteState = { status: 'stowed' };

/** Drag area (Cd·A) of every main parachute on the vessel when fully open (drogues are counted apart). */
export const fullParachuteAreaM2 = (assembly: Assembly): number =>
  assembly.allParts.reduce((sum, part) => sum + (part.def.parachute && !part.def.parachute.drogue ? part.def.parachute.deployedDragAreaM2 : 0), 0);

/** The fastest airspeed the vessel's main parachutes survive, or Infinity if it has none. */
export const safeParachuteSpeedMS = (assembly: Assembly): number =>
  assembly.allParts.reduce(
    (slowest, part) => Math.min(slowest, part.def.parachute && !part.def.parachute.drogue ? part.def.parachute.maxSafeDeploySpeedMS : Infinity),
    Infinity,
  );

/** Drag area of every drogue when open (m²), the fastest airspeed they open at (m/s) and the height they open below (m). */
export const drogueAreaM2 = (assembly: Assembly): number =>
  assembly.allParts.reduce((sum, part) => sum + (part.def.parachute?.drogue ? part.def.parachute.deployedDragAreaM2 : 0), 0);
export const drogueSafeSpeedMS = (assembly: Assembly): number =>
  assembly.allParts.reduce((slowest, part) => Math.min(slowest, part.def.parachute?.drogue ? part.def.parachute.maxSafeDeploySpeedMS : Infinity), Infinity);
export const drogueOpenBelowM = (assembly: Assembly): number =>
  assembly.allParts.reduce((highest, part) => (part.def.parachute?.drogue ? Math.max(highest, part.def.parachute.openBelowM ?? 0) : highest), 0);

/** Why an armed parachute has not opened yet. */
export type ParachuteWait = 'no air' | 'too high' | 'climbing' | 'too fast';

export interface ParachuteSituation {
  readonly densityKgM3: number;
  /** Height of the vessel's lowest point above the ground. */
  readonly heightM: number;
  /** Speed through the air, and vertical speed over the surface (positive up). */
  readonly airspeedMS: number;
  readonly verticalSpeedMS: number;
  readonly safeSpeedMS: number;
  /** The height an armed parachute opens below. */
  readonly openBelowM: number;
}

/**
 * Whether an armed parachute opens now: null if it does, otherwise the reason
 * it keeps waiting. It opens in air, below its opening height, on the way
 * down, and only once slow enough that it will hold.
 */
export function parachuteWait(situation: ParachuteSituation): ParachuteWait | null {
  if (situation.densityKgM3 <= 0) return 'no air';
  if (situation.heightM >= situation.openBelowM) return 'too high';
  if (situation.verticalSpeedMS >= 0) return 'climbing';
  if (situation.airspeedMS >= situation.safeSpeedMS) return 'too fast';
  return null;
}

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
): number => {
  const main = fullParachuteAreaM2(assembly) * parachuteOpenFraction(state, timeS, openingTimeS);
  // A drogue that has opened stays open (a vessel with none adds exactly nothing).
  if (state.status === 'destroyed' || state.status === 'stowed' || state.drogueAtS === undefined) return main;
  return main + drogueAreaM2(assembly) * clamp((timeS - state.drogueAtS) / openingTimeS, 0, 1);
};
