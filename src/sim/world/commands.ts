import { airAt } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { sasRestAngle } from '../flight/attitude';
import { safeParachuteSpeedMS } from '../flight/parachute';
import type { SasMode, VelocityReference } from '../flight/sas';
import { clamp } from '../math/angles';
import { assemble } from '../vessel/assemble';
import { massProps } from '../vessel/massProps';
import { nextStageAction } from '../vessel/staging';
import { availableTorqueNm, referenceVelocity } from './advanceVessel';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { leaveFlight, removeVessel, switchVessel } from './fleet';
import { vesselKinematics } from './kinematics';
import { separateStage } from './separation';
import { isRailsWarp, setWarp } from './warp';
import { activeVessel, withVessel, type VesselState, type WorldState } from './state';

/**
 * Everything the player can tell the sim to do. Commands are the only way
 * input reaches the sim, and they apply to the active vessel at the start of
 * a step.
 */
export type Command =
  | { readonly type: 'setThrottle'; readonly value: number }
  | { readonly type: 'setSteer'; readonly value: number }
  | { readonly type: 'stage' }
  | { readonly type: 'setSasMode'; readonly mode: SasMode }
  | { readonly type: 'setVelocityReference'; readonly reference: VelocityReference }
  /** Places or changes the maneuver node. Any burn in progress starts again from the new plan. */
  | { readonly type: 'setNode'; readonly timeS: number; readonly progradeMS: number; readonly radialMS: number }
  | { readonly type: 'removeNode' }
  /** Makes another vessel the one being flown. Refused while the current one cannot be left. */
  | { readonly type: 'switchVessel'; readonly vesselId: string }
  /** Stops flying any vessel, as when going back to the space centre. */
  | { readonly type: 'leaveFlight' }
  /** Removes a vessel: recovers it if it is landed at home, otherwise ends its flight. */
  | { readonly type: 'removeVessel'; readonly vesselId: string }
  /** Chooses a warp level by its position in the list of levels (0 is normal speed). */
  | { readonly type: 'setWarp'; readonly index: number };

export interface CommandResult {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

const unchanged = (world: WorldState): CommandResult => ({ world, events: [] });
const updated = (world: WorldState, vessel: VesselState, events: readonly SimEvent[] = []): CommandResult => ({
  world: withVessel(world, vessel),
  events,
});

export function applyCommand(world: WorldState, command: Command, sim: SimContext): CommandResult {
  if (command.type === 'setWarp') return setWarp(world, command.index, sim);
  if (command.type === 'switchVessel' || command.type === 'leaveFlight' || command.type === 'removeVessel') {
    // These need every vessel in a definite place, so rails warp ends first.
    const base = isRailsWarp(world, sim.catalog.tuning) ? setWarp(world, 0, sim) : { world, events: [] };
    const result =
      command.type === 'switchVessel'
        ? switchVessel(base.world, command.vesselId, sim)
        : command.type === 'leaveFlight'
          ? leaveFlight(base.world, sim)
          : removeVessel(base.world, command.vesselId, sim);
    return { world: result.world, events: [...base.events, ...result.events] };
  }

  // Lighting an engine or staging needs physics, so either one ends rails warp first.
  const needsPhysics = command.type === 'stage' || (command.type === 'setThrottle' && command.value > 0);
  if (needsPhysics && isRailsWarp(world, sim.catalog.tuning)) {
    const dropped = setWarp(world, 0, sim);
    const result = applyCommand(dropped.world, command, sim);
    return { world: result.world, events: [...dropped.events, ...result.events] };
  }

  const vessel = activeVessel(world);
  if (!vessel) return unchanged(world);

  switch (command.type) {
    case 'setThrottle':
      return updated(world, { ...vessel, throttle: clamp(command.value, 0, 1) });

    case 'setSteer':
      return updated(world, { ...vessel, steer: clamp(command.value, -1, 1) });

    case 'setSasMode': {
      if (command.mode !== 'hold') return updated(world, { ...vessel, sasMode: command.mode });
      // Hold where the vessel will come to rest, not where it happens to point mid-turn.
      const assembly = assemble(vessel.blueprint, sim.catalog);
      const inertiaKgM2 = massProps(assembly, vessel.propellant).inertiaKgM2;
      return updated(world, {
        ...vessel,
        sasMode: 'hold',
        sasHoldAngleRad: sasRestAngle(
          vessel.angleRad,
          vessel.angularRateRadS,
          sim.catalog.tuning.sasNaturalFrequencyRadS,
          availableTorqueNm(assembly) / inertiaKgM2,
        ),
      });
    }

    case 'setVelocityReference':
      return updated(world, { ...vessel, velocityReference: command.reference });

    case 'setNode':
      if (vessel.motion.kind === 'landed' || command.timeS <= world.timeS) return unchanged(world);
      return updated(world, {
        ...vessel,
        node: { timeS: command.timeS, progradeMS: command.progradeMS, radialMS: command.radialMS, remaining: null },
      });

    case 'removeNode':
      return vessel.node ? updated(world, { ...vessel, node: null }) : unchanged(world);

    case 'stage':
      return stage(world, vessel, sim);
  }
  return unchanged(world);
}

function stage(world: WorldState, vessel: VesselState, sim: SimContext): CommandResult {
  const assembly = assemble(vessel.blueprint, sim.catalog);
  const action = nextStageAction(assembly, {
    engineIgnited: vessel.engineIgnited,
    parachuteStowed: vessel.parachute.status === 'stowed',
  });
  if (!action) return unchanged(world);

  switch (action.kind) {
    case 'ignite':
      return updated(world, { ...vessel, engineIgnited: true }, [
        { type: 'engineIgnited', timeS: world.timeS, vesselId: vessel.id, engineId: action.engineId },
      ]);

    case 'decouple':
      return separateStage(world, vessel, action.decouplerId, action.igniteEngineId, sim);

    case 'parachute': {
      // Opening it into air that is moving past too fast tears it off at once.
      const body = getBody(sim.bodies, vessel.bodyId);
      const { r, v } = vesselKinematics(vessel, world.timeS, sim);
      const inAir = airAt(body, Math.hypot(r.x, r.y) - body.radiusM).densityKgM3 > 0;
      const air = referenceVelocity(body, r, v, 'surface');
      const airspeedMS = Math.hypot(air.x, air.y);
      const safeSpeedMS = safeParachuteSpeedMS(assembly);
      if (inAir && airspeedMS > safeSpeedMS) {
        return updated(world, { ...vessel, parachute: { status: 'destroyed' } }, [
          { type: 'parachuteDestroyed', timeS: world.timeS, vesselId: vessel.id, airspeedMS, safeSpeedMS },
        ]);
      }
      return updated(world, { ...vessel, parachute: { status: 'deployed', deployedAtS: world.timeS } }, [
        { type: 'parachuteDeployed', timeS: world.timeS, vesselId: vessel.id },
      ]);
    }
  }
}
