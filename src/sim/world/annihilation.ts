import { blastRadiusM } from '../math/antimatter';
import { G0_MS2 } from '../constants';
import { getBody } from '../bodies/system';
import { longitudeAt } from '../bodies/rotation';
import type { Vec2 } from '../math/vec2';
import { isTrap, type Assembly } from '../vessel/assemble';
import { vesselAssembly } from '../vessel/merged';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { DOCK_SEPARATOR, type VesselState } from './state';

/**
 * Antimatter traps failing (Milestone A, step A3). A Penning trap holds its
 * antimatter only while it has power and is not shaken past its load limit;
 * a trap that loses power, is loaded too hard or is destroyed with its vessel
 * lets its antimatter touch the walls. The blast reaches
 * `blastRadiusPerCbrtKgM × ∛kg`, at most `blastMaxRadiusM`: it destroys the
 * vessel that held the trap (docked partners too) and every other vessel or
 * piece of debris around the same body whose center is within that reach, and
 * any filled trap on those fails as well (the chain). A trap holding nothing
 * never fails. The blast is centered on the vessel that held the trap: every
 * reach that matters (1 µg already reaches 10 m) is larger than the vessel.
 */

/** One trap that failed this step, where it was. */
export interface TrapFailure {
  readonly vesselId: string;
  readonly vesselName: string;
  readonly partId: string;
  readonly partName: string;
  readonly kg: number;
  readonly bodyId: string;
  /** Where the trap was, relative to its body. */
  readonly r: Vec2;
  readonly cause: 'power' | 'load' | 'destroyed';
}

/** A filled trap on a vessel (merged part id). */
export interface HeldTrap {
  readonly partId: string;
  readonly partName: string;
  readonly kg: number;
  readonly powerW: number;
  readonly maxLoadG: number;
}

/** Whether any part of the vessel (docked partners included) is a trap; a cheap check by catalog id. */
export function carriesTraps(vessel: VesselState, sim: Pick<SimContext, 'catalog'>): boolean {
  const parts = sim.catalog.parts;
  const has = (blueprint: VesselState['blueprint']): boolean => blueprint.parts.some((part) => parts[part.partId]?.tank?.trap !== undefined);
  return has(vessel.blueprint) || vessel.docked.some((dock) => has(dock.partner.blueprint));
}

/** The vessel's traps that hold antimatter now. */
export function heldTraps(vessel: VesselState, assembly: Assembly): HeldTrap[] {
  const held: HeldTrap[] = [];
  for (const part of assembly.allParts) {
    const trap = part.def.tank?.trap;
    if (!trap || !isTrap(part)) continue;
    const kg = vessel.propellant[part.instanceId] ?? 0;
    if (kg > 0) held.push({ partId: part.instanceId, partName: part.def.name, kg, powerW: trap.powerW, maxLoadG: trap.maxLoadG });
  }
  return held;
}

/** What the vessel's filled traps draw from its batteries (W). */
export const trapDrawW = (vessel: VesselState, assembly: Assembly): number => heldTraps(vessel, assembly).reduce((sum, trap) => sum + trap.powerW, 0);

/** Whether one of `pieces` holds the part `partId` (a merged id), as in the step's own check for a broken part. */
const holds = (pieces: readonly VesselState[], partId: string): boolean =>
  pieces.some((piece) => piece.blueprint.parts.some((part) => part.id === partId || partId.endsWith(`${DOCK_SEPARATOR}${part.id}`)));

/**
 * The traps of `before` that no surviving piece holds after the step: they
 * went with a destroyed vessel or a lost part. `heldBefore` is `before`'s
 * filled traps.
 */
export function lostTraps(before: VesselState, heldBefore: readonly HeldTrap[], survivors: readonly VesselState[], timeS: number, sim: SimContext): TrapFailure[] {
  const gone = heldBefore.filter((trap) => !holds(survivors, trap.partId));
  if (gone.length === 0) return [];
  const { r } = vesselKinematics(before, timeS, sim);
  return gone.map((trap) => failure(before, trap, r, 'destroyed'));
}

/** Every filled trap of a vessel failing at once, for one reason. */
export function allTrapsFail(vessel: VesselState, cause: TrapFailure['cause'], timeS: number, sim: SimContext): TrapFailure[] {
  const held = heldTraps(vessel, vesselAssembly(vessel, sim.catalog));
  if (held.length === 0) return [];
  const { r } = vesselKinematics(vessel, timeS, sim);
  return held.map((trap) => failure(vessel, trap, r, cause));
}

const failure = (vessel: VesselState, trap: HeldTrap, r: Vec2, cause: TrapFailure['cause']): TrapFailure => ({
  vesselId: vessel.id,
  vesselName: vessel.name,
  partId: trap.partId,
  partName: trap.partName,
  kg: trap.kg,
  bodyId: vessel.bodyId,
  r,
  cause,
});

/**
 * The load a vessel's parts felt over one step (in g): its change of velocity
 * less what gravity alone would have done. Only a vessel flying in physics
 * around the same body before and after is measured (a pinned or landed vessel
 * feels the ground, which the step does not track as a load; a decoupler's
 * kick is given before the step and is not counted).
 */
export function stepLoadG(before: VesselState, after: VesselState, dtS: number, sim: SimContext): number {
  if (before.motion.kind !== 'physics' || after.motion.kind !== 'physics' || before.bodyId !== after.bodyId) return 0;
  const body = getBody(sim.bodies, before.bodyId);
  const r0 = before.motion.r;
  const r1 = after.motion.r;
  const mid = { x: (r0.x + r1.x) / 2, y: (r0.y + r1.y) / 2 };
  const d = Math.hypot(mid.x, mid.y);
  const g = d > 0 ? body.mu / (d * d * d) : 0;
  const ax = (after.motion.v.x - before.motion.v.x) / dtS + g * mid.x;
  const ay = (after.motion.v.y - before.motion.v.y) / dtS + g * mid.y;
  return Math.hypot(ax, ay) / G0_MS2;
}

/** The traps of `after` loaded past their limit over the step from `before`. */
export function overloadedTraps(before: VesselState, after: VesselState, dtS: number, timeS: number, sim: SimContext): TrapFailure[] {
  const held = heldTraps(after, vesselAssembly(after, sim.catalog));
  if (held.length === 0) return [];
  const loadG = stepLoadG(before, after, dtS, sim);
  const over = held.filter((trap) => loadG > trap.maxLoadG);
  if (over.length === 0) return [];
  const { r } = vesselKinematics(after, timeS, sim);
  return over.map((trap) => failure(after, trap, r, 'load'));
}

/**
 * Sets off every failure in `failures` (and the ones they cause), removing
 * the vessels the blasts destroy from `vessels`. Emits a `trapFailed` event
 * for each trap and a `destroyed` event (cause `antimatter`) for each vessel
 * still there when its blast came. Mutates `vessels` and `events`; returns
 * the flown vessel's id (null once it is destroyed).
 */
export function annihilate(
  vessels: VesselState[],
  activeVesselId: string | null,
  failures: readonly TrapFailure[],
  timeS: number,
  sim: SimContext,
  events: SimEvent[],
): string | null {
  const tuning = sim.catalog.tuning.antimatter;
  if (failures.length === 0 || !tuning) return activeVesselId;
  let active = activeVesselId;
  const queue = [...failures];
  const done = new Set<string>();
  const destroy = (index: number, at: Vec2): void => {
    const vessel = vessels[index]!;
    const body = getBody(sim.bodies, vessel.bodyId);
    events.push({
      type: 'destroyed',
      timeS,
      vesselId: vessel.id,
      vesselName: vessel.name,
      isDebris: vessel.id !== active && vessel.isDebris,
      bodyId: body.id,
      longitudeRad: longitudeAt(body, at, timeS),
      cause: 'antimatter',
      descentSpeedMS: 0,
      horizontalSpeedMS: 0,
      tiltRad: 0,
    });
    if (vessel.id === active) active = null;
    // Its own filled traps go off too.
    for (const next of allTrapsFail(vessel, 'destroyed', timeS, sim)) queue.push(next);
    vessels.splice(index, 1);
  };
  while (queue.length > 0) {
    const trap = queue.shift()!;
    const key = `${trap.vesselId}${DOCK_SEPARATOR}${trap.partId}`;
    if (done.has(key)) continue;
    done.add(key);
    const radiusM = blastRadiusM(trap.kg, tuning);
    events.push({ type: 'trapFailed', timeS, vesselId: trap.vesselId, vesselName: trap.vesselName, partId: trap.partId, partName: trap.partName, kg: trap.kg, radiusM, cause: trap.cause, bodyId: trap.bodyId, r: trap.r });
    // The vessel that held it, if it is still here.
    const own = vessels.findIndex((vessel) => vessel.id === trap.vesselId);
    if (own >= 0) destroy(own, trap.r);
    // Everything else around the same body within reach.
    for (let index = vessels.length - 1; index >= 0; index -= 1) {
      const vessel = vessels[index]!;
      if (vessel.bodyId !== trap.bodyId) continue;
      const { r } = vesselKinematics(vessel, timeS, sim);
      if (Math.hypot(r.x - trap.r.x, r.y - trap.r.y) > radiusM) continue;
      // Walking down, a splice moves only entries already passed.
      destroy(index, r);
    }
  }
  return active;
}
