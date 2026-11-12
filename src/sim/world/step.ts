import { FIXED_DT_S } from '../constants';
import { advanceVessel } from './advanceVessel';
import { applyCommand, type Command } from './commands';
import type { SimContext } from './context';
import type { SimEvent } from './events';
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

  return {
    world: { ...current, vessels, activeVesselId, timeS: current.timeS + FIXED_DT_S },
    events,
  };
}
