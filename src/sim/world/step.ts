import { inAtmosphere } from '../bodies/atmosphere';
import { beamsOn } from './laserLight';
import { heightAboveGroundM } from '../bodies/terrain';
import { getBody } from '../bodies/system';
import { FIXED_DT_S } from '../constants';
import { isTargetMode } from '../flight/sas';
import { advanceVessel } from './advanceVessel';
import { engineChargeDrawW, stepFusionEngines } from './fusionIgnition';
import { advanceCharge, chargeOf, controlLost } from './charge';
import { allTrapsFail, annihilate, carriesTraps, heldTraps, lostTraps, overloadedTraps, trapDrawW, type HeldTrap, type TrapFailure } from './annihilation';
import { powerSummary } from '../power/summary';
import { advanceMachines, carriesMachines } from './antimatterUpkeep';
import { upkeepFuel } from './fuelUpkeep';
import { countProgramStep, steerProgram, withoutProgram } from './burnProgram';
import { vesselAssembly } from '../vessel/merged';
import { massProps } from '../vessel/massProps';
import { bodyRotationAt, longitudeAt } from '../bodies/rotation';
import { lowestCorner } from '../flight/contact';
import { contactShape, hasLegs } from '../vessel/massProps';
import { legsOut } from './legs';
import { reachM, resolveContacts, type ContactBody } from './collision';
import { attract, capture } from './capture';
import { shutdowns } from './reliability';
import { targetReadouts } from './target';
import { applyCommand, type Command } from './commands';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { pinLanded, toPhysics, toRails, unpinLanded } from './rails';
import { splitVessel } from './split';
import { changeBody, soiChangedEvent, soiTarget } from './soi';
import { DOCK_SEPARATOR, type VesselState, type WorldState } from './state';
import { clockRateNow, spanClockRate } from './shipClock';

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
  let nextVesselNumber = current.nextVesselNumber;
  // Milestone A: traps that fail this step, and the vessels with filled traps as they were before it (for the load check).
  const failures: TrapFailure[] = [];
  const trapVesselsBefore = new Map<string, VesselState>();
  for (const vessel of current.vessels) {
    // Only the flown vessel has a target, and only its target modes look for it.
    const aim = vessel.id === activeVesselId && isTargetMode(vessel.sasMode) ? (targetReadouts(current, sim)?.bearingRad ?? null) : null;
    // No RCS in this game (a rule chosen at creation): every vessel has it switched off.
    const unlocked = current.rules.rcsDisabled && !vessel.rcsOff ? { ...vessel, rcsOff: true as const } : vessel;
    // A burn program (2026-12-05) sets the flown vessel's nose and throttle for the step; any other vessel is the same object.
    const programmed = vessel.id === activeVesselId && unlocked.burnProgram ? steerProgram(unlocked, current.timeS, FIXED_DT_S, sim, false) : null;
    if (programmed) events.push(...programmed.events);
    const unlit = programmed ? programmed.vessel : unlocked;
    // Fusion engines light, spool up and go cold (Milestone F) before the step burns them; a vessel without one is the same object.
    const lit = stepFusionEngines(unlit, vesselAssembly(unlit, sim.catalog), current.timeS, current.rules.infinitePropellant === true, clockRateNow(unlit, current.timeS, sim));
    events.push(...lit.events);
    const given = lit.vessel;
    const traps: readonly HeldTrap[] | null = carriesTraps(given, sim) ? heldTraps(given, vesselAssembly(given, sim.catalog)) : null;
    if (traps && traps.length > 0) trapVesselsBefore.set(given.id, given);
    // Milestone I: laser light on a light sail (none for every other vessel).
    const beams = given.laserLit ? beamsOn(given, current, current.timeS, sim) : [];
    const moved = advanceVessel(given, current.timeS, FIXED_DT_S, sim, aim, current.rules, beams);
    // Fusion fuel boils off and scoops collect (Milestone F); a vessel without fusion tanks comes back the same object.
    const counted = moved.vessel && moved.vessel.burnProgram ? { ...moved, vessel: countProgramStep(given, moved.vessel, FIXED_DT_S, sim) } : moved;
    // Milestone R: fuel, charge and power run on the vessel's own clock over the step (rate 1 below the threshold).
    const rate = counted.vessel ? spanClockRate(given, counted.vessel, FIXED_DT_S) : 1;
    const upkept = counted.vessel ? { ...counted, vessel: upkeepFuel(counted.vessel, current.timeS, current.timeS + FIXED_DT_S, sim, rate) } : counted;
    // Milestone A: rings, power plants and antimatter reactors run over the step's ship time; a vessel without them is untouched.
    const run = upkept.vessel && carriesMachines(upkept.vessel, sim) ? advanceMachines(upkept.vessel, vesselAssembly(upkept.vessel, sim.catalog), current.timeS + FIXED_DT_S, FIXED_DT_S * rate, sim) : null;
    const stepped = run ? { ...upkept, vessel: run.vessel, events: [...upkept.events, ...run.events] } : upkept;
    const busW = run ? run.busW : 0;
    // Charge (Milestone 9): every vessel with power parts brings its pool up to the end of the step; others come back untouched.
    const steppedAssembly = stepped.vessel ? vesselAssembly(stepped.vessel, sim.catalog) : null;
    // Milestone A: filled traps draw on the bus too, even on debris (whose charge otherwise stands still); they fail when it is empty.
    const trapW = traps && stepped.vessel ? trapDrawW(stepped.vessel, steppedAssembly!) : 0;
    const powered = stepped.vessel
      ? trapW > 0 || busW !== 0
        ? chargeTraps(stepped.vessel, steppedAssembly!, current.timeS, sim, engineChargeDrawW(stepped.vessel, steppedAssembly!) + trapW - busW, rate)
        : advanceCharge(stepped.vessel, steppedAssembly!, current.timeS, current.timeS + FIXED_DT_S, sim, engineChargeDrawW(stepped.vessel, steppedAssembly!), rate)
      : null;
    if (powered && trapW > 0 && chargeOf(powered, powerSummary(steppedAssembly!).capacityJ) <= 0) failures.push(...allTrapsFail(powered, 'power', current.timeS + FIXED_DT_S, sim));
    // A probe that has just gone dark turns its SAS off, so that its wheels stop costing what the sun cannot cover; the player turns it on again (Milestone 9).
    const charged = powered && powered.sasMode !== 'off' && controlLost(powered, vesselAssembly(powered, sim.catalog)) ? { ...powered, sasMode: 'off' as const } : powered;
    // Random engine shutdowns (a rule chosen at creation): a burning engine may switch itself off this step.
    const failing = charged && current.rules.engineShutdownPerHour ? shutdowns(charged, current.timeS, FIXED_DT_S, current.rules, sim) : null;
    const reliable = failing && failing.events.length > 0 ? failing.vessel : charged;
    if (failing) events.push(...failing.events);
    const advanced = reliable === stepped.vessel ? stepped : { ...stepped, vessel: reliable };
    events.push(...advanced.events);
    if (advanced.vessel && advanced.cutAt !== undefined) {
      // A joint or part gave way (Milestone 10): the vessel splits there; what hung beyond it flies off as debris.
      const timeAfterS = current.timeS + FIXED_DT_S;
      const split = splitVessel({ ...current, timeS: timeAfterS, vessels: [advanced.vessel], nextVesselNumber }, advanced.vessel, { decouplerIds: [advanced.cutAt] }, [], sim);
      nextVesselNumber = split.world.nextVesselNumber;
      // The flown piece may now be another one (a docked vessel flown from a partner's capsule).
      if (vessel.id === activeVesselId) activeVesselId = split.world.activeVesselId;
      let pieces = capsuleStays(split.pieces, sim);
      // Broken on the ground (2026-12-01): the piece holding the broken part is destroyed where it hit, and what is left is brought
      // down onto the ground (it would otherwise fall the broken part's length and hit harder than the crumple left it).
      const crashed = advanced.crashedAt;
      const holds = (piece: VesselState, id: string): boolean => piece.blueprint.parts.some((part) => part.id === id || id.endsWith(`${DOCK_SEPARATOR}${part.id}`));
      const brokenPiece = crashed === undefined ? undefined : pieces.find((piece) => holds(piece, crashed));
      if (brokenPiece) {
        // With feet and hull points on the ground (2026-12-12) the rest simply falls on and meets the ground itself: moving it down
        // here would be a visible jump.
        const rigidGround = Boolean(sim.catalog.tuning.legs.ground);
        pieces = pieces.filter((piece) => piece !== brokenPiece).map((piece) => (rigidGround ? piece : settleOnGround(piece, timeAfterS, sim)));
        const body = getBody(sim.bodies, brokenPiece.bodyId);
        const at = vesselKinematics(brokenPiece, timeAfterS, sim);
        const flown = brokenPiece.id === activeVesselId;
        events.push({
          type: 'destroyed',
          timeS: timeAfterS,
          vesselId: brokenPiece.id,
          vesselName: brokenPiece.name,
          isDebris: !flown && brokenPiece.isDebris,
          bodyId: body.id,
          longitudeRad: longitudeAt(body, at.r, timeAfterS),
          cause: 'vertical speed',
          descentSpeedMS: 0,
          horizontalSpeedMS: 0,
          tiltRad: 0,
        });
        if (flown) activeVesselId = null;
      }
      if (traps && traps.length > 0) failures.push(...lostTraps(given, traps, pieces, current.timeS, sim));
      vessels.push(...pieces);
      // A break is not a staging: no "stage separated" message.
      events.push(...split.events.filter((event) => event.type !== 'stageSeparated'));
    } else if (advanced.vessel) {
      if (traps && traps.length > 0) failures.push(...lostTraps(given, traps, [advanced.vessel], current.timeS, sim));
      vessels.push(advanced.vessel);
    } else {
      if (traps && traps.length > 0) failures.push(...lostTraps(given, traps, [], current.timeS, sim));
      if (vessel.id === activeVesselId) activeVesselId = null;
    }
  }

  const timeS = current.timeS + FIXED_DT_S;
  // Two ports meeting slowly and straight dock (Milestone 7b); then vessels touching each other are answered.
  attract(vessels, activeVesselId, FIXED_DT_S, sim);
  capture(vessels, activeVesselId, timeS, sim, events);
  const beforeCollide = trapVesselsBefore.size > 0 ? vessels.filter((vessel) => trapVesselsBefore.has(vessel.id)) : [];
  activeVesselId = collide(vessels, activeVesselId, timeS, sim, events);
  for (const vessel of beforeCollide) {
    const after = vessels.find((candidate) => candidate.id === vessel.id);
    // Destroyed in a collision: its traps go with it; otherwise the step's load may have been too much for them.
    if (!after) failures.push(...allTrapsFail(vessel, 'destroyed', timeS, sim));
    else failures.push(...overloadedTraps(trapVesselsBefore.get(vessel.id)!, after, FIXED_DT_S, timeS, sim));
  }
  // The first landing on each body away from home is announced once.
  let landedOn = current.landedOn;
  for (const event of [...events]) {
    if (event.type !== 'landed' || event.bodyId === sim.bodies.homeId || landedOn.includes(event.bodyId)) continue;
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

  const managed = manageRange(vessels, activeVesselId, timeS, sim, events);
  // A vessel with filled traps lost unattended (into air or ground) sets them off where it was.
  if (managed.length < vessels.length) {
    const kept = new Set(managed.map((vessel) => vessel.id));
    for (const vessel of vessels) if (!kept.has(vessel.id) && carriesTraps(vessel, sim)) failures.push(...allTrapsFail(vessel, 'destroyed', timeS, sim));
  }
  activeVesselId = failures.length > 0 ? annihilate(managed, activeVesselId, failures, timeS, sim, events) : activeVesselId;

  return {
    world: { ...current, vessels: managed, activeVesselId, timeS, landedOn, nextVesselNumber },
    events,
  };
}

/**
 * Charge over one step for a vessel whose filled traps draw on it (Milestone A): as `advanceCharge`, but debris is counted too
 * (a dropped trap still drains its battery).
 */
function chargeTraps(vessel: VesselState, assembly: ReturnType<typeof vesselAssembly>, fromS: number, sim: SimContext, drawW: number, rate: number): VesselState {
  if (!vessel.isDebris) return advanceCharge(vessel, assembly, fromS, fromS + FIXED_DT_S, sim, drawW, rate);
  const charged = advanceCharge({ ...vessel, isDebris: false }, assembly, fromS, fromS + FIXED_DT_S, sim, drawW, rate);
  return { ...charged, isDebris: true };
}

/**
 * Contact between vessels in physics around the same body (Milestone 7b step
 * B3): every part of each is a box; parts moving toward each other stop
 * against each other with momentum kept. A vessel whose touching part met the
 * other faster than that part's crash tolerance is destroyed (both may be).
 * Vessels that do not touch are left exactly as they were. Mutates `vessels`
 * and `events`; returns the flown vessel's id (null once it is destroyed).
 */
function collide(vessels: VesselState[], activeVesselId: string | null, timeS: number, sim: SimContext, events: SimEvent[]): string | null {
  const flying = vessels.map((vessel, index) => ({ vessel, index })).filter(({ vessel }) => vessel.motion.kind === 'physics');
  if (flying.length < 2) return activeVesselId;
  const byBody = new Map<string, typeof flying>();
  for (const entry of flying) byBody.set(entry.vessel.bodyId, [...(byBody.get(entry.vessel.bodyId) ?? []), entry]);
  const destroyed = new Set<number>();
  for (const group of byBody.values()) {
    if (group.length < 2) continue;
    const bodies: ContactBody[] = group.map(({ vessel }) => {
      const motion = vessel.motion as Extract<VesselState['motion'], { kind: 'physics' }>;
      const assembly = vesselAssembly(vessel, sim.catalog);
      const props = massProps(assembly, vessel.propellant);
      return {
        r: motion.r,
        v: motion.v,
        angleRad: vessel.angleRad,
        rateRadS: vessel.angularRateRadS,
        massKg: props.massKg,
        inertiaKgM2: props.inertiaKgM2,
        placed: { r: motion.r, angleRad: vessel.angleRad, assembly, comM: props.comM, comAcrossM: props.comAcrossM },
        reach: reachM(assembly, props),
      };
    });
    const collisions = resolveContacts(bodies);
    if (collisions.length === 0) continue;
    // Only the vessels that took part change.
    const touched = new Set(collisions.flatMap((collision) => [collision.a, collision.b]));
    for (const at of touched) {
      const body = bodies[at]!;
      const { vessel, index } = group[at]!;
      vessels[index] = { ...vessel, motion: { kind: 'physics', r: body.r, v: body.v }, angularRateRadS: body.rateRadS };
    }
    for (const collision of collisions) {
      for (const [self, other, partId] of [
        [collision.a, collision.b, collision.contact.partA],
        [collision.b, collision.a, collision.contact.partB],
      ] as const) {
        const { vessel, index } = group[self]!;
        const part = bodies[self]!.placed.assembly.allParts.find((candidate) => candidate.instanceId === partId);
        if (!part || collision.closingSpeedMS <= part.def.crashToleranceMS || destroyed.has(index)) continue;
        destroyed.add(index);
        const body = getBody(sim.bodies, vessel.bodyId);
        const at = collision.contact.point;
        events.push({
          type: 'destroyed',
          timeS,
          vesselId: vessel.id,
          vesselName: vessel.name,
          isDebris: vessel.isDebris,
          bodyId: body.id,
          longitudeRad: longitudeAt(body, at, timeS),
          cause: 'collision',
          descentSpeedMS: 0,
          horizontalSpeedMS: 0,
          tiltRad: 0,
          collision: { closingSpeedMS: collision.closingSpeedMS, otherVesselId: group[other]!.vessel.id, at },
        });
      }
    }
  }
  if (destroyed.size === 0) return activeVesselId;
  let active = activeVesselId;
  for (const index of [...destroyed].sort((a, b) => b - a)) {
    if (vessels[index]!.id === active) active = null;
    vessels.splice(index, 1);
  }
  return active;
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
    return vessels.map(pinLanded).filter((vessel) => {
      if (vessel.motion.kind !== 'rails') return true;
      const body = getBody(sim.bodies, vessel.bodyId);
      const { r } = vesselKinematics(vessel, timeS, sim);
      const altitudeM = Math.hypot(r.x, r.y) - body.radiusM;
      // Milestone LF: the ground is the terrain below, not just the radius.
      const aboveGround = heightAboveGroundM(body, r, timeS) > 0;
      if (!inAtmosphere(body, altitudeM) && aboveGround) return true;
      events.push(lostEvent(vessel, timeS, aboveGround ? 'atmosphere' : 'impact'));
      return false;
    });
  }
  const activeR = vesselKinematics(active, timeS, sim).r;
  const rangeM = sim.catalog.tuning.physicsRangeM;

  const kept: VesselState[] = [];
  for (const vessel of vessels) {
    if (vessel.motion.kind === 'landed') {
      // Landed is only a label (save format 26): near the flown vessel (or flown itself) a landed vessel's physics runs on, and beyond
      // the physics range it is pinned where it stands, as before. One never flown (on the pad) or held by a launch clamp stays pinned.
      const near = vessel.id === activeVesselId || (vessel.bodyId === active.bodyId && Math.hypot(vesselKinematics(vessel, timeS, sim).r.x - activeR.x, vesselKinematics(vessel, timeS, sim).r.y - activeR.y) <= rangeM);
      kept.push(near ? unpinLanded(vessel, timeS, sim) : pinLanded(vessel));
      continue;
    }
    if (vessel.id === activeVesselId) {
      kept.push(vessel);
      continue;
    }
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r } = vesselKinematics(vessel, timeS, sim);
    const altitudeM = Math.hypot(r.x, r.y) - body.radiusM;
    const inRange = vessel.bodyId === active.bodyId && Math.hypot(r.x - activeR.x, r.y - activeR.y) <= rangeM;
    const inAir = inAtmosphere(body, altitudeM);

    if (vessel.motion.kind === 'physics') {
      // Milestone LF (B2.5): dropped stages falling through the air stay in physics, out to a much larger range, so they are
      // seen to fall and crash instead of vanishing 5 km away.
      const debrisFalling = vessel.isDebris && inAir && vessel.bodyId === active.bodyId && Math.hypot(r.x - activeR.x, r.y - activeR.y) <= (sim.catalog.tuning.debrisRangeM ?? rangeM);
      if (inRange || debrisFalling) kept.push(vessel);
      else if (!inAir) kept.push(toRails(vessel, timeS));
      else events.push(lostEvent(vessel, timeS, 'atmosphere'));
    } else if (inRange) {
      kept.push(toPhysics(vessel, timeS, sim));
    } else if (inAir || heightAboveGroundM(body, r, timeS) <= 0) {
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

/** Whether a vessel carries a command part (a capsule). */
const hasCommand = (vessel: VesselState, sim: SimContext): boolean => vessel.blueprint.parts.some((part) => sim.catalog.parts[part.partId]?.command !== undefined);

/**
 * After a part gave way (Milestone 10) the vessel the player flies is the one with the capsule, whichever side of the break
 * the first-placed part (the root) was on. When the kept piece has no capsule and another piece has, the two swap identity:
 * the capsule's piece becomes the vessel (id, name, controls, plans) and the old kept piece becomes debris.
 */
function capsuleStays(pieces: readonly VesselState[], sim: SimContext): VesselState[] {
  const kept = pieces[0];
  if (!kept || hasCommand(kept, sim)) return [...pieces];
  const at = pieces.findIndex((piece, index) => index > 0 && hasCommand(piece, sim));
  if (at < 0) return [...pieces];
  const piece = pieces[at]!;
  const flown: VesselState = {
    ...piece,
    id: kept.id,
    name: kept.name,
    isDebris: kept.isDebris,
    throttle: kept.throttle,
    steer: kept.steer,
    translate: kept.translate,
    sasMode: kept.sasMode,
    sasHoldAngleRad: kept.sasHoldAngleRad,
    velocityReference: kept.velocityReference,
    nodes: kept.nodes,
    records: kept.records,
    fundedShare: kept.fundedShare,
    launchedAtS: kept.launchedAtS,
    nextStage: kept.nextStage,
    ...(kept.burnProgram ? { burnProgram: kept.burnProgram } : {}),
  };
  const debris: VesselState = withoutProgram({ ...kept, id: piece.id, name: piece.name, isDebris: true, throttle: 0, sasMode: 'off', nodes: [], records: [] });
  return pieces.map((candidate, index) => (index === 0 ? flown : index === at ? debris : candidate));
}

/**
 * A piece left above the ground by a part broken under it (2026-12-01): moved straight down until its lowest point touches, if that
 * is within 4 m. Its speed is kept, so the next step judges the touchdown at the speed the crumple left it.
 */
function settleOnGround(piece: VesselState, timeS: number, sim: SimContext): VesselState {
  if (piece.motion.kind !== 'physics') return piece;
  const body = getBody(sim.bodies, piece.bodyId);
  const assembly = vesselAssembly(piece, sim.catalog);
  const props = massProps(assembly, piece.propellant);
  const out = hasLegs(assembly) && legsOut(piece.legs, timeS, sim.catalog.tuning);
  const { r, v } = piece.motion;
  const gapM = lowestCorner(body, r, piece.angleRad, contactShape(assembly, props, out), bodyRotationAt(body, timeS)).altitudeM;
  if (gapM <= 0 || gapM > 4) return piece;
  const radius = Math.hypot(r.x, r.y);
  const down = (radius - gapM) / radius;
  return { ...piece, motion: { kind: 'physics', r: { x: r.x * down, y: r.y * down }, v } };
}
