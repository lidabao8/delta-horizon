import type { Tuning } from '../data/tuningSchema';
import { leadingParts } from '../flight/heat';
import { dustFluxWM2, seededShare } from '../math/interstellar';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import type { Assembly, StackPart } from '../vessel/assemble';
import { vesselAssembly } from '../vessel/merged';
import { getBody } from '../bodies/system';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { toPhysics } from './rails';
import type { VesselState, WorldState } from './state';
import { loseBackgroundPart } from './backgroundLoss';

/**
 * Milestone I: dust between the stars (`docs/milestone-i.md`, section 1.5). Above `dustMinSpeedFraction` of c the dust in the gas
 * carries an energy flux γ(γ−1)ρ_d c² v per m² onto whatever faces the motion. A Whipple Shield at the front of a column takes it on
 * its ablator; an unshielded front part takes it as a dose (J/m²) and is destroyed at `frontPartLimitJPerM2`. An active dust shield
 * that is on lets only `activeShieldPassShare` through; a burning drive pointed into the motion lets none through. Above
 * `largeHitMinSpeedFraction` a seeded chance per slot of path brings a large hit.
 */

const LIGHT_YEAR_M = 9.4607e15;

/** What the dust has done to a vessel so far. Absent on a vessel it has never touched. */
export interface DustState {
  /** Ablator worn from each Whipple Shield (kg), by part id. */
  readonly usedKg: Readonly<Record<string, number>>;
  /** Dose on each unshielded front part (J/m²), by part id. */
  readonly doseJM2: Readonly<Record<string, number>>;
  /** Path flown above the large-hit speed (m), to count the slots crossed. */
  readonly pathM: number;
}

/** What one step of dust did. */
export interface DustWear {
  readonly dust: DustState | undefined;
  /** A front part the dust destroyed this step (the first only), or null. */
  readonly destroyedPartId: string | null;
  /** A Whipple Shield worn through this step, or null. */
  readonly wornThroughPartId: string | null;
  /** Whether a large hit came this step. */
  readonly largeHit: boolean;
}

const faceM2 = (part: StackPart): number => (Math.PI / 4) * part.diameterM * part.diameterM;

/** What is left of a Whipple Shield's ablator (kg). */
export const ablatorLeftKg = (part: StackPart, dust: DustState | undefined): number => Math.max(0, (part.def.whipple?.ablatorKg ?? 0) - (dust?.usedKg[part.instanceId] ?? 0));

/**
 * One step of dust: `speedMS` relative to the gas, `shipS` of the crew's time, `pathGainM` of path in home time. `noseFirst` says
 * which end meets the gas, `shielded` whether an active shield is on, `driveForward` whether a burning drive points into the motion.
 */
export function wearDust(
  dust: DustState | undefined,
  assembly: Assembly,
  speedMS: number,
  noseFirst: boolean,
  shipS: number,
  pathGainM: number,
  shielded: boolean,
  driveForward: boolean,
  seed: string,
  tuning: NonNullable<Tuning['interstellar']>,
): DustWear {
  const none: DustWear = { dust, destroyedPartId: null, wornThroughPartId: null, largeHit: false };
  const beta = speedMS / SPEED_OF_LIGHT_MS;
  if (beta < tuning.dustMinSpeedFraction || shipS <= 0) return none;
  const lead = leadingParts(assembly, noseFirst);
  if (lead.length === 0) return none;
  const usedKg: Record<string, number> = { ...(dust?.usedKg ?? {}) };
  const doseJM2: Record<string, number> = { ...(dust?.doseJM2 ?? {}) };
  let destroyedPartId: string | null = null;
  let wornThroughPartId: string | null = null;
  const pass = driveForward ? 0 : shielded ? tuning.activeShieldPassShare : 1;
  const flux = dustFluxWM2(speedMS, tuning.mediumDensityKgM3 * tuning.dustToGasRatio) * pass;
  const current = { usedKg, doseJM2, pathM: dust?.pathM ?? 0 };
  const dose = (part: StackPart, jPerM2: number): void => {
    if (jPerM2 <= 0) return;
    doseJM2[part.instanceId] = (doseJM2[part.instanceId] ?? 0) + jPerM2;
    if (destroyedPartId === null && doseJM2[part.instanceId]! >= tuning.frontPartLimitJPerM2) destroyedPartId = part.instanceId;
  };
  if (flux > 0) {
    for (const part of lead) {
      const jPerM2 = flux * shipS;
      if (part.def.whipple) {
        const leftKg = ablatorLeftKg(part, current);
        const wantKg = (jPerM2 * faceM2(part)) / tuning.whippleJPerKg;
        if (wantKg < leftKg) usedKg[part.instanceId] = (usedKg[part.instanceId] ?? 0) + wantKg;
        else {
          usedKg[part.instanceId] = part.def.whipple.ablatorKg;
          if (leftKg > 0 && wornThroughPartId === null) wornThroughPartId = part.instanceId;
          // What the ablator could not take falls on the bare shield.
          dose(part, jPerM2 * (1 - leftKg / wantKg));
        }
      } else dose(part, jPerM2);
    }
  }
  // Large hits: one seeded chance per slot of path crossed above the speed.
  let pathM = current.pathM;
  let largeHit = false;
  if (beta >= tuning.largeHitMinSpeedFraction && pathGainM > 0) {
    const from = Math.floor(pathM / tuning.largeHitSlotM);
    pathM += pathGainM;
    const to = Math.floor(pathM / tuning.largeHitSlotM);
    const areaM2 = lead.reduce((sum, part) => sum + faceM2(part), 0);
    const chance = tuning.largeHitPerM2PerLy * areaM2 * (tuning.largeHitSlotM / LIGHT_YEAR_M);
    const front = lead[0]!;
    for (let slot = from + 1; slot <= to && destroyedPartId === null; slot += 1) {
      if (seededShare(seed, slot) >= chance) continue;
      largeHit = true;
      if (front.def.whipple && ablatorLeftKg(front, { usedKg, doseJM2, pathM }) >= tuning.largeHitAblatorKg) usedKg[front.instanceId] = (usedKg[front.instanceId] ?? 0) + tuning.largeHitAblatorKg;
      else destroyedPartId = front.instanceId;
    }
  }
  return { dust: { usedKg, doseJM2, pathM }, destroyedPartId, wornThroughPartId, largeHit };
}

/**
 * Dust on the vessels on rails across a tick (`before` → `after`): at constant speed between the stars the wear is a function of the
 * time alone, so it is caught up in one closed-form step (ship time = home time less the clock's lag). A part the dust would destroy
 * on the flown vessel is not cut on rails: it drops to 1× and leaves rails, so its next physics step makes the cut. Any other vessel
 * loses the part at the end of the tick (2026-12-19, the plan check: as A's background blasts), what hung beyond it going off as a
 * piece of its own. A worn-through shield on the flown vessel stops warp too (`stopFlown`: the caller drops warp to 1×).
 */
export function catchUpDust(before: WorldState, after: WorldState, sim: SimContext): { world: WorldState; events: SimEvent[]; stopFlown: boolean } {
  const tuning = sim.catalog.tuning.interstellar;
  const dtS = after.timeS - before.timeS;
  if (!tuning || !(dtS > 0)) return { world: after, events: [], stopFlown: false };
  const events: SimEvent[] = [];
  let stopFlown = false;
  let changed = false;
  let nextVesselNumber = after.nextVesselNumber;
  const vessels: VesselState[] = [];
  for (const vessel of after.vessels) {
    const was = vessel.motion.kind !== 'rails' || vessel.isDebris || !getBody(sim.bodies, vessel.bodyId).isSpace ? undefined : before.vessels.find((candidate) => candidate.id === vessel.id);
    if (!was || was.bodyId !== vessel.bodyId) {
      vessels.push(vessel);
      continue;
    }
    const { v } = vesselKinematics(vessel, after.timeS, sim);
    const speedMS = Math.hypot(v.x, v.y);
    if (speedMS / SPEED_OF_LIGHT_MS < tuning.dustMinSpeedFraction) {
      vessels.push(vessel);
      continue;
    }
    const assembly = vesselAssembly(vessel, sim.catalog);
    const noseFirst = v.x * Math.cos(vessel.angleRad) + v.y * Math.sin(vessel.angleRad) >= 0;
    const shielded = vessel.machines !== undefined && assembly.allParts.some((part) => part.def.activeDustShield !== undefined && vessel.machines![part.instanceId] === true);
    const shipS = Math.max(0, dtS - ((vessel.clockLagS ?? 0) - (was.clockLagS ?? 0)));
    const worn = wearDust(vessel.dust, assembly, speedMS, noseFirst, shipS, speedMS * dtS, shielded, false, vessel.id, tuning);
    if (worn.dust === vessel.dust) {
      vessels.push(vessel);
      continue;
    }
    changed = true;
    if (worn.wornThroughPartId !== null) {
      const part = assembly.allParts.find((candidate) => candidate.instanceId === worn.wornThroughPartId);
      events.push({ type: 'dustShieldWorn', timeS: after.timeS, vesselId: vessel.id, vesselName: vessel.name, partName: part?.def.name ?? '' });
    }
    const flown = vessel.id === after.activeVesselId;
    if (flown && (worn.destroyedPartId !== null || worn.wornThroughPartId !== null)) stopFlown = true;
    const dusted = { ...vessel, dust: worn.dust! };
    if (flown) {
      vessels.push(worn.destroyedPartId !== null ? toPhysics(dusted, after.timeS, sim) : dusted);
      continue;
    }
    if (worn.destroyedPartId === null) {
      vessels.push(dusted);
      continue;
    }
    const lost = loseBackgroundPart({ ...after, nextVesselNumber }, dusted, worn.destroyedPartId, after.timeS, 'dust', sim);
    nextVesselNumber = lost.nextVesselNumber;
    vessels.push(...lost.vessels);
    events.push(...lost.events);
  }
  if (!changed) return { world: after, events, stopFlown: false };
  return { world: { ...after, vessels, nextVesselNumber }, events, stopFlown };
}
