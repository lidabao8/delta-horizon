import { inAtmosphere } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { FIXED_DT_S } from '../constants';
import { isTargetMode } from '../flight/sas';
import { advanceVessel } from './advanceVessel';
import { targetReadouts } from './target';
import { applyCommand, type Command } from './commands';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { toPhysics, toRails } from './rails';
import { changeBody, soiChangedEvent, soiTarget } from './soi';
import type { VesselState, WorldState } from './state';

export interface StepResult {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

/**
 * Advances the world by one fixed step. Commands apply first, then every
 * vessel moves, then the clock advances. The input world is not changed; a
 * new one is returned along with everything that happened. The warp level
 * is ignored: this is always exactly one step of physics.
 */
export function stepWorld(world: WorldState, commands: readonly Command[], sim: SimContext): StepResult {
  const events: SimEvent[] = [];
  let current = world;
  for (const command of commands) {
    const result = applyCommand(current, command, sim);
    current = result.world;
    events.push(...result.events);
  }
  const stepped = stepPhysics(current, sim);
  return { world: stepped.world, events: [...events, ...stepped.events] };
}

/** One fixed step of physics, with no commands. */
export function stepPhysics(current: WorldState, sim: SimContext): StepResult {
  const events: SimEvent[] = [];
  const vessels: VesselState[] = [];
  let activeVesselId = current.activeVesselId;
  for (const vessel of current.vessels) {
    // Only the flown vessel has a target, and only its target modes look for it.
    const aim = vessel.id === activeVesselId && isTargetMode(vessel.sasMode) ? (targetReadouts(current, sim)?.bearingRad ?? null) : null;
    const advanced = advanceVessel(vessel, current.timeS, FIXED_DT_S, sim, aim);
    events.push(...advanced.events);
    if (advanced.vessel) vessels.push(advanced.vessel);
    else if (vessel.id === activeVesselId) activeVesselId = null;
  }

  const timeS = current.timeS + FIXED_DT_S;
  // The first landing on each body away from home is announced once.
  let landedOn = current.landedOn;
  for (const event of [...events]) {
    if (event.type !== 'landed' || event.bodyId === sim.bodies.rootId || landedOn.includes(event.bodyId)) continue;
    if (vessels.find((vessel) => vessel.id === event.vesselId)?.isDebris !== false) continue;
    landedOn = [...landedOn, event.bodyId];
    events.push({ type: 'firstLanding', timeS: event.timeS, vesselId: event.vesselId, bodyId: event.bodyId });
  }
  // A vessel that has crossed a sphere-of-influence boundary changes body.
  for (let index = 0; index < vessels.length; index += 1) {
    const vessel = vessels[index]!;
    if (vessel.motion.kind !== 'physics') continue;
    const target = soiTarget(vessel, timeS, sim);
    if (target === null) continue;
    events.push(soiChangedEvent(vessel, target, timeS));
    vessels[index] = changeBody(vessel, target, timeS, sim);
  }

  return {
    world: { ...current, vessels: manageRange(vessels, activeVesselId, timeS, sim, events), activeVesselId, timeS, landedOn },
    events,
  };
}

/**
 * Only vessels near the active one are simulated with physics. Beyond the
 * physics range a flying vessel goes on rails if it is above any atmosphere;
 * inside one it would only fall and break up unseen, so it is removed
 * (debris) or reported lost. A vessel on rails comes back into physics when
 * it is in range again, and is lost if its orbit takes it into an
 * atmosphere or the ground.
 */
function manageRange(
  vessels: VesselState[],
  activeVesselId: string | null,
  timeS: number,
  sim: SimContext,
  events: SimEvent[],
): VesselState[] {
  const active = vessels.find((vessel) => vessel.id === activeVesselId);
  if (!active) {
    // Nobody is flying: everything is on rails or landed, and a vessel whose orbit dips into air or ground is lost.
    return vessels.filter((vessel) => {
      if (vessel.motion.kind !== 'rails') return true;
      const body = getBody(sim.bodies, vessel.bodyId);
      const { r } = vesselKinematics(vessel, timeS, sim);
      const altitudeM = Math.hypot(r.x, r.y) - body.radiusM;
      if (!inAtmosphere(body, altitudeM) && altitudeM > 0) return true;
      events.push(lostEvent(vessel, timeS, altitudeM > 0 ? 'atmosphere' : 'impact'));
      return false;
    });
  }
  const activeR = vesselKinematics(active, timeS, sim).r;
  const rangeM = sim.catalog.tuning.physicsRangeM;

  const kept: VesselState[] = [];
  for (const vessel of vessels) {
    if (vessel.id === activeVesselId || vessel.motion.kind === 'landed') {
      kept.push(vessel);
      continue;
    }
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r } = vesselKinematics(vessel, timeS, sim);
    const altitudeM = Math.hypot(r.x, r.y) - body.radiusM;
    const inRange = vessel.bodyId === active.bodyId && Math.hypot(r.x - activeR.x, r.y - activeR.y) <= rangeM;
    const inAir = inAtmosphere(body, altitudeM);

    if (vessel.motion.kind === 'physics') {
      if (inRange) kept.push(vessel);
      else if (!inAir) kept.push(toRails(vessel, timeS));
      else events.push(lostEvent(vessel, timeS, 'atmosphere'));
    } else if (inRange) {
      kept.push(toPhysics(vessel, timeS, sim));
    } else if (inAir || altitudeM <= 0) {
      events.push(lostEvent(vessel, timeS, inAir ? 'atmosphere' : 'impact'));
    } else {
      kept.push(vessel);
    }
  }
  return kept;
}

const lostEvent = (vessel: VesselState, timeS: number, cause: 'atmosphere' | 'impact'): SimEvent =>
  vessel.isDebris
    ? { type: 'debrisRemoved', timeS, vesselId: vessel.id }
    : { type: 'lostUnattended', timeS, vesselId: vessel.id, vesselName: vessel.name, bodyId: vessel.bodyId, cause };
