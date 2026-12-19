import { getBody } from '../bodies/system';
import { catchUpDust } from './dust';
import { markLitSails } from './laserLight';
import { pushBackgroundSails } from './backgroundSails';
import { FIXED_DT_S } from '../constants';
import type { Tuning } from '../data/tuningSchema';
import { findNextEvent, type OrbitEvent } from '../orbit/events';
import { applyCommand, type Command } from './commands';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { nodeInfo } from './maneuverInfo';
import { groundClearanceM, railsBlocker, railsStateAt, toPhysics, toRails } from './rails';
import { changeBody, soiChangedEvent } from './soi';
import { NO_TRANSLATE, activeVessel, findVessel, type VesselState, type WorldState } from './state';
import { burnNode } from './nodes';
import { stepPhysics, type StepResult } from './step';
import { updateCareer } from '../career/update';
import { stopsAtItsTime } from './warpTarget';
import { fastWarpBlocker, isFastPhysicsWarp, physicsIndexAtMost } from './fastWarp';
import { withLiveWorldTarget } from './target';
import { catchUpFuel } from './fuelUpkeep';
import { programBrakeAtS } from './burnProgram';
import { burnAdvanceFlown, burnSpanS, burnWarpBlocker, burnWarpMaxFactor } from './burnWarp';
import { catchUpCharge } from './charge';
import { catchUpAntimatter, trapPowerOutAtS } from './antimatterCatchUp';
import { catchUpLanded, landedHeatFailureInS } from './surfaceHeat';
import { catchUpPulsar, physicsPulsarFailureInS, pulsarHeatFailureInS } from './pulsarBeam';
import { capDeepWarp, topOfferedWarpIndex, topRailsIndex } from './deepWarp';
import { advanceRailsClocks, clockRateNow, relativisticGamma } from './shipClock';

/** Every warp level in order: the physics levels, then the rails levels, then the deep levels offered between the stars (Milestone N). */
export const warpLevels = (tuning: Tuning): number[] => [...tuning.physicsWarpLevels, ...tuning.railsWarpLevels, ...tuning.deepSpaceWarpLevels];

/** The index of the rails level "warp to" aims for (`warpToFactor`): the top level before the interplanetary one. */
export const warpToIndex = (tuning: Tuning): number => tuning.physicsWarpLevels.length + tuning.railsWarpLevels.indexOf(tuning.warpToFactor);

/** Milestone T: the most physics steps a tick takes near a compact body, however slow the crew's clock runs (10 s of home time). */
const COMPACT_MAX_STEPS = 600;

/** How many times faster than real time the world is running. */
export const warpFactor = (world: WorldState, tuning: Tuning): number => warpLevels(tuning)[world.warpIndex] ?? 1;

/**
 * Milestone R: γ of the flown vessel while it moves above the relativity threshold, else null. Warp then follows the crew's
 * clock: a level is a rate of ship time, and the tick covers γ times as much home time.
 */
export function crewGamma(world: WorldState, sim: SimContext): number | null {
  const flown = activeVessel(world);
  return flown ? relativisticGamma(flown, world.timeS, sim) : null;
}

/** True when the warp level is one of the rails levels. */
export const isRailsWarp = (world: WorldState, tuning: Tuning): boolean =>
  world.warpIndex >= tuning.physicsWarpLevels.length;

/**
 * Changes the warp level. Entering rails warp puts every flying vessel on
 * rails, and is refused while the active vessel is thrusting or inside an
 * atmosphere. Leaving it puts the active vessel back into physics.
 */
export function setWarp(given: WorldState, index: number, sim: SimContext): StepResult {
  const tuning = sim.catalog.tuning;
  // Milestone N: the deep levels only while the flown vessel is between the stars.
  const asked = Math.min(topOfferedWarpIndex(given, sim), Math.max(0, Math.round(index)));
  const active = activeVessel(given);
  const enginesIndex = physicsIndexAtMost(tuning, tuning.fastWarp.enginesUpToFactor);
  // Physics warp faster than engines may run is refused while they burn, the ground is close or the parachute is open.
  const fastBlocker = asked > enginesIndex && asked < tuning.physicsWarpLevels.length && active ? fastWarpBlocker(active, given.timeS, sim) : null;
  const target = fastBlocker ? enginesIndex : asked;
  const refusal: SimEvent[] = fastBlocker && active ? [{ type: 'warpRefused', timeS: given.timeS, vesselId: active.id, reason: fastBlocker }] : [];
  // Back to normal speed ends any "warp to".
  const world = target === 0 && given.warpTarget ? { ...given, warpTarget: null } : given;
  const wasRails = isRailsWarp(world, tuning);
  const willBeRails = target >= tuning.physicsWarpLevels.length;

  if (willBeRails && !wasRails) {
    const blocker = active ? railsBlocker(active, sim) : null;
    // Burn warp (Milestone F): a vessel burning only burn-warp engines in vacuum stays in physics, stepped by burn warp;
    // everything else goes on rails as usual.
    if (active && blocker === 'thrusting' && burnWarpBlocker(active, sim) === null) {
      return { world: { ...world, warpIndex: target, vessels: world.vessels.map((vessel) => (vessel.id === active.id ? vessel : toRails(vessel, world.timeS))) }, events: refusal };
    }
    if (active && blocker) {
      // Go as fast as physics warp allows instead: 4× while the engines burn or near the ground, the top level otherwise.
      const fallback = fastWarpBlocker(active, world.timeS, sim) ? enginesIndex : tuning.physicsWarpLevels.length - 1;
      return {
        world: { ...world, warpIndex: Math.min(target, fallback) },
        events: [{ type: 'warpRefused', timeS: world.timeS, vesselId: active.id, reason: blocker }],
      };
    }
    // Vessels still inside an atmosphere cannot coast on rails; they are dealt with as lost.
    const events: SimEvent[] = [];
    const vessels: VesselState[] = [];
    for (const vessel of world.vessels) {
      if (vessel.motion.kind === 'physics' && railsBlocker({ ...vessel, throttle: 0, steer: 0, translate: NO_TRANSLATE }, sim, vessel.id === given.activeVesselId) === 'atmosphere') {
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
      events: refusal,
    };
  }
  return { world: { ...world, warpIndex: target }, events: refusal };
}

/** The reason a drop from fast physics warp gives, for each thing that causes it. */
const DROP_REASON = { thrusting: 'engines', ground: 'ground', parachute: 'parachute' } as const;

/**
 * Drops fast physics warp to the drop level when the flown vessel may not
 * warp that fast any more (engines burning, ground close, parachute open),
 * with a `warpStopped` saying why. Keeps any "warp to" target. Null when
 * nothing needs to change.
 */
function dropFastWarp(world: WorldState, sim: SimContext): StepResult | null {
  const tuning = sim.catalog.tuning;
  if (!isFastPhysicsWarp(world, tuning)) return null;
  const vessel = activeVessel(world);
  const blocker = vessel ? fastWarpBlocker(vessel, world.timeS, sim) : null;
  if (!vessel || !blocker) return null;
  const index = physicsIndexAtMost(tuning, tuning.fastWarp.dropToFactor);
  return {
    world: { ...world, warpIndex: index },
    events: [{ type: 'warpStopped', timeS: world.timeS, vesselId: vessel.id, reason: DROP_REASON[blocker], toFactor: tuning.physicsWarpLevels[index]! }],
  };
}

/**
 * 2026-12-19 (interstellar plan check): back to 1× when the flown vessel, in physics warp round a pulsar, is within the usual margin
 * of losing a part to the beam. Null at 1×, away from a pulsar, and for every vessel of a world without one.
 */
function pulsarHeatStop(world: WorldState, sim: SimContext): StepResult | null {
  if (world.warpIndex === 0 || isRailsWarp(world, sim.catalog.tuning)) return null;
  const vessel = activeVessel(world);
  if (!vessel || vessel.motion.kind !== 'physics' || !getBody(sim.bodies, vessel.bodyId).compact?.pulsar) return null;
  const failsInS = physicsPulsarFailureInS(vessel, world.timeS, sim, world.rules.heatMultiplier);
  if (!(failsInS <= sim.catalog.tuning.warpStopBeforeEventS)) return null;
  const dropped = setWarp(world, 0, sim);
  return { world: dropped.world, events: [...dropped.events, { type: 'warpStopped', timeS: world.timeS, vesselId: vessel.id, reason: 'heat' }] };
}

const lost = (vessel: VesselState, timeS: number, cause: 'atmosphere' | 'impact' | 'horizon'): SimEvent =>
  vessel.isDebris
    ? { type: 'debrisRemoved', timeS, vesselId: vessel.id }
    : { type: 'lostUnattended', timeS, vesselId: vessel.id, vesselName: vessel.name, bodyId: vessel.bodyId, cause };

/** What the event finder said for an orbit, kept so each tick of a long warp does not search again. */
interface KnownEvent {
  readonly heatZone: boolean;
  readonly event: OrbitEvent | null;
  /** World time of the state the event's time is measured from. */
  readonly fromS: number;
}
const knownEvents = new WeakMap<object, KnownEvent>();

/** The next event for a vessel on rails, as an absolute world time. */
function nextEventOf(vessel: VesselState, timeS: number, sim: SimContext, heatZone: boolean): { kind: OrbitEvent['kind']; atS: number; childId?: string } | null {
  const motion = vessel.motion;
  if (motion.kind !== 'rails') return null;
  let known = knownEvents.get(motion);
  // A search horizon that has been reached means the next stretch must be searched.
  const stale = known?.event?.kind === 'searchHorizon' && known.fromS + known.event.inS <= timeS;
  if (!known || stale || known.heatZone !== heatZone) {
    const body = getBody(sim.bodies, vessel.bodyId);
    const search = findNextEvent(railsStateAt(vessel, timeS, sim), body, timeS, sim.bodies, {
      clearanceM: groundClearanceM(vessel, sim),
      searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
      heatZone,
    });
    known = { event: search.event, fromS: timeS, heatZone };
    knownEvents.set(motion, known);
  }
  if (!known.event) return null;
  return {
    kind: known.event.kind,
    atS: known.fromS + known.event.inS,
    ...(known.event.childId ? { childId: known.event.childId } : {}),
  };
}

/**
 * One tick of rails warp: moves the clock forward by up to `spanS`, but
 * never past the next event of any vessel. Crossing into another sphere of
 * influence changes the vessel's body and warp carries on. An unattended
 * vessel that reaches an atmosphere or the ground is lost. The active vessel
 * instead drops out of warp: at the top of an atmosphere, or a little
 * before it would hit the ground.
 */
function railsTick(world: WorldState, spanS: number, sim: SimContext): StepResult {
  const tuning = sim.catalog.tuning;
  let endS = world.timeS + spanS;
  let first: { vessel: VesselState; kind: OrbitEvent['kind']; childId?: string; active: boolean } | null = null;

  // Milestone N: at a deep level (between the stars) a search horizon does not end the tick: the search goes on from it, so a
  // probe orbiting at home does not hold 10⁸× down to its own search window. The ordinary levels are untouched.
  const deep = world.warpIndex > topRailsIndex(tuning);
  for (const vessel of world.vessels) {
    const active = vessel.id === world.activeVesselId;
    let event = nextEventOf(vessel, world.timeS, sim, active);
    while (deep && event?.kind === 'searchHorizon' && event.atS < endS) event = nextEventOf(vessel, event.atS, sim, active);
    if (!event) continue;
    const lead = active && event.kind === 'impact' ? tuning.warpStopBeforeImpactS : 0;
    const atS = Math.max(world.timeS, event.atS - lead);
    if (atS <= endS) {
      endS = atS;
      first = { vessel, kind: event.kind, active, ...(event.childId ? { childId: event.childId } : {}) };
    }
  }

  // A "warp to" aimed at a time (a point, apoapsis, periapsis) is one more stop, compared like the others.
  const target = world.warpTarget;
  const targetAtS = target && stopsAtItsTime(target.kind) ? target.timeS : null;

  // Warp also stops a little before the active vessel's burn should start (a "warp to node" stops here too).
  const flown = activeVessel(world);
  const burn = flown ? nodeInfo(flown, world.timeS, sim) : null;
  if (flown && burn) {
    const stopAtS = world.timeS + (burn.startInS ?? burn.timeToNodeS) - tuning.warpStopBeforeBurnS;
    if (stopAtS > world.timeS && stopAtS <= endS && (targetAtS === null || stopAtS <= targetAtS)) {
      const dropped = setWarp({ ...world, timeS: stopAtS }, 0, sim);
      return {
        world: dropped.world,
        events: [...dropped.events, { type: 'warpStopped', timeS: stopAtS, vesselId: flown.id, reason: 'maneuver' }],
      };
    }
  }

  // A flip and burn coasting (2026-12-05) stops warp a little before it must brake, compared like the burn above.
  const brakeAt = flown ? programBrakeAtS(flown, world.timeS, sim) : null;
  if (flown && brakeAt !== null) {
    const stopAtS = Math.max(world.timeS, brakeAt - tuning.warpStopBeforeBurnS);
    if (stopAtS <= endS && (targetAtS === null || stopAtS <= targetAtS)) {
      const dropped = setWarp({ ...world, timeS: stopAtS }, 0, sim);
      return {
        world: dropped.world,
        events: [...dropped.events, { type: 'warpStopped', timeS: stopAtS, vesselId: flown.id, reason: 'flip' }],
      };
    }
  }

  if (target && targetAtS !== null && targetAtS <= endS) {
    const atS = Math.max(world.timeS, targetAtS);
    const dropped = setWarp({ ...world, timeS: atS }, 0, sim);
    return {
      world: dropped.world,
      events: [...dropped.events, { type: 'warpStopped', timeS: atS, vesselId: target.vesselId, reason: 'target', target: target.kind }],
    };
  }

  // A vessel standing on a day side (Ember) must not be left to melt under warp: stop a little before the first part would go (Milestone 11d).
  const standing = activeVessel(world);
  let heatStop = false;
  if (standing && (standing.motion.kind === 'landed' || getBody(sim.bodies, standing.bodyId).compact?.pulsar)) {
    // Milestone T: the same for a vessel on rails round Lantern, in its beam.
    const failsInS =
      standing.motion.kind === 'landed'
        ? landedHeatFailureInS(standing, standing.motion.longitudeRad, world.timeS, sim, world.rules.heatMultiplier)
        : pulsarHeatFailureInS(standing, world.timeS, sim, world.rules.heatMultiplier);
    const stopAtS = world.timeS + failsInS - tuning.warpStopBeforeEventS;
    if (Number.isFinite(failsInS) && stopAtS <= endS) {
      endS = Math.max(world.timeS, stopAtS);
      heatStop = true;
      first = null;
    }
  }

  // Milestone A: warp stops a little before the flown vessel's traps would lose power.
  const holder = activeVessel(world);
  if (holder) {
    const outAtS = trapPowerOutAtS(holder, world.timeS, endS, clockRateNow(holder, world.timeS, sim), sim);
    if (outAtS !== null) {
      const stopAtS = Math.max(world.timeS, outAtS - tuning.warpStopBeforeEventS);
      const dropped = setWarp({ ...world, timeS: stopAtS }, 0, sim);
      return { world: dropped.world, events: [...dropped.events, { type: 'warpStopped', timeS: stopAtS, vesselId: holder.id, reason: 'trapPower' }] };
    }
  }

  let next: WorldState = { ...world, timeS: endS };
  const events: SimEvent[] = [];
  if (heatStop && standing) {
    const dropped = setWarp(next, 0, sim);
    return { world: dropped.world, events: [...dropped.events, { type: 'warpStopped', timeS: endS, vesselId: standing.id, reason: 'heat' }] };
  }
  if (!first || first.kind === 'searchHorizon') return { world: next, events };

  const { vessel } = first;
  if (first.kind === 'soiExit' || first.kind === 'soiEntry') {
    const body = getBody(sim.bodies, vessel.bodyId);
    const toBodyId = first.kind === 'soiExit' ? body.parentId! : first.childId!;
    events.push(soiChangedEvent(vessel, toBodyId, endS));
    const moved = changeBody(vessel, toBodyId, endS, sim);
    next = { ...next, vessels: next.vessels.map((other) => (other.id === vessel.id ? moved : other)) };
    // During a "warp to", the flown vessel's change of sphere ends the warp just after it is applied: the
    // stop it was aiming for, or (for any other target) a time that belonged to the old orbit. A point on the path is a moment,
    // not a place on one orbit (2026-12-01: clicked on a later patch of the map), so warp carries on through the change to it.
    if (first.active && target && target.kind !== 'point') {
      const dropped = setWarp(next, 0, sim);
      events.push(...dropped.events, {
        type: 'warpStopped',
        timeS: endS,
        vesselId: vessel.id,
        reason: target.kind === 'soi' ? 'target' : 'soiChanged',
        target: target.kind,
      });
      return { world: dropped.world, events };
    }
    // A node planned in the new sphere may already be due (it lies just inside, or its burn is long): warp
    // stops here, since the stop before the burn can no longer be reached by waiting for it.
    if (first.active) {
      const due = nodeInfo(moved, endS, sim);
      if (due && (due.startInS ?? due.timeToNodeS) - tuning.warpStopBeforeBurnS <= 0) {
        const dropped = setWarp(next, 0, sim);
        events.push(...dropped.events, { type: 'warpStopped', timeS: endS, vesselId: vessel.id, reason: 'maneuver' });
        return { world: dropped.world, events };
      }
    }
    return { world: next, events };
  }

  // Milestone T: the Maw's "ground" is its event horizon.
  const cause = first.kind === 'atmosphereEntry' ? 'atmosphere' : getBody(sim.bodies, vessel.bodyId).compact?.kind === 'blackHole' ? 'horizon' : 'impact';
  if (first.active) {
    const dropped = setWarp(next, 0, sim);
    next = dropped.world;
    events.push(...dropped.events, { type: 'warpStopped', timeS: endS, vesselId: vessel.id, reason: cause === 'atmosphere' && !getBody(sim.bodies, vessel.bodyId).atmosphere ? 'heat' : cause === 'horizon' ? 'impact' : cause });
  } else {
    next = { ...next, vessels: next.vessels.filter((other) => other.id !== vessel.id) };
    events.push(lost(vessel, endS, cause));
  }
  return { world: next, events };
}

/**
 * The world without a "warp to" that no longer applies: set for a vessel no
 * longer flown (switched, left, lost), or aimed at a node that is gone.
 */
function withLiveTarget(world: WorldState): WorldState {
  const target = world.warpTarget;
  if (!target) return world;
  const flown = activeVessel(world);
  // Another vessel's event (Milestone 7) is warped to with nothing flown, and lives while its vessel does.
  if (target.kind === 'event') return flown === undefined && findVessel(world, target.vesselId) ? world : { ...world, warpTarget: null };
  const live = flown !== undefined && flown.id === target.vesselId && (target.kind !== 'node' || burnNode(flown) !== null);
  return live ? world : { ...world, warpTarget: null };
}

/** The event that ends a physics-warp "warp to" after a step, or null to carry on. */
function physicsTargetStop(world: WorldState, stepEvents: readonly SimEvent[]): SimEvent | null {
  const target = world.warpTarget!;
  const soiChange = stepEvents.find((event) => event.type === 'soiChanged' && event.vesselId === target.vesselId);
  if (soiChange) {
    return { type: 'warpStopped', timeS: world.timeS, vesselId: target.vesselId, reason: target.kind === 'soi' ? 'target' : 'soiChanged', target: target.kind };
  }
  if (target.kind !== 'soi' && world.timeS >= target.timeS) {
    return { type: 'warpStopped', timeS: world.timeS, vesselId: target.vesselId, reason: 'target', target: target.kind };
  }
  return null;
}

/**
 * One tick of burn warp (Milestone F): the rails vessels move as in a rails tick, stopping at their events, over no more
 * time than the flown vessel's burn can be stepped through in one tick; then the flown vessel is burned up to the same moment.
 * If its burn warp has to end (the burn stops, the air begins), warp drops to normal speed there.
 */
function burnTick(world: WorldState, events: SimEvent[], sim: SimContext): StepResult {
  const tuning = sim.catalog.tuning;
  const flown = activeVessel(world)!;
  // Milestone R: between the stars the free-space cap (up to the deep levels); everywhere else today's.
  const factor = Math.min(warpFactor(world, tuning), burnWarpMaxFactor(flown, sim));
  // Milestone R: above the threshold the level is a rate of the crew's time (γ at the start of the tick).
  const gamma = crewGamma(world, sim);
  const spanS = burnSpanS(flown, world.timeS, gamma === null ? factor * FIXED_DT_S : factor * FIXED_DT_S * gamma, sim, world.rules.infinitePropellant === true);
  const ticked = railsTick(world, spanS, sim);
  // Milestone N: into a star's system from between the stars, the deep levels end.
  const capped = capDeepWarp(ticked.world, sim);
  const rails = capped ? { world: capped.world, events: [...ticked.events, ...capped.events] } : ticked;
  const burned = burnAdvanceFlown({ ...rails.world, timeS: world.timeS }, rails.world.timeS, sim);
  // Milestone R: the clocks of the vessels on rails (the flown one's clock moves in its own steps).
  let next = advanceRailsClocks(burned.world, world.timeS, sim);
  // 2026-12-19: Lantern's beam on the other vessels on rails round it, as in a rails tick (the flown one is heated in its own steps).
  const beamed = catchUpPulsar(world, next, sim);
  next = beamed.world;
  const out = [...events, ...rails.events, ...burned.events, ...beamed.events];
  const stopped = activeVessel(next);
  if (burned.ended === 'engines' && stopped && stopped.motion.kind === 'physics' && railsBlocker(stopped, sim) === null) {
    // The burn ended mid-tick (fuel out, throttle shut) where the vessel may coast on rails: it goes on rails and warp carries on.
    next = { ...next, vessels: next.vessels.map((vessel) => (vessel === stopped ? toRails(vessel, next.timeS) : vessel)) };
  } else if (burned.ended && burned.ended !== 'destroyed' && isRailsWarp(next, tuning)) {
    const dropped = setWarp(next, 0, sim);
    next = dropped.world;
    const reason = burned.ended === 'atmosphere' ? 'atmosphere' : burned.ended === 'parachute' ? 'parachute' : burned.ended === 'program' ? 'program' : burned.ended === 'trapPower' ? 'trapPower' : burned.ended === 'dust' ? 'dust' : burned.ended === 'heat' ? 'heat' : burned.ended === 'partLost' ? 'partLost' : 'engines';
    out.push(...dropped.events, { type: 'warpStopped', timeS: next.timeS, vesselId: flown.id, reason });
  }
  // If the burn stopped short, the clock stays where it stopped: the rails vessels are functions of time and simply read
  // there (a change of sphere railsTick applied a moment later is still exact, Kepler runs both ways).
  const charged = catchUpCharge(world, next, sim);
  const fuelled = { ...charged, vessels: catchUpFuel(world, charged, sim, flown.id) };
  // Milestone A: machines and traps of the other vessels (the flown one ran them in each burn step).
  const antimatter = catchUpAntimatter(world, fuelled, sim, flown.id);
  // Milestone I: dust on the vessels on rails (the flown one took its dust in each burn step).
  const dusted = catchUpDust(world, antimatter.world, sim);
  // 2026-12-19: light sails on rails that are not flown, pushed by the arrays across the tick.
  const sailed = pushBackgroundSails(world, dusted.world, sim);
  const career = updateCareer(sailed.world, sim);
  return { world: career.world, events: [...out, ...antimatter.events, ...dusted.events, ...sailed.events, ...career.events] };
}

/** Milestone I: dust that broke a part or wore through a shield on the flown vessel stops warp. */
/** Milestone T: as `withDustStop`, for a flown vessel the beam took over a part's limit in the tick. */
function withHeatStop(heated: { world: WorldState; events: SimEvent[]; stopFlown: boolean }, sim: SimContext): { world: WorldState; events: SimEvent[] } {
  if (!heated.stopFlown || heated.world.warpIndex === 0 || heated.world.activeVesselId === null) return heated;
  const dropped = setWarp(heated.world, 0, sim);
  return { world: dropped.world, events: [...heated.events, ...dropped.events, { type: 'warpStopped', timeS: dropped.world.timeS, vesselId: heated.world.activeVesselId, reason: 'heat' }] };
}

function withDustStop(dusted: { world: WorldState; events: SimEvent[]; stopFlown: boolean }, sim: SimContext): { world: WorldState; events: SimEvent[] } {
  if (!dusted.stopFlown || dusted.world.warpIndex === 0 || dusted.world.activeVesselId === null) return dusted;
  const dropped = setWarp(dusted.world, 0, sim);
  return { world: dropped.world, events: [...dusted.events, ...dropped.events, { type: 'warpStopped', timeS: dropped.world.timeS, vesselId: dusted.world.activeVesselId, reason: 'dust' }] };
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
  current = withLiveWorldTarget(withLiveTarget(current));
  // Milestone I: which light sails have laser light on them this tick (a world without a sail comes back as it is).
  current = markLitSails(current, sim);
  // A command may have lit an engine (or the throttle opened one) above 4×: drop before stepping.
  const dropped = dropFastWarp(current, sim);
  if (dropped) {
    current = dropped.world;
    events.push(...dropped.events);
  }

  // Burn warp (Milestone F): the flown vessel is still in physics at a rails level.
  const burner = isRailsWarp(current, tuning) ? activeVessel(current) : undefined;
  if (burner && burner.motion.kind === 'physics') {
    if (burnWarpBlocker(burner, sim) === null) return burnTick(current, events, sim);
    // The burn is over (throttle shut, fuel out): back on rails if it can go, otherwise out of warp.
    if (railsBlocker(burner, sim) === null) current = { ...current, vessels: current.vessels.map((vessel) => (vessel === burner ? toRails(vessel, current.timeS) : vessel)) };
    else {
      const dropped = setWarp(current, 0, sim);
      const reason = railsBlocker(burner, sim) === 'atmosphere' ? 'atmosphere' : 'engines';
      return { world: dropped.world, events: [...events, ...dropped.events, { type: 'warpStopped', timeS: current.timeS, vesselId: burner.id, reason }] };
    }
  }

  if (isRailsWarp(current, tuning)) {
    // Milestone R: above the threshold the level is a rate of the crew's time (γ at the start of the tick; exact on a straight coast).
    const gamma = crewGamma(current, sim);
    const spanS = gamma === null ? warpFactor(current, tuning) * FIXED_DT_S : warpFactor(current, tuning) * FIXED_DT_S * gamma;
    const ticked = railsTick(current, spanS, sim);
    // Milestone N: into a star's system from between the stars, the deep levels end.
    const capped = capDeepWarp(ticked.world, sim);
    const result = capped ? { world: capped.world, events: [...ticked.events, ...capped.events] } : ticked;
    // Milestone R: the clocks of the vessels on rails, before anything that runs on them.
    const clocked = advanceRailsClocks(result.world, current.timeS, sim);
    // Heat and crush of a standing vessel's ground are caught up across the whole tick (Milestone 11d).
    const landedGround = catchUpLanded(clocked, current.timeS, sim);
    // Milestone T: Lantern's beam on the vessels on rails round it.
    const beam = withHeatStop(catchUpPulsar(current, landedGround.world, sim), sim);
    const ground = { world: beam.world, events: [...landedGround.events, ...beam.events] };
    // Charge is caught up across the whole tick too (Milestone 9), along each vessel's path at the start of the tick.
    const charged = catchUpCharge(current, ground.world, sim);
    // Fusion fuel boils off and scoops collect across the tick too (Milestone F).
    const fuelled = { ...charged, vessels: catchUpFuel(current, charged, sim) };
    // Milestone A: rings, power plants, antimatter reactors and trap power across the tick.
    const antimatter = catchUpAntimatter(current, fuelled, sim);
    // Milestone I: dust between the stars on the vessels on rails.
    const dusted = withDustStop(catchUpDust(current, antimatter.world, sim), sim);
    // 2026-12-19: light sails on rails that are not flown, pushed by the arrays across the tick.
    const sailed = pushBackgroundSails(current, dusted.world, sim);
    const career = updateCareer(sailed.world, sim);
    return { world: career.world, events: [...events, ...result.events, ...ground.events, ...antimatter.events, ...dusted.events, ...sailed.events, ...career.events] };
  }

  let steps = warpFactor(current, tuning);
  const startS = current.timeS;
  // Milestone R: above the threshold a tick takes level × γ fixed steps, the fraction carried to the next tick (never saved).
  const gamma = crewGamma(current, sim);
  if (gamma !== null) {
    const total = steps * gamma + (current.crewStepCarry ?? 0);
    // A carry within 10⁻⁹ of a whole step counts as one, so rounding in γ never drops a step.
    steps = Math.floor(total + 1e-9);
    current = { ...current, crewStepCarry: Math.max(0, total - steps) };
    // Milestone T: close to the Maw's horizon the crew's clock can run thousands of times slow. A physics tick there takes no more
    // than `COMPACT_MAX_STEPS` steps (the crew's time then runs slower than the level); rails warp is not held back.
    const flown = activeVessel(current);
    if (steps > COMPACT_MAX_STEPS && flown && getBody(sim.bodies, flown.bodyId).compact) {
      steps = Math.max(warpFactor(current, tuning), COMPACT_MAX_STEPS);
      current = { ...current, crewStepCarry: 0 };
    }
  } else if (current.crewStepCarry !== undefined) {
    const { crewStepCarry: _carry, ...rest } = current;
    current = rest;
  }
  // With nothing flown (the tracking station) every step runs, so the level shown is the speed delivered.
  const flownAtStart = activeVessel(current) !== undefined;
  const beforeSteps = current;
  for (let i = 0; i < steps; i += 1) {
    const result = stepPhysics(current, sim);
    current = result.world;
    events.push(...result.events);
    // The flown vessel was lost in this step: the tick stops there.
    if (flownAtStart && !activeVessel(current)) break;
    // A "warp to" stops physics warp at the first step at or after its time (or after the change of sphere it aims for).
    const stop = current.warpTarget ? physicsTargetStop(current, result.events) : null;
    if (stop) {
      const dropped = setWarp(current, 0, sim);
      current = dropped.world;
      events.push(...dropped.events, stop);
      break;
    }
    // A burn program that ended (2026-12-05) brings warp back to normal speed.
    if (current.warpIndex > 0 && result.events.some((event) => event.type === 'burnProgramEnded' && event.vesselId === current.activeVesselId)) {
      const dropped = setWarp(current, 0, sim);
      current = dropped.world;
      events.push(...dropped.events, { type: 'warpStopped', timeS: current.timeS, vesselId: current.activeVesselId!, reason: 'program' });
      break;
    }
    // Above 4×, the engines, the ground and the parachute are checked after every step; a drop ends the tick's stepping.
    const slowed = dropFastWarp(current, sim);
    if (slowed) {
      current = slowed.world;
      events.push(...slowed.events);
      break;
    }
    // 2026-12-19: round Lantern, physics warp stops a little before the beam would burn a part away, as rails warp does.
    const roasting = pulsarHeatStop(current, sim);
    if (roasting) {
      current = roasting.world;
      events.push(...roasting.events);
      break;
    }
  }
  // Milestone R: the clocks of the vessels on rails over the tick's steps.
  const clocked = advanceRailsClocks(current, startS, sim);
  // Milestone I: dust on the vessels on rails over the tick's steps.
  const dusted = withDustStop(catchUpDust(beforeSteps, clocked, sim), sim);
  // 2026-12-19: light sails on rails that are not flown, pushed by the arrays over the tick's steps.
  const sailed = pushBackgroundSails(beforeSteps, dusted.world, sim);
  const career = updateCareer(sailed.world, sim);
  return { world: career.world, events: [...events, ...dusted.events, ...sailed.events, ...career.events] };
}
