import { inAtmosphere } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { FIXED_DT_S } from '../constants';
import { advanceVessel } from './advanceVessel';
import { applyCommand, type Command } from './commands';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import type { VesselState, WorldState } from './state';

export interface StepResult {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

/**
 * Advances the world by one fixed step. Commands apply first, then every
 * vessel moves, then the clock advances. The input world is not changed; a
 * new one is returned along with everything that happened.
 */
export function stepWorld(world: WorldState, commands: readonly Command[], sim: SimContext): StepResult {
  const events: SimEvent[] = [];

  let current = world;
  for (const command of commands) {
    const result = applyCommand(current, command, sim);
    current = result.world;
    events.push(...result.events);
  }

  const vessels: VesselState[] = [];
  let activeVesselId = current.activeVesselId;
  for (const vessel of current.vessels) {
    const advanced = advanceVessel(vessel, current.timeS, FIXED_DT_S, sim);
    events.push(...advanced.events);
    if (advanced.vessel) vessels.push(advanced.vessel);
    else if (vessel.id === activeVesselId) activeVesselId = null;
  }

  const timeS = current.timeS + FIXED_DT_S;
  return {
    world: { ...current, vessels: dropFarDebris(vessels, activeVesselId, timeS, sim, events), activeVesselId, timeS },
    events,
  };
}

/**
 * Debris is only simulated near the active vessel. Once it is beyond the
 * physics range it is removed if it is inside an atmosphere, where it would
 * only fall and break up unseen. (Above the atmosphere it will go on rails;
 * until step 10 adds them, it stays in physics mode.)
 */
function dropFarDebris(
  vessels: VesselState[],
  activeVesselId: string | null,
  timeS: number,
  sim: SimContext,
  events: SimEvent[],
): VesselState[] {
  const active = vessels.find((vessel) => vessel.id === activeVesselId);
  if (!active) return vessels;
  const activeR = vesselKinematics(active, timeS, sim).r;
  const rangeM = sim.catalog.tuning.physicsRangeM;

  return vessels.filter((vessel) => {
    if (!vessel.isDebris || vessel.motion.kind !== 'physics' || vessel.bodyId !== active.bodyId) return true;
    const { r } = vessel.motion;
    if (Math.hypot(r.x - activeR.x, r.y - activeR.y) <= rangeM) return true;
    const body = getBody(sim.bodies, vessel.bodyId);
    if (!inAtmosphere(body, Math.hypot(r.x, r.y) - body.radiusM)) return true;
    events.push({ type: 'debrisRemoved', timeS, vesselId: vessel.id });
    return false;
  });
}
