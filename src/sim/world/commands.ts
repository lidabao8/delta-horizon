import { setCrossfeed } from '../vessel/builder';
import { moveToStage, type StageMove } from '../vessel/stageMoves';
import { sasRestAngle } from '../flight/attitude';
import type { SasMode, VelocityReference } from '../flight/sas';
import { clamp } from '../math/angles';
import { assemble, massParts } from '../vessel/assemble';
import { hasLegs, massProps } from '../vessel/massProps';
import type { PartDef } from '../data/partSchema';
import { nextStageToFire } from '../vessel/staging';
import { controlTorqueNm, partOwner, thrusting } from './advanceVessel';
import { pump, pumpBlocker } from '../vessel/pump';
import { feedPlan, fireableEngines, rcsThrusters } from '../vessel/feed';
import { failedIgnitions } from './reliability';
import { getBody, isOtherStarsBody } from '../bodies/system';
import { findNextEvent } from '../orbit/events';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import type { SimContext } from './context';
import type { SimEvent, WarpRefusedReason } from './events';
import { leaveFlight, removeVessel, switchVessel } from './fleet';
import { separateStage } from './separation';
import { isRailsWarp, setWarp, warpToIndex } from './warp';
import { DOCK_SEPARATOR, activeVessel, findVessel, withVessel, type VesselState, type WarpTargetKind, type WorldState } from './state';
import { warpTargetTime } from './warpTarget';
import { burnNode, placeNode, withoutNode } from './nodes';
import { endProgram, type BurnProgram } from './burnProgram';
import { validPlan } from './burnPlan';
import { interstellarTrip } from './relPlanner';
import { research, upgradeLaunchpad } from '../career/launch';
import { allowed } from '../career/tech';
import { allResults, collectedOf, experimentAt, experimentParts, placeOf, subjectPayout, transmitShare } from '../career/experiments';
import { credit } from '../career/state';
import { capacityOf, chargeOf } from './charge';
import { isMachine, machineOn, withMachine } from './antimatterUpkeep';
import { transmitStatus } from './comms';
import { powerSummary } from '../power/summary';
import { vesselAssembly } from '../vessel/merged';
import { advanceOwner, nextStageOwner, ownedBy, prefixOfOwner } from './mergedStaging';
import { decouplerPushes, splitVessel } from './split';
import { faceCentre, portFacing } from '../vessel/ports';
import { inflateBlocker } from './inflate';

/**
 * Everything the player can tell the sim to do. Commands are the only way
 * input reaches the sim, and they apply to the active vessel at the start of
 * a step.
 */
export type Command =
  | { readonly type: 'setThrottle'; readonly value: number }
  | { readonly type: 'setSteer'; readonly value: number }
  /** RCS translation (Milestone 7): along the axis (+ toward the nose) and across it (+ to the vessel's left), each −1, 0 or 1. */
  | { readonly type: 'setTranslate'; readonly along: number; readonly across: number }
  /**
   * Moves propellant at once between two tanks of the flown vessel (Milestone
   * 7): up to `amountKg` (null: all that fits). Refused across a decoupler and
   * while any engine burns or RCS fires.
   */
  | { readonly type: 'pumpPropellant'; readonly fromId: string; readonly toId: string; readonly amountKg: number | null }
  /**
   * Undoes the dock at a docking port of the flown vessel (Milestone 7b), by
   * the port's merged id (either of the two). Refused while thrusting, and
   * for a port that is not docked.
   */
  | { readonly type: 'undock'; readonly portId: string }
  /**
   * Control the flown vessel from one of its capsules (Milestone 7b), by its
   * merged id, or null for its own: SAS and the attitude dial then point that
   * capsule's nose, and the arrow keys move toward it.
   */
  | { readonly type: 'setControlPart'; readonly partId: string | null }
  /** Switches one engine of the flown vessel off or on in flight (Milestone 7b step B6b), by its merged id. */
  | { readonly type: 'setEngineEnabled'; readonly partId: string; readonly enabled: boolean }
  /** Sets one engine's thrust limit in flight (0–1, no lower than a career allows), by its merged id. */
  | { readonly type: 'setThrustLimit'; readonly partId: string; readonly limit: number }
  | { readonly type: 'stage' }
  | { readonly type: 'setSasMode'; readonly mode: SasMode }
  | { readonly type: 'setVelocityReference'; readonly reference: VelocityReference }
  /**
   * Places or changes a maneuver node: the first unless `index` says
   * otherwise; an index one past the last adds a node after the others. Each
   * node is planned on the path the one before it leaves. Changing the first
   * starts any burn in progress again from the new plan.
   */
  | { readonly type: 'setNode'; readonly timeS: number; readonly progradeMS: number; readonly radialMS: number; readonly index?: number }
  /** Removes one node of the chain (the first unless `index` says otherwise); the others stay. */
  | { readonly type: 'removeNode'; readonly index?: number }
  /** Makes another vessel the one being flown. Refused while the current one cannot be left. */
  | { readonly type: 'switchVessel'; readonly vesselId: string }
  /** Stops flying any vessel, as when going back to the space centre. */
  | { readonly type: 'leaveFlight' }
  /** Removes a vessel: recovers it if it is landed at home, otherwise ends its flight. */
  | { readonly type: 'removeVessel'; readonly vesselId: string }
  /** Chooses a warp level by its position in the list of levels (0 is normal speed). */
  | { readonly type: 'setWarp'; readonly index: number }
  /**
   * Warps the flown vessel to a point: its node, a clicked point (`timeS`),
   * its next apoapsis or periapsis, or its next change of sphere of
   * influence. Asks for the top rails level, which falls back to physics
   * warp as `setWarp` does. Refused, with a reason, when there is no such
   * point ahead. `kind: null` clears the target and leaves the warp level.
   */
  | { readonly type: 'setWarpTarget'; readonly kind: Exclude<WarpTargetKind, 'event'> | null; readonly timeS?: number }
  /**
   * Warp to another vessel's event from the tracking station (Milestone 7):
   * stops a little before `timeS`, the event's time. Refused with a vessel flown.
   */
  | { readonly type: 'setWarpTarget'; readonly kind: 'event'; readonly vesselId: string; readonly timeS: number }
  /**
   * Aims the flown vessel at another vessel or a body (Milestone 7): the
   * target readouts, the closest approach and the target SAS modes use it.
   * `kind: null` clears it. Refused for the vessel itself, a vessel that does
   * not exist, or an unknown body.
   */
  | { readonly type: 'setTarget'; readonly kind: 'vessel' | 'body' | null; readonly id?: string }
  /** Career: research a tech node, paying its science. Refused if it is not available or affordable. */
  | { readonly type: 'research'; readonly techId: string }
  /** Career: buy the next launchpad level. Refused if there is none or it is not affordable. */
  | { readonly type: 'upgradeLaunchpad' }
  /** Swings the landing legs out, or in. Refused while landed; nothing happens on a vessel without legs. */
  | { readonly type: 'toggleLegs' }
  /** Runs an instrument (Milestone 8d): it must be in a situation it works in, and not in rails warp. Pays the first time anyone does it here. */
  | { readonly type: 'runExperiment'; readonly partId: string }
  /** Milestone KS: sends a stored result by radio (`partId` the part that ran it, as `allResults` names it, and its subject). */
  | { readonly type: 'transmitResult'; readonly partId: string; readonly key: string }
  /** Milestone UX: act on the flown vessel's parts in an action group (1 to 9). */
  | { readonly type: 'actionGroup'; readonly group: number }
  /** Milestone UX: rename the flown vessel. */
  | { readonly type: 'renameVessel'; readonly name: string }
  /** Milestone UX: plant a flag where the flown vessel stands (not on the home world). */
  | { readonly type: 'plantFlag' }
  /** Milestone UX: switch the flown vessel's lights on or off. */
  | { readonly type: 'toggleLights' }
  /** Moves an unfired part (and its twin) to another unfired stage, or into a new one (2026-12-05: dragged in the staging list). */
  | { readonly type: 'setPartStage'; readonly partId: string; readonly move: StageMove }
  /**
   * Starts a burn program on the flown vessel (2026-12-05), replacing any it runs. Refused while landed, for a node program with no
   * node to burn, and for a target that is not a finite number. Any program but a waiting node's needs physics, so it ends rails warp.
   */
  | { readonly type: 'setBurnProgram'; readonly program: BurnProgram }
  /** Stops the flown vessel's burn program, shutting the throttle. */
  | { readonly type: 'clearBurnProgram' }
  /**
   * Fires one unfired part now, out of the staging order (2026-12-05, the flight part menu): decouple, light an engine, arm a
   * parachute, inflate, jettison a fairing. The part gets a stage of its own at the vessel's next stage, then that stage fires.
   */
  | { readonly type: 'firePart'; readonly partId: string }
  /** Turns a radial decoupler's crossfeed (and its twin's) on or off in flight (2026-12-05). */
  | { readonly type: 'setCrossfeed'; readonly partId: string; readonly on: boolean }
  /** Switches the vessel's RCS off or on (it only matters to a vessel with RCS blocks). */
  | { readonly type: 'toggleRcs' }
  /** Extends or retracts a solar array or radiator (a part of the vessel's own, by id). */
  | { readonly type: 'toggleExtend'; readonly partId: string }
  /** Milestone F: switch a fusion engine, or an empty fusion tank, between deuterium and helium-3. */
  | { readonly type: 'toggleFusionFuel'; readonly partId: string }
  /** Milestone A: switch an accelerator ring, a fusion power plant or an antimatter reactor on or off. */
  | { readonly type: 'toggleMachine'; readonly partId: string };

export interface CommandResult {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

const unchanged = (world: WorldState): CommandResult => ({ world, events: [] });
const updated = (world: WorldState, vessel: VesselState, events: readonly SimEvent[] = []): CommandResult => ({
  world: withVessel(world, vessel),
  events,
});

/** Whether a vessel has RCS blocks with propellant to draw on. */
function canTranslate(vessel: VesselState | undefined, sim: SimContext): boolean {
  // RCS never fires on a vessel pinned to the ground, so its arrow keys change nothing there either. Landed with its physics running
  // (only a label, 2026-12-13) it fires as anywhere else.
  if (!vessel || vessel.isDebris || (vessel.motion.kind === 'landed' && vessel.motion.r === undefined) || vessel.rcsOff) return false;
  const assembly = vesselAssembly(vessel, sim.catalog);
  if (rcsThrusters(assembly).length === 0) return false;
  return feedPlan(assembly, vessel.propellant, true).thrusters.some((thruster) => thruster.pool !== null);
}

export function applyCommand(given: WorldState, command: Command, sim: SimContext): CommandResult {
  if (command.type === 'setWarp') return setWarp(given, command.index, sim);
  if (command.type === 'setWarpTarget') {
    return command.kind === 'event' ? setEventWarpTarget(given, command.vesselId, command.timeS, sim) : setWarpTarget(given, command.kind, command.timeS ?? null, sim);
  }
  // Staging, opening the throttle or firing RCS ends a "warp to", as each ends rails warp.
  // Only a vessel with RCS blocks that have propellant can translate: on any other, the arrow keys change nothing.
  const translating = command.type === 'setTranslate' && (command.along !== 0 || command.across !== 0) && canTranslate(activeVessel(given), sim);
  const ends =
    command.type === 'stage' || (command.type === 'setThrottle' && command.value > 0) || translating || (command.type === 'setEngineEnabled' && command.enabled && (activeVessel(given)?.throttle ?? 0) > 0);
  const world = ends && given.warpTarget ? { ...given, warpTarget: null } : given;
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

  // Lighting an engine, staging or firing RCS needs physics, so each ends rails warp first.
  // Switching an engine on with the throttle open lights it too (advisor, 7b review).
  const engineOn = command.type === 'setEngineEnabled' && command.enabled && (activeVessel(given)?.throttle ?? 0) > 0;
  const startsBurn = command.type === 'setBurnProgram' && command.program.kind !== 'node';
  const needsPhysics = startsBurn || command.type === 'stage' || command.type === 'undock' || (command.type === 'setThrottle' && command.value > 0) || translating || engineOn;
  if (needsPhysics && isRailsWarp(world, sim.catalog.tuning)) {
    const dropped = setWarp(world, 0, sim);
    const result = applyCommand(dropped.world, command, sim);
    return { world: result.world, events: [...dropped.events, ...result.events] };
  }

  const vessel = activeVessel(world);
  if (!vessel) return unchanged(world);

  switch (command.type) {
    case 'setThrottle': {
      // The player taking the throttle ends a burn program (2026-12-05), which leaves the throttle where the player put it.
      const taken = vessel.burnProgram ? endProgram(vessel, world.timeS, 'takenOver') : { vessel, events: [] };
      return updated(world, { ...taken.vessel, throttle: clamp(command.value, 0, 1) }, taken.events);
    }

    case 'setBurnProgram': {
      const program = command.program;
      if (program.kind === 'flipBurn' && !sim.bodies.list.some((body) => body.id === program.bodyId)) return unchanged(world);
      // Already in the target's sphere: nothing to fly to (Circularize is the program for that).
      if (program.kind === 'flipBurn' && program.bodyId === vessel.bodyId) {
        return { world, events: [{ type: 'burnProgramEnded', timeS: world.timeS, vesselId: vessel.id, kind: 'flipBurn', reason: 'sameBody' }] };
      }
      // Milestone N: with no conic between the stars, only Burn for Δv (and flip and burn, which refuses there itself) can run.
      if (program.kind !== 'deltaV' && program.kind !== 'flipBurn' && getBody(sim.bodies, vessel.bodyId).isSpace) {
        return { world, events: [{ type: 'burnProgramEnded', timeS: world.timeS, vesselId: vessel.id, kind: program.kind, reason: 'noOrbit' }] };
      }
      if (vessel.motion.kind === 'landed' || !validProgram(program, sim) || (program.kind === 'node' && !burnNode(vessel))) return unchanged(world);
      // 2026-12-19: a flip and burn to another star (the relativistic trip planner) waits for Relativistic navigation (Science and Career).
      if (toAnotherStar(vessel.bodyId, program, sim) && !allowed(world.career, sim.catalog).relativisticNavigation) {
        return { world, events: [{ type: 'burnProgramEnded', timeS: world.timeS, vesselId: vessel.id, kind: program.kind, reason: 'noNavigation' }] };
      }
      return updated(world, { ...vessel, burnProgram: program });
    }

    case 'clearBurnProgram': {
      const ended = endProgram(vessel, world.timeS, 'takenOver');
      return updated(world, ended.vessel, ended.events);
    }

    case 'setSteer':
      return updated(world, { ...vessel, steer: clamp(command.value, -1, 1) });

    case 'undock':
      return undock(world, vessel, command.portId, sim);

    case 'setEngineEnabled':
    case 'setThrustLimit': {
      const part = vesselAssembly(vessel, sim.catalog).allParts.find((candidate) => candidate.instanceId === command.partId);
      if (!part?.def.engine) return unchanged(world);
      if (command.type === 'setThrustLimit') {
        const floor = Math.max(0.01, allowed(world.career, sim.catalog).minThrustLimit);
        const limit = Math.round(Math.min(1, Math.max(floor, command.limit)) * 100) / 100;
        return updated(world, withOwner(vessel, command.partId, (owner, id) => ({
          ...owner,
          blueprint: { ...owner.blueprint, parts: owner.blueprint.parts.map((p) => (p.id === id ? { ...p, params: { ...p.params, thrustLimit: limit } } : p)) },
        })));
      }
      return updated(world, withOwner(vessel, command.partId, (owner, id) => ({
        ...owner,
        disabledEngines: command.enabled ? owner.disabledEngines.filter((other) => other !== id) : [...new Set([...owner.disabledEngines, id])],
      })));
    }

    case 'runExperiment': {
      // Milestone KS: running stores the result on the vessel; nothing is paid until it is sent or brought home.
      const refuse = (reason: 'notInstrument' | 'wrongPlace' | 'alreadyHeld' | 'railsWarp'): CommandResult => ({
        world,
        events: [{ type: 'experimentRefused', timeS: world.timeS, vesselId: vessel.id, partId: command.partId, reason }],
      });
      const part = experimentParts(vessel, sim).find((candidate) => candidate.instanceId === command.partId);
      if (!part?.def.instrument) return refuse('notInstrument');
      // The situation is sampled now, so a vessel in rails warp (which can pass through a band unseen) cannot run one.
      if (isRailsWarp(world, sim.catalog.tuning)) return refuse('railsWarp');
      const found = experimentAt(part.def, placeOf(vessel, world, sim), sim.catalog);
      if ('refusal' in found) return refuse(found.refusal);
      // One result per subject on board: a second would only pay what the first leaves (as in KSP, where it is pointless).
      if (allResults(vessel).some((result) => result.key === found.key)) return refuse('alreadyHeld');
      const next = withOwner<Pick<VesselState, 'blueprint' | 'disabledEngines' | 'science'>>(vessel, command.partId, (owner, id) => ({ ...owner, science: [...owner.science, { partId: id, key: found.key }] }));
      const collected = collectedOf(world.career, found.key);
      const worth = world.career ? subjectPayout(found.key, collected, sim.catalog) * world.rules.scienceRewardMult : 0;
      const done = updated(world, next);
      return {
        world: done.world,
        events: [{ type: 'experimentDone', timeS: world.timeS, vesselId: vessel.id, partId: command.partId, key: found.key, fresh: collected <= 0, worth }],
      };
    }

    case 'transmitResult': {
      // Milestone KS: sending pays the experiment's transmit share of what the subject has left, and the result leaves the vessel.
      const refuse = (reason: 'notHeld' | 'noLink' | 'noPower'): CommandResult => ({
        world,
        events: [{ type: 'experimentRefused', timeS: world.timeS, vesselId: vessel.id, partId: command.partId, reason }],
      });
      if (!allResults(vessel).some((result) => result.partId === command.partId && result.key === command.key)) return refuse('notHeld');
      // Sending needs a link and charge (Milestone 9); a Sandbox game, which pays nothing, asks for neither.
      const career = world.career;
      const status = career ? transmitStatus(world, vessel, sim) : 'ok';
      if (status !== 'ok') return refuse(status);
      // `allResults` names a docked partner's result `dockId/partId`; the stored one is under the owner without the prefix.
      const slash = command.partId.indexOf('/');
      const dockId = slash < 0 ? null : command.partId.slice(0, slash);
      const localId = slash < 0 ? command.partId : command.partId.slice(slash + 1);
      const drop = (science: VesselState['science']): VesselState['science'] => {
        const at = science.findIndex((result) => result.partId === localId && result.key === command.key);
        return at < 0 ? science : [...science.slice(0, at), ...science.slice(at + 1)];
      };
      const holder = dockId === null ? vessel.science : vessel.docked.find((dock) => dock.dockId === dockId)?.partner.science;
      // Only a result this command can take off the vessel is sent (a result nested deeper, from an old save, is not).
      if (!holder || drop(holder).length === holder.length) return refuse('notHeld');
      let next: VesselState =
        dockId === null
          ? { ...vessel, science: drop(vessel.science) }
          : { ...vessel, docked: vessel.docked.map((dock) => (dock.dockId === dockId ? { ...dock, partner: { ...dock.partner, science: drop(dock.partner.science) } } : dock)) };
      let nextCareer = career;
      let paid = 0;
      if (career) {
        const collected = collectedOf(career, command.key);
        const raw = subjectPayout(command.key, collected, sim.catalog, transmitShare(command.key, sim.catalog));
        paid = raw * world.rules.scienceRewardMult;
        nextCareer = { ...credit(career, 0, paid), scienceCollected: { ...career.scienceCollected, [command.key]: collected + raw } };
        // Sending costs charge from the vessel's batteries.
        const costJ = sim.catalog.tuning.power?.transmitJ ?? 0;
        if (costJ > 0) {
          const capacityJ = powerSummary(vesselAssembly(vessel, sim.catalog)).capacityJ;
          next = { ...next, chargeJ: Math.max(0, chargeOf(next, capacityJ) - costJ) };
        }
      }
      const done = updated(world, next);
      return {
        world: { ...done.world, career: nextCareer },
        events: [{ type: 'resultSent', timeS: world.timeS, vesselId: vessel.id, partId: command.partId, key: command.key, science: paid }],
      };
    }

    case 'setControlPart': {
      // The vessel's own capsules (no dock prefix) are stored as null: "its own capsule".
      if (command.partId === null || !command.partId.includes(DOCK_SEPARATOR)) return updated(world, { ...vessel, controlPartId: null });
      const part = vesselAssembly(vessel, sim.catalog).allParts.find((candidate) => candidate.instanceId === command.partId);
      if (!part?.def.command) return unchanged(world);
      return updated(world, { ...vessel, controlPartId: command.partId });
    }

    case 'pumpPropellant': {
      const assembly = vesselAssembly(vessel, sim.catalog);
      if (thrusting(vessel, sim) || pumpBlocker(assembly, command.fromId, command.toId) !== null) return unchanged(world);
      const amountKg = command.amountKg === null ? Infinity : command.amountKg;
      const { propellant, movedKg } = pump(assembly, vessel.propellant, command.fromId, command.toId, amountKg);
      return movedKg > 0 ? updated(world, { ...vessel, propellant }) : unchanged(world);
    }

    case 'setTranslate': {
      // Each axis is −1, 0 or 1 (never −0, which the save would keep).
      const axis = (value: number): number => (value > 0 ? 1 : value < 0 ? -1 : 0);
      return updated(world, { ...vessel, translate: { along: axis(command.along), across: axis(command.across) } });
    }

    case 'setSasMode': {
      // A career only has the modes it has researched.
      if (!allowed(world.career, sim.catalog).sasModes.includes(command.mode)) return unchanged(world);
      // Choosing a SAS mode by hand ends a burn program (2026-12-05), which steers by SAS itself.
      if (vessel.burnProgram) {
        const taken = endProgram(vessel, world.timeS, 'takenOver');
        const next = applyCommand(withVessel(world, taken.vessel), command, sim);
        return { world: next.world, events: [...taken.events, ...next.events] };
      }
      if (command.mode !== 'hold') return updated(world, { ...vessel, sasMode: command.mode });
      // Hold where the vessel will come to rest, not where it happens to point mid-turn.
      const assembly = vesselAssembly(vessel, sim.catalog);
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
      // Milestone N: no conic between the stars to put a node on.
      if (getBody(sim.bodies, vessel.bodyId).isSpace) return { world, events: [{ type: 'nodeRefused', timeS: world.timeS, vesselId: vessel.id, reason: 'interstellar' }] };
      {
        const nodes = placeNode(vessel, command.index ?? 0, command, world.timeS, sim);
        return nodes ? updated(world, { ...vessel, nodes }) : unchanged(world);
      }

    case 'setTarget': {
      if (command.kind === null) return unchanged(world.target ? { ...world, target: null } : world);
      const id = command.id ?? '';
      const exists = command.kind === 'vessel' ? id !== vessel.id && findVessel(world, id) !== undefined : sim.bodies.bodies[id] !== undefined;
      // Milestone X: another star, or a body of its system, waits for the Stellar cartography research (Science and Career).
      if (exists && command.kind === 'body' && isOtherStarsBody(sim.bodies, id) && !allowed(world.career, sim.catalog).starTargets) {
        return { world, events: [{ type: 'targetRefused', timeS: world.timeS, vesselId: vessel.id, bodyId: id, reason: 'starTargets' }] };
      }
      return exists ? unchanged({ ...world, target: { vesselId: vessel.id, kind: command.kind, id } }) : unchanged(world);
    }

    case 'removeNode':
      {
        const nodes = withoutNode(vessel, command.index ?? 0, world.timeS, sim);
        return nodes ? updated(world, { ...vessel, nodes }) : unchanged(world);
      }

    case 'stage':
      return stage(world, vessel, sim);

    case 'renameVessel': {
      const name = command.name.trim().slice(0, 40);
      return name ? updated(world, { ...vessel, name }) : unchanged(world);
    }

    case 'toggleExtend': {
      // Only a deployable solar array, a radiator, a dish or a magnetic scoop moves.
      const part = vesselAssembly(vessel, sim.catalog).allParts.find((candidate) => candidate.instanceId === command.partId);
      if (!part || !(part.def.solar?.deploys || part.def.radiator || part.def.antenna?.deploys || part.def.magneticScoop)) return unchanged(world);
      const out = !(vessel.panels?.[command.partId]?.out ?? false);
      return updated(world, { ...vessel, panels: { ...(vessel.panels ?? {}), [command.partId]: { out, atS: world.timeS } } });
    }

    case 'toggleFusionFuel': {
      // Only the vessel's own parts (not a docked partner's), a fusion engine at any time, a fusion tank only when it is empty.
      const part = vesselAssembly(vessel, sim.catalog).allParts.find((candidate) => candidate.instanceId === command.partId);
      const own = vessel.blueprint.parts.find((candidate) => candidate.id === command.partId);
      if (!part || !own || part.fuel === undefined) return unchanged(world);
      // Milestone A: an engine with no helium-3 figures (the beam-core drive) has only the one fuel.
      if (part.def.engine?.fusion && !part.def.engine.fusion.helium3) return unchanged(world);
      if (part.def.tank && (vessel.propellant[part.instanceId] ?? 0) > 0) return unchanged(world);
      const fuel: 'deuterium' | 'helium3' = part.fuel === 'deuterium' ? 'helium3' : 'deuterium';
      const parts = vessel.blueprint.parts.map((candidate) => (candidate === own ? { ...candidate, params: { ...(candidate.params ?? {}), fuel } } : candidate));
      const { [part.instanceId]: _gone, ...propellant } = vessel.propellant;
      return updated(world, { ...vessel, blueprint: { ...vessel.blueprint, parts }, ...(part.def.tank ? { propellant } : {}) });
    }

    case 'toggleMachine': {
      const part = vesselAssembly(vessel, sim.catalog).allParts.find((candidate) => candidate.instanceId === command.partId);
      if (!part || !isMachine(part)) return unchanged(world);
      if (machineOn(vessel, part.instanceId)) return updated(world, withMachine(vessel, part.instanceId, false));
      // An antimatter reactor starts on a charge from the batteries.
      const startJ = part.def.antimatterReactor ? (sim.catalog.tuning.antimatter?.reactorStartJ ?? 0) : 0;
      if (startJ > 0) {
        const capacityJ = capacityOf(vessel, sim);
        const haveJ = chargeOf(vessel, capacityJ);
        if (haveJ < startJ) return { world, events: [{ type: 'productionStopped', timeS: world.timeS, vesselId: vessel.id, partId: part.instanceId, partName: part.def.name, reason: 'noStartCharge' }] };
        return updated(world, { ...withMachine(vessel, part.instanceId, true), chargeJ: haveJ - startJ });
      }
      return updated(world, withMachine(vessel, part.instanceId, true));
    }

    case 'toggleRcs': {
      if (world.rules.rcsDisabled) return unchanged(world);
      const { rcsOff: _off, ...rest } = vessel;
      return updated(world, vessel.rcsOff ? rest : { ...rest, rcsOff: true });
    }

    case 'setPartStage': {
      // Only the vessel's own parts (a docked partner keeps its staging), and only stages not yet fired.
      const blueprint = moveToStage(vessel.blueprint, command.partId, command.move, vessel.nextStage);
      return blueprint === vessel.blueprint ? unchanged(world) : updated(world, { ...vessel, blueprint });
    }

    case 'firePart': {
      const own = vessel.blueprint.parts.find((part) => part.id === command.partId);
      if (!own || own.stage === undefined || own.stage < vessel.nextStage) return unchanged(world);
      const blueprint = moveToStage(vessel.blueprint, command.partId, { kind: 'insert', at: vessel.nextStage }, vessel.nextStage, false);
      const alone = { ...vessel, blueprint };
      return stage(withVessel(world, alone), alone, sim);
    }

    case 'setCrossfeed': {
      if (!vessel.blueprint.parts.some((part) => part.id === command.partId)) return unchanged(world);
      const blueprint = setCrossfeed(vessel.blueprint, sim.catalog, command.partId, command.on);
      return blueprint === vessel.blueprint ? unchanged(world) : updated(world, { ...vessel, blueprint });
    }

    case 'toggleLights': {
      // Lights are overlay parts: they are among the mass parts, not the stacked ones.
      if (!massParts(vesselAssembly(vessel, sim.catalog)).some((part) => part.def.light)) return unchanged(world);
      const { lightsOn: _on, ...rest } = vessel;
      return updated(world, vessel.lightsOn ? rest : { ...rest, lightsOn: true });
    }

    case 'plantFlag': {
      if (vessel.motion.kind !== 'landed' || vessel.bodyId === sim.bodies.homeId) return unchanged(world);
      // Planted a few metres to the side, so the vessel does not hide it.
      const flag = { bodyId: vessel.bodyId, longitudeRad: vessel.motion.longitudeRad + FLAG_OFFSET_M / getBody(sim.bodies, vessel.bodyId).radiusM, name: vessel.name, timeS: world.timeS };
      return { world: { ...world, flags: [...(world.flags ?? []), flag] }, events: [] };
    }

    case 'actionGroup':
      return actionGroup(world, vessel, command.group, sim);

    case 'toggleLegs': {
      if (!hasLegs(vesselAssembly(vessel, sim.catalog))) return unchanged(world);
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
  // A docked vessel, or one with a part lying on its side, separates through the splitter, which does not assume a stack.
  if (vessel.docked.length > 0 || vesselAssembly(vessel, sim.catalog).allParts.some((part) => part.turns !== undefined && part.dockTurned !== true)) return stageMerged(world, vessel, sim);
  const firing = nextStageToFire(vessel.blueprint, vessel.nextStage);
  if (firing === null) return unchanged(world);
  const inStage = (partOf: (def: PartDef) => unknown) =>
    vessel.blueprint.parts.filter((part) => part.stage === firing && partOf(sim.catalog.parts[part.partId]!));

  const inflatableTanks = inStage((def) => def.tank?.inflatable).filter((part) => !isInflated(part));
  const otherStageParts = inStage(
    (def) => def.decoupler || def.radialDecoupler || def.launchClamp || def.fairing || def.heatShield?.inflatedDiameterM || def.engine || def.parachute,
  );
  if (inflatableTanks.length > 0 && otherStageParts.length === 0) {
    const refusal = inflateBlocker(vessel, world.timeS, sim);
    if (refusal) {
      return { world, events: [{ type: 'inflateRefused', timeS: world.timeS, vesselId: vessel.id, partId: inflatableTanks[0]!.id, ...refusal }] };
    }
  }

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

  // Launch clamps of this stage let go (Milestone UX): they stay on the pad, so they leave the vessel.
  const clamps = inStage((def) => def.launchClamp).map((part) => part.id);
  if (clamps.length > 0) {
    kept = { ...kept, blueprint: { ...kept.blueprint, parts: kept.blueprint.parts.filter((part) => !clamps.includes(part.id)) } };
    current = withVessel(current, kept);
  }

  // Fairings of this stage are jettisoned (Milestone 10): the shell is dropped and what it covered meets the air.
  const fairings = inStage((def) => def.fairing).map((part) => part.id);
  if (fairings.length > 0) {
    kept = { ...kept, blueprint: { ...kept.blueprint, parts: kept.blueprint.parts.filter((part) => !fairings.includes(part.id)) } };
    current = withVessel(current, kept);
  }

  // Inflatable heat shields of this stage inflate (Milestone 12t): their part's size follows `params.inflated`.
  const shields = inStage((def) => def.heatShield?.inflatedDiameterM).map((part) => part.id);
  // Inflatable tanks (Milestone F) inflate only in vacuum and at or below the dynamic pressure limit.
  const keptTanks = inflatableTanks.filter((tank) => kept.blueprint.parts.some((part) => part.id === tank.id));
  const tankRefusal = keptTanks.length > 0 ? inflateBlocker(kept, current.timeS, sim) : null;
  if (tankRefusal) {
    events.push({ type: 'inflateRefused', timeS: current.timeS, vesselId: vessel.id, partId: keptTanks[0]!.id, ...tankRefusal });
  } else if (keptTanks.length > 0) {
    events.push({ type: 'tankInflated', timeS: current.timeS, vesselId: vessel.id, partId: keptTanks[0]!.id });
  }
  const toInflate = tankRefusal ? shields : [...shields, ...keptTanks.map((part) => part.id)];
  if (toInflate.length > 0) {
    kept = { ...kept, blueprint: { ...kept.blueprint, parts: kept.blueprint.parts.map((part) => (toInflate.includes(part.id) ? inflatedPart(part) : part)) } };
    current = withVessel(current, kept);
  }

  const lit = fireableEngines(assemble(kept.blueprint, sim.catalog))
    .filter(({ part }) => part.stage === firing)
    .map(({ part }) => part.instanceId);
  // In a game with ignition failures some of them do not light: they are switched off (the player may switch them on to try again).
  const failed = failedIgnitions(vessel.id, lit, firing, world.rules);
  if (failed.length > 0) {
    kept = { ...kept, disabledEngines: [...new Set([...kept.disabledEngines, ...failed])] };
    current = withVessel(current, kept);
    for (const partId of failed) events.push({ type: 'engineFailed', timeS: world.timeS, vesselId: vessel.id, partId, cause: 'ignition' });
  }
  const working = lit.filter((id) => !failed.includes(id));
  if (working.length > 0) {
    events.push({ type: 'engineIgnited', timeS: world.timeS, vesselId: vessel.id, engineId: working[0]!, engineIds: working });
  }

  // A parachute waits, and opens by itself when it is low, descending and slow enough (see advanceVessel).
  if (inStage((def) => def.parachute).length > 0 && kept.parachute.status === 'stowed') {
    kept = { ...kept, parachute: { status: 'armed' } };
    current = withVessel(current, kept);
    events.push({ type: 'parachuteArmed', timeS: world.timeS, vesselId: vessel.id });
  }
  return { world: current, events };
}

/**
 * The vessel with one owner's record changed: the vessel's own (for a part
 * with no dock prefix) or a docked partner's (Milestone 7b). `change` gets
 * that owner's record and the part's own id there.
 */
function withOwner<T extends Pick<VesselState, 'blueprint' | 'disabledEngines'>>(vessel: VesselState, mergedId: string, change: (owner: T, id: string) => T): VesselState {
  const at = mergedId.indexOf(DOCK_SEPARATOR);
  if (at < 0) return change(vessel as unknown as T, mergedId) as unknown as VesselState;
  const dockId = mergedId.slice(0, at);
  const id = mergedId.slice(at + 1);
  return { ...vessel, docked: vessel.docked.map((dock) => (dock.dockId === dockId ? { ...dock, partner: change(dock.partner as unknown as T, id) as unknown as typeof dock.partner } : dock)) };
}

/**
 * Undocking (Milestone 7b step B5): the vessel splits at that dock, and the
 * two halves are pushed apart at the port's face along its facing, so the
 * faces part at twice `undockSpeedMS`. The flown half keeps its id; the other
 * gets back the identity of the vessel it arrived as. Refused while an
 * engine or RCS fires (the two would dock again at once) and for a port that
 * is not docked; nothing happens on rails or on the ground.
 */
function undock(world: WorldState, vessel: VesselState, portId: string, sim: SimContext): CommandResult {
  if (vessel.motion.kind !== 'physics' || thrusting(vessel, sim)) return unchanged(world);
  const assembly = vesselAssembly(vessel, sim.catalog);
  const dock = (assembly.docks ?? []).find((candidate) => candidate.hostPortId === portId || candidate.portId === portId);
  if (!dock) return unchanged(world);
  const port = assembly.allParts.find((part) => part.instanceId === dock.hostPortId)!;
  const facing = portFacing({ ...assembly, docks: [] }, port);
  if (!facing) return unchanged(world);
  const face = faceCentre(port, facing);
  const normal = { up: { along: 1, across: 0 }, down: { along: -1, across: 0 }, left: { along: 0, across: 1 }, right: { along: 0, across: -1 } }[facing];
  const split = splitVessel(world, vessel, { decouplerIds: [], undock: dock }, [], sim, {
    fromPartId: dock.hostPortId,
    toPartId: dock.portId,
    at: face,
    normal,
    speedMS: 2 * sim.catalog.tuning.docking.undockSpeedMS,
  });
  if (split.pieces.length !== 2) return unchanged(world);
  const partner = split.pieces[1]!;
  return { world: split.world, events: [{ type: 'undocked', timeS: world.timeS, vesselId: vessel.id, partnerId: partner.id, partnerName: partner.name }] };
}

/**
 * The stage key on a docked vessel (Milestone 7b): the next owner with a
 * stage left fires it (the vessel's own first, then each partner's), with the
 * same three steps and events as for any vessel. Its decouplers separate
 * through the splitter, wherever in the merged vessel they are.
 */
/** How far beside the vessel a flag is planted (m) (Milestone UX). */
const FLAG_OFFSET_M = 8;

/**
 * An action group (Milestone UX): the flown vessel's own parts in group `group` act. Engines switch off if any is on, else on;
 * legs deploy or stow; parachutes arm; inflatable shields inflate; lights switch. A docked partner's groups are not used.
 */
function actionGroup(world: WorldState, vessel: VesselState, group: number, sim: SimContext): CommandResult {
  const members = vessel.blueprint.parts.filter((part) => part.group === group);
  if (members.length === 0) return unchanged(world);
  const defOf = (part: (typeof members)[number]) => sim.catalog.parts[part.partId]!;
  let current = world;
  const events: SimEvent[] = [];
  const apply = (command: Command): void => {
    const result = applyCommand(current, command, sim);
    current = result.world;
    events.push(...result.events);
  };
  const engines = members.filter((part) => defOf(part).engine);
  if (engines.length > 0) {
    const anyOn = engines.some((part) => !vessel.disabledEngines.includes(part.id));
    for (const part of engines) apply({ type: 'setEngineEnabled', partId: part.id, enabled: !anyOn });
  }
  if (members.some((part) => defOf(part).leg)) apply({ type: 'toggleLegs' });
  if (members.some((part) => defOf(part).light)) apply({ type: 'toggleLights' });
  const shields = members.filter((part) => defOf(part).heatShield?.inflatedDiameterM).map((part) => part.id);
  const inflatableTanks = members.filter((part) => defOf(part).tank?.inflatable && !isInflated(part));
  let flown = findVessel(current, vessel.id)!;
  const tankRefusal = inflatableTanks.length > 0 ? inflateBlocker(flown, current.timeS, sim) : null;
  if (tankRefusal) {
    events.push({ type: 'inflateRefused', timeS: current.timeS, vesselId: vessel.id, partId: inflatableTanks[0]!.id, ...tankRefusal });
  } else if (inflatableTanks.length > 0) {
    events.push({ type: 'tankInflated', timeS: current.timeS, vesselId: vessel.id, partId: inflatableTanks[0]!.id });
  }
  const toInflate = tankRefusal ? shields : [...shields, ...inflatableTanks.map((part) => part.id)];
  if (toInflate.length > 0) {
    flown = { ...flown, blueprint: { ...flown.blueprint, parts: flown.blueprint.parts.map((part) => (toInflate.includes(part.id) ? inflatedPart(part) : part)) } };
    current = withVessel(current, flown);
  }
  if (members.some((part) => defOf(part).parachute) && flown.parachute.status === 'stowed') {
    current = withVessel(current, { ...flown, parachute: { status: 'armed' } });
    events.push({ type: 'parachuteArmed', timeS: world.timeS, vesselId: vessel.id });
  }
  return { world: current, events };
}

/** A blueprint part with an inflatable shield inflated (Milestone 12t). */
const inflatedPart = <T extends { readonly params?: Record<string, unknown> }>(part: T): T => ({ ...part, params: { ...(part.params ?? {}), inflated: true } });
const isInflated = (part: { readonly params?: Record<string, unknown> }): boolean => part.params?.inflated === true;

function stageMerged(world: WorldState, vessel: VesselState, sim: SimContext): CommandResult {
  const owner = nextStageOwner(vessel);
  if (!owner) return unchanged(world);
  const parts = (partOf: (def: PartDef) => unknown) =>
    owner.holder.blueprint.parts.filter((part) => part.stage === owner.stage && partOf(sim.catalog.parts[part.partId]!)).map((part) => owner.prefix + part.id);
  const inflatableTanks = owner.holder.blueprint.parts
    .filter((part) => part.stage === owner.stage && sim.catalog.parts[part.partId]?.tank?.inflatable && !isInflated(part))
    .map((part) => owner.prefix + part.id);
  const otherStageParts = parts(
    (def) => def.decoupler || def.radialDecoupler || def.launchClamp || def.fairing || def.heatShield?.inflatedDiameterM || def.engine || def.parachute,
  );
  if (inflatableTanks.length > 0 && otherStageParts.length === 0) {
    const refusal = inflateBlocker(vessel, world.timeS, sim);
    if (refusal) {
      return { world, events: [{ type: 'inflateRefused', timeS: world.timeS, vesselId: vessel.id, partId: inflatableTanks[0]!, ...refusal }] };
    }
  }
  let kept = advanceOwner(vessel, owner);
  let current = withVessel(world, kept);
  const events: SimEvent[] = [];

  const decouplers = parts((def) => def.decoupler || def.radialDecoupler);
  if (decouplers.length > 0) {
    const split = splitVessel(current, kept, { decouplerIds: decouplers }, decouplerPushes(kept, decouplers, sim), sim);
    current = split.world;
    events.push(...split.events);
    kept = findVessel(current, vessel.id)!;
  }

  // Fairings of this stage are jettisoned (Milestone 10), and launch clamps let go (Milestone UX), wherever in the merged vessel they are.
  for (const fairingId of parts((def) => def.fairing || def.launchClamp)) {
    kept = withOwner(kept, fairingId, (holder, id) => ({ ...holder, blueprint: { ...holder.blueprint, parts: holder.blueprint.parts.filter((part) => part.id !== id) } }));
    current = withVessel(current, kept);
  }

  for (const shieldId of parts((def) => def.heatShield?.inflatedDiameterM)) {
    kept = withOwner(kept, shieldId, (holder, id) => ({ ...holder, blueprint: { ...holder.blueprint, parts: holder.blueprint.parts.map((part) => (part.id === id ? inflatedPart(part) : part)) } }));
    current = withVessel(current, kept);
  }

  const keptTanks = inflatableTanks.filter((tankId) => {
    const found = partOwner(kept, tankId);
    return found != null && found.holder.blueprint.parts.some((part) => part.id === found.id);
  });
  const tankRefusal = keptTanks.length > 0 ? inflateBlocker(kept, current.timeS, sim) : null;
  if (tankRefusal) {
    events.push({ type: 'inflateRefused', timeS: current.timeS, vesselId: vessel.id, partId: keptTanks[0]!, ...tankRefusal });
  } else {
    if (keptTanks.length > 0) events.push({ type: 'tankInflated', timeS: current.timeS, vesselId: vessel.id, partId: keptTanks[0]! });
    for (const tankId of keptTanks) {
      kept = withOwner(kept, tankId, (holder, id) => ({ ...holder, blueprint: { ...holder.blueprint, parts: holder.blueprint.parts.map((part) => (part.id === id ? inflatedPart(part) : part)) } }));
      current = withVessel(current, kept);
    }
  }

  // The owner's engines of this stage that can fire, by their ids in the vessel as it is now.
  const prefix = prefixOfOwner(kept, owner.ownerId);
  const ownerStage = (id: string) => partOwner(kept, id)?.holder.blueprint.parts.find((part) => part.id === partOwner(kept, id)!.id)?.stage;
  const lit =
    prefix === null
      ? []
      : fireableEngines(vesselAssembly(kept, sim.catalog))
          .filter(({ part }) => ownedBy(part.instanceId, prefix) && ownerStage(part.instanceId) === owner.stage)
          .map(({ part }) => part.instanceId);
  if (lit.length > 0) events.push({ type: 'engineIgnited', timeS: world.timeS, vesselId: vessel.id, engineId: lit[0]!, engineIds: lit });

  // One parachute state for the whole vessel: any of its parachutes arms it.
  if (parts((def) => def.parachute).length > 0 && kept.parachute.status === 'stowed') {
    kept = { ...kept, parachute: { status: 'armed' } };
    current = withVessel(current, kept);
    events.push({ type: 'parachuteArmed', timeS: world.timeS, vesselId: vessel.id });
  }
  return { world: current, events };
}

/** Sets (or clears) the flown vessel's "warp to" target and starts warping towards it. */
/**
 * A "warp to" another vessel's event, with nothing flown (the tracking
 * station). It stops `warpStopBeforeEventS` before the event, or
 * `warpStopBeforeImpactS` before an impact; refused for a vessel that is
 * missing, debris or landed, a time too soon to stop before, and a time after
 * the vessel reaches the air or the ground (it would be lost first, and warp
 * would never stop for it).
 */
function setEventWarpTarget(world: WorldState, vesselId: string, eventS: number, sim: SimContext): CommandResult {
  const refuse = (reason: WarpRefusedReason): CommandResult => ({ world, events: [{ type: 'warpRefused', timeS: world.timeS, vesselId, reason }] });
  if (world.activeVesselId !== null) return refuse('flying');
  const vessel = findVessel(world, vesselId);
  if (!vessel || vessel.isDebris) return unchanged(world);
  if (vessel.motion.kind === 'landed') return refuse('landed');
  const tuning = sim.catalog.tuning;
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r, v } = vesselKinematics(vessel, world.timeS, sim);
  // The vessel's own next event, found afresh (rails warp's cached answer is left alone).
  const own = findNextEvent({ r, v }, body, world.timeS, sim.bodies, { clearanceM: groundClearanceM(vessel, sim), searchOrbits: tuning.encounterSearchOrbits }).event;
  const lostAtS = own && (own.kind === 'atmosphereEntry' || own.kind === 'impact') ? world.timeS + own.inS : Infinity;
  if (eventS > lostAtS + 1e-6) return refuse('lostFirst');
  const lead = own?.kind === 'impact' && Math.abs(eventS - lostAtS) <= 1e-6 ? Math.max(tuning.warpStopBeforeImpactS, tuning.warpStopBeforeEventS) : tuning.warpStopBeforeEventS;
  const stopS = eventS - lead;
  if (!(stopS > world.timeS)) return refuse('notAhead');
  const aimed: WorldState = { ...world, warpTarget: { vesselId, kind: 'event', timeS: stopS } };
  return setWarp(aimed, warpToIndex(tuning), sim);
}

function setWarpTarget(world: WorldState, kind: Exclude<WarpTargetKind, 'event'> | null, pointTimeS: number | null, sim: SimContext): CommandResult {
  if (kind === null) return unchanged(world.warpTarget ? { ...world, warpTarget: null } : world);
  const vessel = activeVessel(world);
  if (!vessel) return unchanged(world);
  const found = warpTargetTime(vessel, kind, world.timeS, pointTimeS, sim);
  if ('refused' in found) return { world, events: [{ type: 'warpRefused', timeS: world.timeS, vesselId: vessel.id, reason: found.refused }] };
  const aimed: WorldState = { ...world, warpTarget: { vesselId: vessel.id, kind, timeS: found.timeS } };
  return setWarp(aimed, warpToIndex(sim.catalog.tuning), sim);
}

/** Whether a burn program's numbers make sense (2026-12-05): finite targets, a positive Δv; a flight plan's steps (2026-12-17). */
function validProgram(program: BurnProgram, sim: SimContext): boolean {
  switch (program.kind) {
    case 'plan':
      return validPlan(program, sim.bodies);
    case 'node':
    case 'circularize':
      return true;
    case 'apoapsis':
    case 'periapsis':
      return Number.isFinite(program.altitudeM);
    case 'deltaV':
      return Number.isFinite(program.leftMS) && program.leftMS > 0;
    case 'flipBurn':
      return (
        (program.cruiseMS === undefined || (Number.isFinite(program.cruiseMS) && program.cruiseMS > 0)) &&
        (program.accelMS2 === undefined || (Number.isFinite(program.accelMS2) && program.accelMS2 > 0)) &&
        // Milestone R: set by the program itself on a trip to another star, never asked for.
        program.interstellar === undefined
      );
  }
}

/** Whether a program flies a flip and burn (alone or as a plan's step) to a body of another star than the ship's (2026-12-19). */
function toAnotherStar(bodyId: string, program: BurnProgram, sim: SimContext): boolean {
  if (program.kind === 'flipBurn') return interstellarTrip(sim.bodies, bodyId, program.bodyId);
  if (program.kind !== 'plan') return false;
  return program.steps.some((step) => step.kind === 'program' && step.program.kind === 'flipBurn' && interstellarTrip(sim.bodies, bodyId, step.program.bodyId));
}
