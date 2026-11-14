import { sasRestAngle } from '../flight/attitude';
import type { SasMode, VelocityReference } from '../flight/sas';
import { clamp } from '../math/angles';
import { assemble } from '../vessel/assemble';
import { hasLegs, massProps } from '../vessel/massProps';
import type { PartDef } from '../data/partSchema';
import { nextStageToFire } from '../vessel/staging';
import { fireableEngines } from '../vessel/feed';
import { controlTorqueNm } from './advanceVessel';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { leaveFlight, removeVessel, switchVessel } from './fleet';
import { separateStage } from './separation';
import { isRailsWarp, setWarp } from './warp';
import { activeVessel, findVessel, withVessel, type VesselState, type WorldState } from './state';
import { research, upgradeLaunchpad } from '../career/launch';
import { allowed } from '../career/tech';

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
  | { readonly type: 'setWarp'; readonly index: number }
  /** Career: research a tech node, paying its science. Refused if it is not available or affordable. */
  | { readonly type: 'research'; readonly techId: string }
  /** Career: buy the next launchpad level. Refused if there is none or it is not affordable. */
  | { readonly type: 'upgradeLaunchpad' }
  /** Swings the landing legs out, or in. Refused while landed; nothing happens on a vessel without legs. */
  | { readonly type: 'toggleLegs' };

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
  if (command.type === 'research') return unchanged(research(world, command.techId, sim));
  if (command.type === 'upgradeLaunchpad') return unchanged(upgradeLaunchpad(world, sim));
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
      // A career only has the modes it has researched.
      if (!allowed(world.career, sim.catalog).sasModes.includes(command.mode)) return unchanged(world);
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
          controlTorqueNm(assembly, inertiaKgM2, sim.catalog.tuning) / inertiaKgM2,
        ),
      });
    }

    case 'setVelocityReference':
      return updated(world, { ...vessel, velocityReference: command.reference });

    case 'setNode':
      if (!allowed(world.career, sim.catalog).maneuverNodes) return unchanged(world);
      if (vessel.motion.kind === 'landed' || command.timeS <= world.timeS) return unchanged(world);
      return updated(world, {
        ...vessel,
        node: { timeS: command.timeS, progradeMS: command.progradeMS, radialMS: command.radialMS, remaining: null },
      });

    case 'removeNode':
      return vessel.node ? updated(world, { ...vessel, node: null }) : unchanged(world);

    case 'stage':
      return stage(world, vessel, sim);

    case 'toggleLegs': {
      if (!hasLegs(assemble(vessel.blueprint, sim.catalog))) return unchanged(world);
      if (vessel.motion.kind === 'landed') {
        return { world, events: [{ type: 'legsRefused', timeS: world.timeS, vesselId: vessel.id }] };
      }
      const deploying = !vessel.legs.deployed;
      return updated(world, { ...vessel, legs: { deployed: deploying, changedAtS: world.timeS } }, [
        { type: 'legsMoving', timeS: world.timeS, vesselId: vessel.id, deploying },
      ]);
    }
  }
  return unchanged(world);
}

/**
 * One press of the stage key fires the next stage stored on the parts: its
 * decouplers separate (all at the same instant), then the engines of that
 * stage left able to fire light, then its parachutes arm. Each gives one
 * event, in that order, however many parts take part.
 */
function stage(world: WorldState, vessel: VesselState, sim: SimContext): CommandResult {
  const firing = nextStageToFire(vessel.blueprint, vessel.nextStage);
  if (firing === null) return unchanged(world);
  const inStage = (partOf: (def: PartDef) => unknown) =>
    vessel.blueprint.parts.filter((part) => part.stage === firing && partOf(sim.catalog.parts[part.partId]!));

  let current = world;
  let kept: VesselState = { ...vessel, nextStage: firing + 1 };
  current = withVessel(current, kept);
  const events: SimEvent[] = [];

  const decouplers = inStage((def) => def.decoupler || def.radialDecoupler).map((part) => part.id);
  if (decouplers.length > 0) {
    const separation = separateStage(current, kept, decouplers, sim);
    current = separation.world;
    events.push(...separation.events);
    kept = findVessel(current, vessel.id)!;
  }

  const lit = fireableEngines(assemble(kept.blueprint, sim.catalog))
    .filter(({ part }) => part.stage === firing)
    .map(({ part }) => part.instanceId);
  if (lit.length > 0) {
    events.push({ type: 'engineIgnited', timeS: world.timeS, vesselId: vessel.id, engineId: lit[0]!, engineIds: lit });
  }

  // A parachute waits, and opens by itself when it is low, descending and slow enough (see advanceVessel).
  if (inStage((def) => def.parachute).length > 0 && kept.parachute.status === 'stowed') {
    kept = { ...kept, parachute: { status: 'armed' } };
    current = withVessel(current, kept);
    events.push({ type: 'parachuteArmed', timeS: world.timeS, vesselId: vessel.id });
  }
  return { world: current, events };
}
