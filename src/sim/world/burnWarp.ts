import { getBody, bodyStateAt } from '../bodies/system';
import { beamsOn } from './laserLight';
import { physicsPulsarFailureInS } from './pulsarBeam';
import { fieldPushing, fieldPushN } from './fieldParams';
import { FIXED_DT_S } from '../constants';
import { sasTarget } from '../flight/sas';
import { vesselAssembly } from '../vessel/merged';
import { advanceVessel, engineStatus, netThrustN, rcsFiring } from './advanceVessel';
import { massProps } from '../vessel/massProps';
import { engineChargeDrawW, stepFusionEngines } from './fusionIgnition';
import { fusionShare, hotFusionEngines, radiatorThrottleLimit } from './fusionEngine';
import { extendedSet } from '../power/summary';
import { advanceCharge, powerReadout } from './charge';
import { carriesTraps, trapDrawW } from './annihilation';
import { advanceMachines, carriesMachines } from './antimatterUpkeep';
import { upkeepFuel } from './fuelUpkeep';
import { countProgramStep, steerProgram, withoutProgram } from './burnProgram';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { railsBlocker } from './rails';
import { changeBody, soiChangedEvent, soiTarget } from './soi';
import { NO_TRANSLATE, type VesselState, type WorldState } from './state';
import { clockRateNow, spanClockRate } from './shipClock';
import { gammaOf } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { fullMassFlowKgS } from '../vessel/engine';

/**
 * Burn warp (Milestone F): the flown vessel keeps thrusting while time runs faster than the engines' 4× limit, as long as
 * every engine burning is marked `burnWarp` (fusion drives, the ion engine). At the physics levels above 4× (8×, 16×) it is
 * ordinary physics, every fixed step taken. At the rails levels it is stepped here: the same `advanceVessel` as a physics
 * step, with a longer step chosen from the vessel's state (a small share of its local orbital time scale, shorter near a
 * sphere-of-influence edge or the top of an atmosphere), and its attitude held where SAS points (no turning in between).
 * Every other vessel stays on rails. Burn warp needs vacuum: it ends at the top of an atmosphere, and with the burn.
 */

/**
 * True when the vessel is burning, and only engines that may burn in burn warp, with no RCS firing. A fusion engine still spooling
 * up, or held back by its radiators, keeps the warp at 4× (Milestone F): the ramp is flown in physics.
 */
export function burnWarpOnly(vessel: VesselState, sim: SimContext): boolean {
  if (vessel.motion.kind !== 'physics' || vessel.isDebris) return false;
  const assembly = vesselAssembly(vessel, sim.catalog);
  const status = engineStatus(vessel, assembly);
  // Milestone I: with no engine burning, a ramjet or magnetic sail between the stars, or light on a sail, may be burn-warped.
  if (!status.burning) return !rcsFiring(vessel, assembly, sim.catalog.tuning) && fieldPushing(vessel, sim);
  if (rcsFiring(vessel, assembly, sim.catalog.tuning)) return false;
  if (!status.burningEngines.every((burning) => burning.engine.part.def.engine?.burnWarp === true)) return false;
  if (!status.burningEngines.some((burning) => burning.engine.part.def.engine?.fusion)) return true;
  if (status.burningEngines.some((burning) => burning.engine.part.def.engine?.fusion && fusionShare(vessel.fusion, burning.engine.part.instanceId) < 1)) return false;
  return radiatorThrottleLimit(assembly, hotFusionEngines(vessel.fusion), extendedSet(vessel.panels)) >= 1;
}

/** Why the flown vessel cannot be in rails-level burn warp now, or null when it can. */
export function burnWarpBlocker(vessel: VesselState, sim: SimContext): 'engines' | 'atmosphere' | 'parachute' | null {
  if (!sim.catalog.tuning.fusion || !burnWarpOnly(vessel, sim)) return 'engines';
  if (vessel.parachute.status === 'deployed') return 'parachute';
  // The air (and the day-side heat zone) is judged as for rails warp, with the engines left out.
  if (railsBlocker(withoutProgram({ ...vessel, throttle: 0, translate: NO_TRANSLATE }), sim) === 'atmosphere') return 'atmosphere';
  return null;
}

/** Milestone R: between the stars (the space body, no gravity) burn warp follows the free-space rules of `tuning.relativity`. */
export const inFreeSpace = (vessel: VesselState, sim: SimContext): boolean =>
  sim.catalog.tuning.relativity !== undefined && getBody(sim.bodies, vessel.bodyId).isSpace;

/** The fastest burn warp may run for this vessel (×): today's cap, or the free-space one between the stars (Milestone R). */
export function burnWarpMaxFactor(vessel: VesselState, sim: SimContext): number {
  return inFreeSpace(vessel, sim) ? sim.catalog.tuning.relativity!.freeSpaceBurnMaxFactor : sim.catalog.tuning.fusion!.burnWarp.maxFactor;
}

/**
 * Milestone R: the step between the stars. With no gravity the path is a function of the push alone, so a step only has to follow
 * the change of mass (at most `freeSpaceMaxMassShare` of it burned; none with infinite propellant, where the mass does not change)
 * and of speed (at most `freeSpaceMaxRapidityStep` of rapidity), up to `freeSpaceMaxStepS` of the crew's time.
 */
function freeSpaceStepS(vessel: VesselState, sim: SimContext, infinitePropellant: boolean): number {
  const relativity = sim.catalog.tuning.relativity!;
  if (vessel.motion.kind !== 'physics') return FIXED_DT_S;
  const { v } = vessel.motion;
  const gamma = gammaOf(Math.hypot(v.x, v.y));
  // The cap is a day of the crew's time (dτ = dt/γ), as warp follows the crew's clock (R4).
  let stepS = relativity.freeSpaceMaxStepS * gamma;
  const assembly = vesselAssembly(vessel, sim.catalog);
  const burning = engineStatus(vessel, assembly).burningEngines;
  const thrustN = Math.abs(netThrustN(burning, 0)) + fieldPushN(vessel, assembly, sim);
  if (thrustN > 0) {
    const massKg = massProps(assembly, vessel.propellant).massKg;
    // Rapidity grows by (F/m)·dτ/c, and dτ = dt/γ.
    stepS = Math.min(stepS, (relativity.freeSpaceMaxRapidityStep * SPEED_OF_LIGHT_MS * gamma * massKg) / thrustN);
    if (!infinitePropellant) {
      let flowKgS = 0;
      for (const { engine, output } of burning) flowKgS += fullMassFlowKgS(engine.part.def.engine!) * output;
      // The pools drain at flow/γ in home time.
      if (flowKgS > 0) stepS = Math.min(stepS, (relativity.freeSpaceMaxMassShare * massKg * gamma) / flowKgS);
    }
  }
  return Math.max(FIXED_DT_S, stepS);
}

/** The step burn warp takes from this state (s): never past what keeps the path and the boundaries ahead accurate. */
export function burnStepS(vessel: VesselState, sim: SimContext, infinitePropellant = false): number {
  const tuning = sim.catalog.tuning.fusion!.burnWarp;
  if (vessel.motion.kind !== 'physics') return FIXED_DT_S;
  if (inFreeSpace(vessel, sim)) return freeSpaceStepS(vessel, sim, infinitePropellant);
  const { r, v } = vessel.motion;
  const body = getBody(sim.bodies, vessel.bodyId);
  const distanceM = Math.hypot(r.x, r.y);
  const speedMS = Math.max(Math.hypot(v.x, v.y), 1);
  let stepS = Math.min(tuning.maxStepS, tuning.stepOrbitFraction * Math.sqrt(distanceM ** 3 / body.mu));
  stepS = Math.min(stepS, thrustStepS(vessel, sim));
  // Close to leaving the sphere of influence: no more than a share of the way to its edge per step.
  if (body.parentId !== null) stepS = Math.min(stepS, (tuning.soiApproachFraction * Math.max(body.soiRadiusM - distanceM, 0)) / speedMS);
  return Math.max(FIXED_DT_S, stepS);
}

/**
 * The longest step a hard burn (the fusion engines' Expanse-like thrust, 2026-12-04) may take: it adds at most
 * max(`maxStepDvMS`, `stepDvSpeedFraction` × speed) a step, at vacuum thrust (the most it gives). Infinity when not thrusting.
 */
export function thrustStepS(vessel: VesselState, sim: SimContext): number {
  if (vessel.motion.kind !== 'physics') return Infinity;
  const tuning = sim.catalog.tuning.fusion!.burnWarp;
  const assembly = vesselAssembly(vessel, sim.catalog);
  // Its size: a burn on a partner turned end for end pushes the other way, as hard.
  const thrustN = Math.abs(netThrustN(engineStatus(vessel, assembly).burningEngines, 0)) + fieldPushN(vessel, assembly, sim);
  if (thrustN <= 0) return Infinity;
  const { v } = vessel.motion;
  const stepDvMS = Math.max(tuning.maxStepDvMS, tuning.stepDvSpeedFraction * Math.hypot(v.x, v.y));
  return (stepDvMS * massProps(assembly, vessel.propellant).massKg) / thrustN;
}

/** The step, with the children's spheres and the top of the atmosphere taken into account at `timeS`. */
export function burnStepAtS(vessel: VesselState, timeS: number, sim: SimContext, infinitePropellant = false): number {
  const tuning = sim.catalog.tuning.fusion!.burnWarp;
  let stepS = burnStepS(vessel, sim, infinitePropellant);
  if (vessel.motion.kind !== 'physics') return stepS;
  const { r, v } = vessel.motion;
  const body = getBody(sim.bodies, vessel.bodyId);
  for (const childId of body.childIds) {
    const child = getBody(sim.bodies, childId);
    const state = bodyStateAt(child, timeS);
    const gapM = Math.hypot(r.x - state.r.x, r.y - state.r.y) - child.soiRadiusM;
    const closingMS = Math.max(Math.hypot(v.x - state.v.x, v.y - state.v.y), 1);
    stepS = Math.min(stepS, (tuning.soiApproachFraction * Math.max(gapM, 0)) / closingMS);
  }
  if (body.atmosphere) {
    const gapM = Math.hypot(r.x, r.y) - body.radiusM - body.atmosphere.topAltitudeM;
    stepS = Math.min(stepS, (tuning.soiApproachFraction * Math.max(gapM, 0)) / Math.max(Math.hypot(v.x, v.y), 1));
  }
  return Math.max(FIXED_DT_S, stepS);
}

/** The vessel with its nose held where SAS points (or where it points now, with SAS off), not turning. */
export function heldAttitude(vessel: VesselState): VesselState {
  if (vessel.motion.kind !== 'physics') return vessel;
  const { r, v } = vessel.motion;
  const aim = sasTarget({ mode: vessel.sasMode, holdAngleRad: vessel.sasHoldAngleRad, velocity: v, angleRad: vessel.angleRad, position: r, burnDirectionRad: null, targetDirectionRad: null });
  return { ...vessel, angleRad: aim ?? vessel.angleRad, angularRateRadS: 0, steer: 0 };
}

export interface BurnAdvance {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
  /** Why burn warp ended during the advance (the world is then at that moment), or null if it ran to the end. */
  readonly ended: 'engines' | 'atmosphere' | 'parachute' | 'destroyed' | 'program' | 'trapPower' | 'dust' | 'heat' | 'partLost' | null;
}

/**
 * Moves the flown vessel from the world's time to `toS` by burn-warp steps (the rest of the world is not touched, and its
 * clock is set to where the flown vessel got to). Stops early when burn warp may not go on.
 */
export function burnAdvanceFlown(world: WorldState, toS: number, sim: SimContext): BurnAdvance {
  const events: SimEvent[] = [];
  let vessel = world.vessels.find((candidate) => candidate.id === world.activeVesselId);
  if (!vessel) return { world: { ...world, timeS: toS }, events, ended: null };
  let timeS = world.timeS;
  let ended: BurnAdvance['ended'] = null;
  // Milestone A: what the machines put on the bus in the last step (W), for the check on the traps' power.
  let busW = 0;
  while (timeS < toS) {
    // A burn program (2026-12-05) aims and opens the throttle first; it may end here, its target reached.
    const program = vessel.burnProgram ? steerProgram(vessel, timeS, FIXED_DT_S, sim, true) : null;
    if (program) {
      events.push(...program.events);
      if (!program.vessel.burnProgram) {
        vessel = program.vessel;
        ended = 'program';
        break;
      }
    }
    const aimed = program ? program.vessel : vessel;
    const blocker = burnWarpBlocker(aimed, sim);
    if (blocker) {
      if (program) vessel = program.vessel;
      ended = blocker;
      break;
    }
    // The step is chosen at full throttle, as for a burn without a program.
    let dtS = Math.min(toS - timeS, burnStepAtS(program ? { ...aimed, throttle: 1 } : vessel, timeS, sim, world.rules.infinitePropellant === true));
    // 2026-12-19: round Lantern, a step ends a little before the beam would burn a part away, and burn warp stops there (physics then
    // takes over at 1×, as after rails warp's heat stop). Away from a pulsar nothing here runs.
    if (getBody(sim.bodies, vessel.bodyId).compact?.pulsar) {
      const safeS = physicsPulsarFailureInS(vessel, timeS, sim, world.rules.heatMultiplier) - sim.catalog.tuning.warpStopBeforeEventS;
      if (safeS <= FIXED_DT_S) {
        ended = 'heat';
        break;
      }
      dtS = Math.min(dtS, safeS);
    }
    // Milestone A: burn warp stops a little before the traps would lose power (at the rate the batteries run down now).
    if (carriesTraps(vessel, sim)) {
      const assembly = vesselAssembly(vessel, sim.catalog);
      const readout = powerReadout(vessel, timeS, sim, engineChargeDrawW(vessel, assembly));
      const netW = readout ? readout.netW + busW : 0;
      if (trapDrawW(vessel, assembly) > 0 && readout && netW < 0 && readout.chargeJ / -netW <= dtS + sim.catalog.tuning.warpStopBeforeEventS) {
        ended = 'trapPower';
        break;
      }
    }
    // The program's throttle for this step's length: the step that would pass the target is throttled back to land on it.
    const given = program ? steerProgram(vessel, timeS, dtS, sim, true).vessel : vessel;
    const lit = stepFusionEngines(given, vesselAssembly(given, sim.catalog), timeS, world.rules.infinitePropellant === true, clockRateNow(given, timeS, sim));
    events.push(...lit.events);
    // Milestone I: laser light on a light sail, from the arrays as they stand (the rest of the world is held while burn warp runs).
    const beams = lit.vessel.laserLit ? beamsOn(lit.vessel, world, timeS, sim) : [];
    const advanced = advanceVessel(heldAttitude(lit.vessel), timeS, dtS, sim, null, world.rules, beams);
    // Milestone I: dust that would break a part off ends burn warp before the step, so the physics steps that follow make the cut.
    // 2026-12-19 (the user: the "part lost" message could repeat): so does a part lost to anything else (heat, load). Burn warp does not
    // split the vessel, so the part stayed on, still past its limit, and was lost again on every step after.
    if (advanced.cutAt !== undefined) {
      const cause = advanced.events.find((event) => event.type === 'partLost')?.cause;
      ended = cause === 'dust' ? 'dust' : cause === 'heat' ? 'heat' : 'partLost';
      break;
    }
    const stepped = advanced.vessel && advanced.vessel.burnProgram ? { ...advanced, vessel: countProgramStep(lit.vessel, advanced.vessel, dtS, sim) } : advanced;
    events.push(...stepped.events);
    if (!stepped.vessel) {
      ended = 'destroyed';
      vessel = undefined;
      timeS += dtS;
      break;
    }
    const assembly = vesselAssembly(stepped.vessel, sim.catalog);
    // Milestone R: charge and fuel run on the vessel's own clock over the step (rate 1 below the threshold).
    const rate = spanClockRate(lit.vessel, stepped.vessel, dtS);
    // Milestone A: machines run over the step and the traps draw on the bus, as in a step of physics.
    const machined = carriesMachines(stepped.vessel, sim) ? advanceMachines(stepped.vessel, assembly, timeS + dtS, dtS * rate, sim) : null;
    if (machined) events.push(...machined.events);
    busW = machined ? machined.busW : 0;
    const base = machined ? machined.vessel : stepped.vessel;
    const trapW = carriesTraps(base, sim) ? trapDrawW(base, assembly) : 0;
    vessel = advanceCharge(base, assembly, timeS, timeS + dtS, sim, engineChargeDrawW(base, assembly) + trapW - busW, rate);
    vessel = upkeepFuel(vessel, timeS, timeS + dtS, sim, rate);
    timeS += dtS;
    // Milestone I: a shield worn through ends burn warp after the step.
    if (stepped.events.some((event) => event.type === 'dustShieldWorn')) {
      ended = 'dust';
      break;
    }
    const target = soiTarget(vessel, timeS, sim);
    if (target !== null) {
      events.push(soiChangedEvent(vessel, target, timeS));
      const between = inFreeSpace(vessel, sim);
      vessel = changeBody(vessel, target, timeS, sim);
      // Milestone R: into a star's system from between the stars the tick ends here, so the deep levels end there (the rest of a
      // tick at 1e8× would otherwise be flown on among the planets).
      if (between && !inFreeSpace(vessel, sim)) break;
    }
  }
  const vessels = vessel ? world.vessels.map((candidate) => (candidate.id === vessel!.id ? vessel! : candidate)) : world.vessels.filter((candidate) => candidate.id !== world.activeVesselId);
  return { world: { ...world, timeS, vessels, activeVesselId: vessel ? world.activeVesselId : null }, events, ended };
}

/** How long a span (s) the flown vessel can be burn-warped through in one tick, at most `spanS`. */
export function burnSpanS(vessel: VesselState, timeS: number, spanS: number, sim: SimContext, infinitePropellant = false): number {
  const tuning = sim.catalog.tuning.fusion!.burnWarp;
  const stepS = burnStepAtS(vessel, timeS, sim, infinitePropellant);
  // A hard burn's short steps are held to fewer a tick, so a frame stays cheap: its warp runs slower than asked instead.
  const most = thrustStepS(vessel, sim) <= stepS ? tuning.maxThrustStepsPerTick : tuning.maxStepsPerTick;
  return Math.min(spanS, most * stepS);
}
