import { getBody } from '../bodies/system';
import type { Tuning } from '../data/tuningSchema';
import { clockLagRate } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import type { SimContext } from './context';
import { railsStateAt } from './rails';
import type { VesselState, WorldState } from './state';

/**
 * The ship clock (Milestone R): every vessel keeps how far its own clock is
 * behind home time (`clockLagS`, absent = 0). It grows only while the vessel
 * moves faster than `relativity.thresholdFractionOfC` of c relative to its
 * parent body (user, 2026-12-14: every vessel, flown or not). Below that,
 * γ − 1 is under 5×10⁻⁵ and is not counted, so no vessel of today's game
 * ever gains a lag and nothing about it changes.
 *
 * Gravitational slowing (near Lantern and the Maw, Milestone T) would be added
 * in `lagRateAt`, the one place a vessel's clock rate is worked out.
 */

/** The speed above which motion and clocks are relativistic (m/s), or Infinity when the tuning has no relativity block. */
export const relativisticSpeedMS = (tuning: Tuning): number =>
  tuning.relativity ? tuning.relativity.thresholdFractionOfC * SPEED_OF_LIGHT_MS : Infinity;

/** Ship time (s) of a vessel at home time `homeTimeS`. */
export const shipTimeS = (vessel: Pick<VesselState, 'clockLagS'>, homeTimeS: number): number => homeTimeS - (vessel.clockLagS ?? 0);

/** dτ/dt minus one, negated: how fast a vessel's clock falls behind at `speedMS` (0 below the threshold). */
export function lagRateAt(speedMS: number, tuning: Tuning): number {
  if (!(speedMS >= relativisticSpeedMS(tuning))) return 0;
  return clockLagRate(speedMS);
}

/** A vessel's clock rate dτ/dt at `speedMS`: exactly 1 below the threshold. */
export const clockRateAt = (speedMS: number, tuning: Tuning): number => 1 - lagRateAt(speedMS, tuning);

/**
 * γ of a vessel moving above the threshold at home time `timeS` (relative to its body), or null below it, landed, or with no
 * relativity in the tuning. A vessel on rails is judged first by the fastest it can go on its orbit, so that a vessel of today's
 * game costs no orbit propagation.
 */
export function relativisticGamma(vessel: VesselState, timeS: number, sim: SimContext): number | null {
  const v = relativisticVelocity(vessel, timeS, sim);
  if (v === null) return null;
  const lag = lagRateAt(Math.hypot(v.x, v.y), sim.catalog.tuning);
  return lag > 0 ? 1 / (1 - lag) : null;
}

/**
 * A vessel's velocity relative to its body (m/s) when it moves above the threshold at home time `timeS`, or null below it, landed,
 * or with no relativity in the tuning. The flight view's sky (aberration and Doppler) reads it.
 */
export function relativisticVelocity(vessel: VesselState, timeS: number, sim: SimContext): { x: number; y: number } | null {
  const tuning = sim.catalog.tuning;
  if (!tuning.relativity || vessel.motion.kind === 'landed') return null;
  let v: { x: number; y: number };
  if (vessel.motion.kind === 'rails') {
    if (!(railsTopSpeedMS(vessel, sim) >= relativisticSpeedMS(tuning))) return null;
    v = railsStateAt(vessel, timeS, sim).v;
  } else {
    v = vessel.motion.v;
  }
  return lagRateAt(Math.hypot(v.x, v.y), tuning) > 0 ? v : null;
}

/**
 * The clock rate dτ/dt a vessel had over a stretch of `dtS` home seconds, from its lag before and after: 1 when it gained none
 * (every vessel below the threshold), so callers keep today's arithmetic exactly.
 */
export function spanClockRate(before: Pick<VesselState, 'clockLagS'>, after: Pick<VesselState, 'clockLagS'>, dtS: number): number {
  const gainS = (after.clockLagS ?? 0) - (before.clockLagS ?? 0);
  return gainS > 0 && dtS > 0 ? Math.max(0, 1 - gainS / dtS) : 1;
}

/** A vessel's clock rate at home time `timeS` from its speed now: 1 below the threshold. */
export function clockRateNow(vessel: VesselState, timeS: number, sim: SimContext): number {
  const gamma = relativisticGamma(vessel, timeS, sim);
  return gamma === null ? 1 : 1 / gamma;
}

/** The vessel with `gainS` more lag. A zero gain returns the vessel itself, so no field appears on today's vessels. */
export function withLagGain(vessel: VesselState, gainS: number): VesselState {
  if (!(gainS > 0)) return vessel;
  return { ...vessel, clockLagS: (vessel.clockLagS ?? 0) + gainS };
}

/**
 * The fastest a vessel on rails can move anywhere on its present orbit, from its
 * energy at the surface of its body (it cannot be lower on rails). Cheap: no
 * propagation. With no gravity (between the stars) it is simply its speed.
 */
function railsTopSpeedMS(vessel: VesselState, sim: SimContext): number {
  if (vessel.motion.kind !== 'rails') return 0;
  const { r0, v0 } = vessel.motion;
  const speed2 = v0.x * v0.x + v0.y * v0.y;
  const body = getBody(sim.bodies, vessel.bodyId);
  if (!(body.mu > 0)) return Math.sqrt(speed2);
  if (!(body.radiusM > 0)) return Infinity;
  const energy = speed2 / 2 - body.mu / Math.hypot(r0.x, r0.y);
  return Math.sqrt(Math.max(0, 2 * (energy + body.mu / body.radiusM)));
}

/**
 * Lag a vessel on rails gains between home times `fromS` and `toS`. A straight
 * coast (no gravity) is exact; on a Kepler arc the rate is averaged from the
 * speeds at the two ends (a tick is short against any arc fast enough to count).
 */
export function railsLagGainS(vessel: VesselState, fromS: number, toS: number, sim: SimContext): number {
  if (vessel.motion.kind !== 'rails' || !(toS > fromS)) return 0;
  const tuning = sim.catalog.tuning;
  const threshold = relativisticSpeedMS(tuning);
  if (!(railsTopSpeedMS(vessel, sim) >= threshold)) return 0;
  const body = getBody(sim.bodies, vessel.bodyId);
  if (!(body.mu > 0)) {
    const { v0 } = vessel.motion;
    return lagRateAt(Math.hypot(v0.x, v0.y), tuning) * (toS - fromS);
  }
  const start = railsStateAt(vessel, fromS, sim).v;
  const end = railsStateAt(vessel, toS, sim).v;
  return ((lagRateAt(Math.hypot(start.x, start.y), tuning) + lagRateAt(Math.hypot(end.x, end.y), tuning)) / 2) * (toS - fromS);
}

/**
 * Brings the clock of every vessel on rails up to the world's time, from
 * `fromS`. Vessels in physics gain their lag in their own steps. Returns the
 * world itself when no vessel gains anything (every vessel of today's game).
 */
export function advanceRailsClocks(world: WorldState, fromS: number, sim: SimContext): WorldState {
  if (!sim.catalog.tuning.relativity || !(world.timeS > fromS)) return world;
  let changed = false;
  const vessels = world.vessels.map((vessel) => {
    const gainS = railsLagGainS(vessel, fromS, world.timeS, sim);
    if (!(gainS > 0)) return vessel;
    changed = true;
    return withLagGain(vessel, gainS);
  });
  return changed ? { ...world, vessels } : world;
}

/**
 * A vessel made from another (a stage dropped, a piece split off, a partner
 * undocked) carries the clock of the vessel it came from: they were one ship.
 * Docking keeps the host's (its state is the merged vessel's own).
 */
export function inheritClock(from: Pick<VesselState, 'clockLagS'>, to: VesselState): VesselState {
  if (from.clockLagS === to.clockLagS) return to;
  if (from.clockLagS === undefined) {
    const { clockLagS: _lag, ...rest } = to;
    return rest;
  }
  return { ...to, clockLagS: from.clockLagS };
}
