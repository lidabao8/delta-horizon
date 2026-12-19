import { vesselAssembly } from '../vessel/merged';
import { advanceVessel } from './advanceVessel';
import { burnStepAtS, burnWarpBlocker, heldAttitude, inFreeSpace } from './burnWarp';
import { advanceCharge } from './charge';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { upkeepFuel } from './fuelUpkeep';
import { engineChargeDrawW } from './fusionIgnition';
import { beamsOn } from './laserLight';
import { toPhysics, toRails } from './rails';
import { spanClockRate } from './shipClock';
import { changeBody, soiChangedEvent, soiTarget } from './soi';
import { splitVessel } from './split';
import type { VesselState, WorldState } from './state';

/**
 * 2026-12-19 (interstellar plan check): a light sail that is not flown, on rails, with light on it is pushed across each tick, as the
 * plan has it ("they push any sail vessel in their line of sight"; the array keeps pushing while the time warps). The sail is flown
 * from where it was at the tick's start by burn-warp steps (the same step choice and flight step as the flown vessel's burn warp),
 * with the arrays where the world had them then, and put back on rails where the push ends. Its clock, charge, fuel, dust and heat
 * come from those steps. A part lost on the way goes as on any vessel not flown. A world with no lit sail on rails comes back as it is.
 */

/** At most this many steps per sail per tick; past it the sail coasts on rails for the rest of the tick (a bound on a frame's work). */
export const BACKGROUND_SAIL_MAX_STEPS = 4000;

const pushable = (vessel: VesselState, world: WorldState): boolean =>
  vessel.laserLit === true && vessel.motion.kind === 'rails' && !vessel.isDebris && vessel.id !== world.activeVesselId;

export function pushBackgroundSails(before: WorldState, after: WorldState, sim: SimContext): { world: WorldState; events: SimEvent[] } {
  const fromS = before.timeS;
  const toS = after.timeS;
  if (!sim.catalog.tuning.interstellar || !(toS > fromS) || !before.vessels.some((vessel) => pushable(vessel, before))) return { world: after, events: [] };
  const events: SimEvent[] = [];
  let nextVesselNumber = after.nextVesselNumber;
  let vessels: VesselState[] = [...after.vessels];
  for (const sail of before.vessels) {
    if (!pushable(sail, before)) continue;
    const index = vessels.findIndex((candidate) => candidate.id === sail.id);
    // Gone in the tick (destroyed by the beam's heat, lost unattended): nothing to push.
    if (index < 0) continue;
    const flown = flySail(sail, before, toS, nextVesselNumber, sim);
    nextVesselNumber = flown.nextVesselNumber;
    events.push(...flown.events);
    vessels = [...vessels.slice(0, index), ...flown.vessels, ...vessels.slice(index + 1)];
  }
  return { world: { ...after, vessels, nextVesselNumber }, events };
}

/** One sail flown from `world`'s time to `toS`: the vessels it ends as (none if destroyed, more than one if a part broke off). */
function flySail(sail: VesselState, world: WorldState, toS: number, nextVesselNumber: number, sim: SimContext): { vessels: VesselState[]; events: SimEvent[]; nextVesselNumber: number } {
  const events: SimEvent[] = [];
  const pieces: VesselState[] = [];
  const infinite = world.rules.infinitePropellant === true;
  let vessel: VesselState | null = toPhysics(sail, world.timeS, sim);
  let timeS = world.timeS;
  for (let step = 0; step < BACKGROUND_SAIL_MAX_STEPS && timeS < toS; step += 1) {
    if (burnWarpBlocker(vessel, sim) !== null) break;
    const dtS = Math.min(toS - timeS, burnStepAtS(vessel, timeS, sim, infinite));
    const beams = beamsOn(vessel, world, timeS, sim);
    const held = heldAttitude(vessel);
    const advanced = advanceVessel(held, timeS, dtS, sim, null, world.rules, beams);
    events.push(...advanced.events);
    if (!advanced.vessel) {
      vessel = null;
      break;
    }
    let next = advanced.vessel;
    timeS += dtS;
    if (advanced.cutAt !== undefined) {
      // A part gave way (dust, heat): the sail flies on with what kept its identity; the rest goes on rails as pieces of their own.
      const split = splitVessel({ ...world, timeS, vessels: [next], nextVesselNumber }, next, { decouplerIds: [advanced.cutAt] }, [], sim);
      nextVesselNumber = split.world.nextVesselNumber;
      events.push(...split.events);
      const kept = split.pieces.find((piece) => piece.id === sail.id) ?? split.pieces[0]!;
      for (const piece of split.pieces) if (piece !== kept) pieces.push(toRails(piece, timeS));
      next = kept;
    }
    const assembly = vesselAssembly(next, sim.catalog);
    const rate = spanClockRate(held, next, dtS);
    next = advanceCharge(next, assembly, timeS - dtS, timeS, sim, engineChargeDrawW(next, assembly), rate);
    next = upkeepFuel(next, timeS - dtS, timeS, sim, rate);
    const target = soiTarget(next, timeS, sim);
    if (target !== null) {
      events.push(soiChangedEvent(next, target, timeS));
      const between = inFreeSpace(next, sim);
      next = changeBody(next, target, timeS, sim);
      vessel = next;
      // Into a star's system from between the stars the push ends there for this tick, as the flown vessel's burn warp does.
      if (between && !inFreeSpace(next, sim)) break;
      continue;
    }
    vessel = next;
  }
  const out = vessel ? [toRails(vessel, timeS), ...pieces] : pieces;
  return { vessels: out, events, nextVesselNumber };
}
