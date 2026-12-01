import { getBody } from '../bodies/system';
import type { MilestoneId } from '../data/careerSchema';
import type { SimContext } from '../world/context';
import type { RecoveryPayout, SimEvent } from '../world/events';
import { flightReadouts } from '../world/readouts';
import { DOCK_SEPARATOR, activeVessel, type VesselState, type WorldState } from '../world/state';
import { recoveryBreakdown, sponsorshipFunds } from './costs';
import { angleDelta } from '../math/angles';
import { dockingMilestones, flightMilestones, returnMilestones, satelliteMilestones } from './milestones';
import { powerSummary } from '../power/summary';
import { chargeOf } from '../world/charge';
import { commNetwork } from '../world/comms';
import { scienceShares, situationOf } from './science';
import { allResults, experimentShares } from './experiments';
import { credit, type CareerState } from './state';
import type { GameRules } from './rules';
import { vesselAssembly } from '../vessel/merged';

/** Only a vessel with a capsule records science. */
export const canRecord = (vessel: VesselState, sim: SimContext): boolean =>
  !vessel.isDebris && vesselAssembly(vessel, sim.catalog).allParts.some((part) => part.def.command);

/** Pays the milestones in `ids` not reached before, with an event for each. */
export function payMilestones(
  career: CareerState,
  ids: readonly MilestoneId[],
  vesselId: string,
  timeS: number,
  sim: SimContext,
  rules: GameRules,
): { career: CareerState; events: SimEvent[] } {
  let next = career;
  const events: SimEvent[] = [];
  for (const id of ids) {
    if (next.milestones.includes(id)) continue;
    const reward = sim.catalog.career.milestones[id];
    const funds = rules.scienceMode ? 0 : reward.funds * rules.fundsRewardMult;
    const science = reward.science * rules.scienceRewardMult;
    next = { ...credit(next, funds, science), milestones: [...next.milestones, id] };
    // Science mode: the launchpad has no price, so a level opens with its milestone.
    if (rules.scienceMode) {
      const level = Math.max(next.launchpadLevel, ...sim.catalog.career.scienceModePad.filter((gate) => gate.milestone === id).map((gate) => gate.level));
      if (level !== next.launchpadLevel) next = { ...next, launchpadLevel: level };
    }
    events.push({ type: 'milestoneReached', timeS, vesselId, milestone: id, funds, science });
  }
  return { career: next, events };
}

/**
 * The career's part of a loop tick: the flown vessel records the situation it
 * is in (its transmitted share is paid the first time anyone records it), and
 * milestones reached by flying are paid. Runs after the tick, on the world it
 * produced; it is sampled once per tick (see the warp note in
 * docs/milestone-2.md).
 */
export function updateCareer(world: WorldState, sim: SimContext): { world: WorldState; events: SimEvent[] } {
  const career = world.career;
  const vessel = activeVessel(world);
  if (!career || !vessel || !canRecord(vessel, sim)) return { world, events: [] };

  const body = getBody(sim.bodies, vessel.bodyId);
  const readouts = flightReadouts(vessel, world.timeS, sim);
  const homeId = sim.bodies.homeId;
  const events: SimEvent[] = [];
  let next = career;
  let records = vessel.records;

  const situation = situationOf(readouts, body, homeId, sim.catalog);
  if (situation && !records.includes(situation)) {
    records = [...records, situation];
    if (!next.recorded.includes(situation)) {
      const transmitted = scienceShares(situation, sim.catalog).transmitted * world.rules.scienceRewardMult;
      next = { ...credit(next, 0, transmitted), recorded: [...next.recorded, situation] };
      events.push({ type: 'scienceRecorded', timeS: world.timeS, vesselId: vessel.id, situation, science: transmitted });
    }
  }

  // Uncrewed craft (Milestone 9). The network is only worked out for a vessel that could earn one of these.
  const summary = powerSummary(vesselAssembly(vessel, sim.catalog));
  const couldBe = (summary.probeOnly || summary.relay) && !readouts.landed && (!next.milestones.includes('firstSatellite') || !next.milestones.includes('firstRelay'));
  const satellite = couldBe
    ? satelliteMilestones(
        { probe: summary.probeOnly, powered: chargeOf(vessel, summary.capacityJ) > 0, relay: summary.relay, linked: summary.relay ? commNetwork(world, sim).byVessel[vessel.id]?.state === 'linked' : false },
        readouts,
        body,
        sim.catalog,
      )
    : [];
  const paid = payMilestones(next, [...flightMilestones(readouts, body, homeId, sim.catalog), ...dockingMilestones(vessel, readouts.landed), ...satellite], vessel.id, world.timeS, sim, world.rules);
  next = paid.career;
  events.push(...paid.events);

  if (next === career && records === vessel.records) return { world, events: [] };
  return {
    world: {
      ...world,
      career: next,
      vessels: world.vessels.map((other) => (other.id === vessel.id ? { ...other, records } : other)),
    },
    events,
  };
}

/**
 * How near the launch site a vessel stands (2026-12-01): its distance along the ground, and the share of the near-pad
 * bonus it earns (1 on the pad, falling evenly to 0 at `recoveryNearPad.withinM`). No launch site or not landed: none.
 */
export function nearPad(vessel: VesselState, sim: SimContext): { distanceM: number | null; share: number } {
  const body = getBody(sim.bodies, vessel.bodyId);
  if (vessel.motion.kind !== 'landed' || !body.launchSite) return { distanceM: null, share: 0 };
  const distanceM = Math.abs(angleDelta(body.launchSite.longitudeRad, vessel.motion.longitudeRad)) * body.radiusM;
  const withinM = sim.catalog.career.recoveryNearPad?.withinM;
  return { distanceM, share: withinM ? Math.max(0, 1 - distanceM / withinM) : 0 };
}

/**
 * Recovering a vessel on the home body: a share of its cost comes back, the
 * science it carries pays its returned share (once per situation), and the
 * "return" milestones are paid.
 */
export function payRecovery(world: WorldState, vessel: VesselState, sim: SimContext): { world: WorldState; events: SimEvent[] } {
  const career = world.career;
  if (!career) return { world, events: [] };
  // A docked vessel (Milestone 7b) is recovered whole: each owner's parts and propellant at its own funded share, and
  // the science every owner carries. With nothing docked this is the vessel's own figure, as always.
  const owners = [
    {
      blueprint: vessel.blueprint,
      fundedShare: vessel.fundedShare,
      propellant: Object.fromEntries(Object.entries(vessel.propellant).filter(([id]) => !id.includes(DOCK_SEPARATOR))),
    },
    ...vessel.docked.map((dock) => {
      const prefix = `${dock.dockId}${DOCK_SEPARATOR}`;
      const propellant = Object.fromEntries(
        Object.entries(vessel.propellant)
          .filter(([id]) => id.startsWith(prefix))
          .map(([id, kg]) => [id.slice(prefix.length), kg]),
      );
      return { blueprint: dock.partner.blueprint, fundedShare: dock.partner.fundedShare, propellant };
    }),
  ];
  const records = vessel.docked.length === 0 ? vessel.records : [...new Set([...vessel.records, ...vessel.docked.flatMap((dock) => dock.partner.records)])];
  // Only the share the career paid for itself comes back; sponsorship is earned by flying.
  const near = nearPad(vessel, sim);
  let partsFunds = 0;
  let propellantFunds = 0;
  let nearPadFunds = 0;
  for (const owner of owners) {
    const paid = recoveryBreakdown(owner.blueprint, owner.propellant, sim.catalog, world.rules.partCostMult, near.share);
    partsFunds += paid.partsFunds * owner.fundedShare;
    propellantFunds += paid.propellantFunds * owner.fundedShare;
    nearPadFunds += paid.nearPadFunds * owner.fundedShare;
  }
  const sponsorship = sponsorshipFunds(records, sim.catalog) * world.rules.fundsRewardMult;
  const fundsOn = !world.rules.scienceMode;
  const funds = fundsOn ? partsFunds + propellantFunds + nearPadFunds + sponsorship : 0;
  let situationScience = 0;
  const returned = [...career.returned];
  for (const situation of records) {
    if (returned.includes(situation)) continue;
    situationScience += scienceShares(situation, sim.catalog).returned * world.rules.scienceRewardMult;
    returned.push(situation);
  }
  // Instrument results: the returned share, once per (instrument, situation, region) in the whole game.
  let experimentScience = 0;
  const experimentsReturned = [...career.experimentsReturned];
  const experimentsRun = [...career.experiments];
  for (const result of allResults(vessel)) {
    if (experimentsReturned.includes(result.key)) continue;
    const shares = experimentShares(result.key, sim.catalog);
    // A result that was never sent (no link, Milestone 9) pays in full now; one that was sent pays the share still owed.
    const unsent = !experimentsRun.includes(result.key);
    experimentScience += (unsent ? shares.transmitted + shares.returned : shares.returned) * world.rules.scienceRewardMult;
    if (unsent) experimentsRun.push(result.key);
    experimentsReturned.push(result.key);
  }
  const science = situationScience + experimentScience;
  const breakdown: RecoveryPayout = {
    partsFunds: fundsOn ? partsFunds : 0,
    propellantFunds: fundsOn ? propellantFunds : 0,
    nearPadFunds: fundsOn ? nearPadFunds : 0,
    fromPadM: near.distanceM,
    sponsorshipFunds: fundsOn ? sponsorship : 0,
    situationScience,
    experimentScience,
  };
  let next: CareerState = {
    ...credit(career, funds, science),
    returned,
    ...(experimentsReturned.length === career.experimentsReturned.length ? {} : { experimentsReturned }),
    ...(experimentsRun.length === career.experiments.length ? {} : { experiments: experimentsRun }),
  };
  const events: SimEvent[] = [
    { type: 'recoveryPaid', timeS: world.timeS, vesselId: vessel.id, vesselName: vessel.name, funds, science, breakdown },
  ];
  const paid = payMilestones(next, returnMilestones(records, sim.bodies.homeId), vessel.id, world.timeS, sim, world.rules);
  next = paid.career;
  events.push(...paid.events);
  return { world: { ...world, career: next }, events };
}
