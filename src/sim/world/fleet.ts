import { isTargetMode } from '../flight/sas';
import { withoutProgram } from './burnProgram';
import { inAtmosphere } from '../bodies/atmosphere';
import { longitudeAt } from '../bodies/rotation';
import { getBody } from '../bodies/system';
import { angleDelta } from '../math/angles';
import { thrusting } from './advanceVessel';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { toPhysics, toRails } from './rails';
import { NO_TRANSLATE, activeVessel, findVessel, type VesselState, type WorldState } from './state';
import { payRecovery } from '../career/update';

/** Why the active vessel cannot be left on its own right now. */
export type StayReason = 'thrusting' | 'atmosphere' | 'falling';

/**
 * Whether the player may leave the active vessel (to switch to another, or
 * to go back to the space centre). It must be landed, or coasting above any
 * atmosphere with its engine off. Returns the reason if not, or null if so.
 */
export function leaveBlocker(world: WorldState, sim: SimContext): StayReason | null {
  const vessel = activeVessel(world);
  if (!vessel || vessel.motion.kind !== 'physics') return null;
  if (thrusting(vessel, sim)) return 'thrusting';
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r } = vessel.motion;
  if (inAtmosphere(body, Math.hypot(r.x, r.y) - body.radiusM)) return 'atmosphere';
  return null;
}

export interface FleetResult {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

/**
 * Sets a vessel down as unattended: engine shut off, on rails if it is
 * flying. A vessel that is not flown has no target, so SAS pointing at one
 * becomes Hold (it holds where it points when it comes back into physics).
 */
function unattended(vessel: VesselState, timeS: number): VesselState {
  // Hold where it points now (a landed vessel never passes through `toPhysics`, which would set it).
  const held = isTargetMode(vessel.sasMode) ? { sasMode: 'hold' as const, sasHoldAngleRad: vessel.angleRad } : {};
  // A burn program runs only on the flown vessel (2026-12-05): it ends when the vessel is left.
  return toRails(withoutProgram({ ...vessel, throttle: 0, steer: 0, translate: NO_TRANSLATE, ...held }), timeS);
}

/**
 * Leaves the active vessel, so that no vessel is being flown. Flying vessels
 * go on rails; debris still inside an atmosphere is removed. Refused (the
 * world is returned unchanged) while `leaveBlocker` gives a reason.
 */
export function leaveFlight(world: WorldState, sim: SimContext): FleetResult {
  if (leaveBlocker(world, sim)) return { world, events: [] };
  const events: SimEvent[] = [];
  const vessels: VesselState[] = [];
  for (const vessel of world.vessels) {
    if (vessel.motion.kind === 'physics') {
      const body = getBody(sim.bodies, vessel.bodyId);
      const { r } = vessel.motion;
      if (inAtmosphere(body, Math.hypot(r.x, r.y) - body.radiusM)) {
        // Only debris can be here: the active vessel was checked above.
        events.push({ type: 'debrisRemoved', timeS: world.timeS, vesselId: vessel.id });
        continue;
      }
    }
    vessels.push(unattended(vessel, world.timeS));
  }
  return { world: { ...world, vessels, activeVesselId: null, warpIndex: 0, warpTarget: null, target: null }, events };
}

/**
 * Makes another vessel the active one. The vessel being left goes on rails
 * (the next physics step brings it back if it is within range); the new one
 * comes off rails. Neither vessel's position or velocity changes.
 */
export function switchVessel(world: WorldState, vesselId: string, sim: SimContext): FleetResult {
  const target = findVessel(world, vesselId);
  if (!target || target.isDebris || vesselId === world.activeVesselId) return { world, events: [] };
  const left = leaveFlight(world, sim);
  if (left.world === world && world.activeVesselId !== null) return { world, events: [] };
  return {
    world: {
      ...left.world,
      activeVesselId: vesselId,
      vessels: left.world.vessels.map((vessel) =>
        vessel.id === vesselId ? toPhysics(vessel, world.timeS, sim) : vessel,
      ),
    },
    events: [...left.events, { type: 'vesselSwitched', timeS: world.timeS, vesselId }],
  };
}

/** Whether a vessel can be recovered: it must be landed on the root body. */
export const canRecover = (vessel: VesselState, sim: SimContext): boolean =>
  vessel.motion.kind === 'landed' && vessel.bodyId === sim.bodies.homeId;

/** Removes a vessel from the world: recovered if it is landed at home, otherwise its flight is simply ended. */
export function removeVessel(world: WorldState, vesselId: string, sim: SimContext): FleetResult {
  const vessel = findVessel(world, vesselId);
  if (!vessel) return { world, events: [] };
  const recovered = canRecover(vessel, sim);
  // In a career, recovery pays back part of the cost and the science on board.
  const paid = recovered ? payRecovery(world, vessel, sim) : { world, events: [] };
  return {
    world: {
      ...paid.world,
      vessels: world.vessels.filter((other) => other.id !== vesselId),
      activeVesselId: world.activeVesselId === vesselId ? null : world.activeVesselId,
    },
    events: [
      {
        type: recovered ? 'vesselRecovered' : 'flightEnded',
        timeS: world.timeS,
        vesselId,
        vesselName: vessel.name,
      },
      ...paid.events,
    ],
  };
}

/**
 * The vessels the player could switch to from the active one: other
 * controllable vessels on the same body within the physics range, in a
 * stable order.
 */
export function vesselsInRange(world: WorldState, sim: SimContext): VesselState[] {
  const active = activeVessel(world);
  if (!active) return [];
  const here = vesselKinematics(active, world.timeS, sim).r;
  return world.vessels.filter((vessel) => {
    if (vessel.id === active.id || vessel.isDebris || vessel.bodyId !== active.bodyId) return false;
    const { r } = vesselKinematics(vessel, world.timeS, sim);
    return Math.hypot(r.x - here.x, r.y - here.y) <= sim.catalog.tuning.physicsRangeM;
  });
}

/** The vessel standing on a body's launch site, if there is one. */
export function vesselOnPad(world: WorldState, bodyId: string, sim: SimContext): VesselState | undefined {
  const body = getBody(sim.bodies, bodyId);
  if (!body.launchSite) return undefined;
  const site = body.launchSite.longitudeRad;
  return world.vessels.find((vessel) => {
    if (vessel.motion.kind !== 'landed' || vessel.bodyId !== bodyId) return false;
    // Within about 30 m of the pad along the ground.
    return Math.abs(angleDelta(site, vessel.motion.longitudeRad)) * body.radiusM < 30;
  });
}

/** Body-fixed longitude of a vessel, for telling where on the surface it is. */
export function vesselLongitude(vessel: VesselState, timeS: number, sim: SimContext): number {
  const body = getBody(sim.bodies, vessel.bodyId);
  return longitudeAt(body, vesselKinematics(vessel, timeS, sim).r, timeS);
}
