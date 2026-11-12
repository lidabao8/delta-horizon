import { getBody } from '../bodies/system';
import { FIXED_DT_S } from '../constants';
import type { Tuning } from '../data/tuningSchema';
import { nextOrbitEvent } from '../orbit/events';
import { applyCommand, type Command } from './commands';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { groundClearanceM, railsBlocker, railsStateAt, toPhysics, toRails } from './rails';
import { activeVessel, type VesselState, type WorldState } from './state';
import { stepPhysics, type StepResult } from './step';

/** Every warp level in order: the physics levels, then the rails levels. */
export const warpLevels = (tuning: Tuning): number[] => [...tuning.physicsWarpLevels, ...tuning.railsWarpLevels];

/** How many times faster than real time the world is running. */
export const warpFactor = (world: WorldState, tuning: Tuning): number => warpLevels(tuning)[world.warpIndex] ?? 1;

/** True when the warp level is one of the rails levels. */
export const isRailsWarp = (world: WorldState, tuning: Tuning): boolean =>
  world.warpIndex >= tuning.physicsWarpLevels.length;

/**
 * Changes the warp level. Entering rails warp puts every flying vessel on
 * rails, and is refused while the active vessel is thrusting or inside an
 * atmosphere. Leaving it puts the active vessel back into physics.
 */
export function setWarp(world: WorldState, index: number, sim: SimContext): StepResult {
  const tuning = sim.catalog.tuning;
  const target = Math.min(warpLevels(tuning).length - 1, Math.max(0, Math.round(index)));
  const wasRails = isRailsWarp(world, tuning);
  const willBeRails = target >= tuning.physicsWarpLevels.length;
  const active = activeVessel(world);

  if (willBeRails && !wasRails) {
    const blocker = active ? railsBlocker(active, sim) : null;
    if (active && blocker) {
      // Go as fast as physics warp allows instead.
      return {
        world: { ...world, warpIndex: Math.min(target, tuning.physicsWarpLevels.length - 1) },
        events: [{ type: 'warpRefused', timeS: world.timeS, vesselId: active.id, reason: blocker }],
      };
    }
    // Vessels still inside an atmosphere cannot coast on rails; they are dealt with as lost.
    const events: SimEvent[] = [];
    const vessels: VesselState[] = [];
    for (const vessel of world.vessels) {
      if (vessel.motion.kind === 'physics' && railsBlocker({ ...vessel, throttle: 0 }, sim) === 'atmosphere') {
        events.push(lost(vessel, world.timeS, 'atmosphere'));
        continue;
      }
      vessels.push(toRails(vessel, world.timeS));
    }
    return { world: { ...world, vessels, warpIndex: target }, events };
  }

  if (!willBeRails && wasRails) {
    return {
      world: {
        ...world,
        warpIndex: target,
        vessels: world.vessels.map((vessel) =>
          vessel.id === world.activeVesselId ? toPhysics(vessel, world.timeS, sim) : vessel,
        ),
      },
      events: [],
    };
  }
  return { world: { ...world, warpIndex: target }, events: [] };
}

const lost = (vessel: VesselState, timeS: number, cause: 'atmosphere' | 'impact'): SimEvent =>
  vessel.isDebris
    ? { type: 'debrisRemoved', timeS, vesselId: vessel.id }
    : { type: 'lostUnattended', timeS, vesselId: vessel.id, vesselName: vessel.name, bodyId: vessel.bodyId, cause };

/**
 * One tick of rails warp: moves the clock forward by up to `spanS`, but
 * never past the next event of any vessel. An unattended vessel that reaches
 * an atmosphere or the ground is lost. The active vessel instead drops out
 * of warp: at the top of an atmosphere, or a little before it would hit the
 * ground.
 */
function railsTick(world: WorldState, spanS: number, sim: SimContext): StepResult {
  const tuning = sim.catalog.tuning;
  let endS = world.timeS + spanS;
  let stop: { vessel: VesselState; kind: 'atmosphereEntry' | 'impact'; active: boolean } | null = null;

  for (const vessel of world.vessels) {
    if (vessel.motion.kind !== 'rails') continue;
    const body = getBody(sim.bodies, vessel.bodyId);
    const event = nextOrbitEvent(railsStateAt(vessel, world.timeS, sim), body, groundClearanceM(vessel, sim));
    if (!event) continue;
    const active = vessel.id === world.activeVesselId;
    const lead = active && event.kind === 'impact' ? tuning.warpStopBeforeImpactS : 0;
    const atS = Math.max(world.timeS, world.timeS + event.inS - lead);
    if (atS <= endS) {
      endS = atS;
      stop = { vessel, kind: event.kind, active };
    }
  }

  let next: WorldState = { ...world, timeS: endS };
  const events: SimEvent[] = [];
  if (stop) {
    const cause = stop.kind === 'atmosphereEntry' ? 'atmosphere' : 'impact';
    if (stop.active) {
      const dropped = setWarp(next, 0, sim);
      next = dropped.world;
      events.push(...dropped.events, { type: 'warpStopped', timeS: endS, vesselId: stop.vessel.id, reason: cause });
    } else {
      const gone = stop.vessel.id;
      next = { ...next, vessels: next.vessels.filter((vessel) => vessel.id !== gone) };
      events.push(lost(stop.vessel, endS, cause));
    }
  }
  return { world: next, events };
}

/**
 * Advances the world by one tick of the main loop (1/60 s of real time).
 * Commands apply first. Then, in physics warp, that many fixed steps run; in
 * rails warp, the clock jumps ahead by the warp factor, stopping at events.
 */
export function tickWorld(world: WorldState, commands: readonly Command[], sim: SimContext): StepResult {
  const tuning = sim.catalog.tuning;
  const events: SimEvent[] = [];
  let current = world;
  for (const command of commands) {
    const result = applyCommand(current, command, sim);
    current = result.world;
    events.push(...result.events);
  }

  if (isRailsWarp(current, tuning)) {
    const result = railsTick(current, warpFactor(current, tuning) * FIXED_DT_S, sim);
    return { world: result.world, events: [...events, ...result.events] };
  }

  const steps = warpFactor(current, tuning);
  for (let i = 0; i < steps; i += 1) {
    const result = stepPhysics(current, sim);
    current = result.world;
    events.push(...result.events);
    if (!activeVessel(current)) break;
  }
  return { world: current, events };
}
