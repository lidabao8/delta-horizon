import { clamp } from '../math/angles';
import { assemble } from '../vessel/assemble';
import { nextStageAction } from '../vessel/staging';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { activeVessel, withVessel, type WorldState } from './state';

/**
 * Everything the player can tell the sim to do. Commands are the only way
 * input reaches the sim, and they apply to the active vessel at the start of
 * a step.
 */
export type Command =
  | { readonly type: 'setThrottle'; readonly value: number }
  | { readonly type: 'setSteer'; readonly value: number }
  | { readonly type: 'stage' };

export interface CommandResult {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

export function applyCommand(world: WorldState, command: Command, sim: SimContext): CommandResult {
  const vessel = activeVessel(world);
  if (!vessel) return { world, events: [] };

  switch (command.type) {
    case 'setThrottle':
      return { world: withVessel(world, { ...vessel, throttle: clamp(command.value, 0, 1) }), events: [] };

    case 'setSteer':
      return { world: withVessel(world, { ...vessel, steer: clamp(command.value, -1, 1) }), events: [] };

    case 'stage': {
      const action = nextStageAction(assemble(vessel.blueprint, sim.catalog), {
        engineIgnited: vessel.engineIgnited,
        parachuteStowed: true,
      });
      if (action?.kind === 'ignite') {
        return {
          world: withVessel(world, { ...vessel, engineIgnited: true }),
          events: [{ type: 'engineIgnited', timeS: world.timeS, vesselId: vessel.id, engineId: action.engineId }],
        };
      }
      // Decoupling and the parachute arrive in step 7.
      return { world, events: [] };
    }
  }
}
