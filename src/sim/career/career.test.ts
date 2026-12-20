import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { resizeTank } from '../vessel/builder';
import type { Command } from '../world/commands';
import type { SimEvent } from '../world/events';
import { spawnOnPad } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { tickWorld } from '../world/warp';
import { applyCommand } from '../world/commands';
import { designCost, recoveryBreakdown, recoveryFunds, sponsorshipFunds } from './costs';
import { launchDesign, launchRefusal, payForLaunch } from './launch';
import { assemble, fullPropellant } from '../vessel/assemble';
import { newCareer, type CareerState } from './state';
import { allowed, lockedIssues, researchBlocker } from './tech';

const sim = testSim();
const catalog = sim.catalog;

const careerWorld = (career: Partial<CareerState> = {}): WorldState => ({ ...emptyWorld(), career: { ...newCareer(catalog), ...career } });

/** The biggest rocket the first launchpad takes: capsule, parachute, a 1 m × 1.25 m tank and the engine. */
const sounder = (thrustLimit = 1): Blueprint =>
  blueprintFromStack('Sounder', [
    { id: 'chute', partId: 'parachute' },
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 1.25 } },
    { id: 'engine', partId: 'engine-a', params: { thrustLimit } },
  ]);

describe('a new career', () => {
  it('starts with the starting funds, the free node and the first launchpad', () => {
    const career = newCareer(catalog);
    expect(career.funds).toBe(catalog.career.startFunds);
    expect(career.science).toBe(0);
    expect(career.researched).toEqual(['start']);
    expect(career.launchpadLevel).toBe(0);
  });

  it('allows only what the starting node unlocks; Sandbox allows everything', () => {
    const start = allowed(newCareer(catalog), catalog);
    // 2026-12-01: the start is a solid motor (Sounding rockets), as in KSP; tanks and Engine A come with Liquid engines.
    expect([...start.parts!].sort()).toEqual(['capsule', 'parachute', 'solid-motor']);
    expect(start.sasModes).toEqual(['off', 'hold']);
    expect(start.maneuverNodes).toBe(false);
    expect(start.minThrustLimit).toBe(0.5);
    const sandbox = allowed(null, catalog);
    expect(sandbox.parts).toBeNull();
    expect(sandbox.maneuverNodes).toBe(true);
  });

  it('cannot launch the starter rocket, but can launch a sounding rocket', () => {
    const world = careerWorld();
    const refusal = launchRefusal(world, starterRocket(), sim);
    expect(refusal?.kind).toBe('locked');
    expect(refusal?.kind === 'locked' && refusal.issues.join(' ')).toMatch(/Decoupler is not researched yet \(Staging\)/);
    // 2026-12-01: the start is a solid motor, as in KSP; the liquid sounder needs Liquid engines.
    expect(launchRefusal(world, sounder(), sim)?.kind).toBe('locked');
    const liquid = careerWorld({ researched: ['start', 'basics'] });
    expect(launchRefusal(liquid, sounder(), sim)).toBeNull();
    // Below the starting thrust limit is locked.
    expect(lockedIssues(sounder(0.2), allowed(liquid.career, catalog), catalog)).toEqual(['Thrust limits below 50% need more research.']);
    // Sandbox launches anything.
    expect(launchRefusal(emptyWorld(), starterRocket(), sim)).toBeNull();
  });

  it('refuses a launch it cannot afford, or one too heavy for the launchpad', () => {
    // The funds floor covers a sounding rocket even when the career has nothing left...
    expect(launchRefusal(careerWorld({ funds: 0, researched: ['start', 'basics'] }), sounder(), sim)).toBeNull();
    // ...but not anything dearer than the floor.
    const everything = careerWorld({ researched: catalog.tech.map((node) => node.id), funds: 0, launchpadLevel: 3 });
    expect(launchRefusal(everything, starterRocket(), sim)?.kind).toBe('tooExpensive');
    // The launch mass limit comes from research (2026-12-01): Sounding rockets allow 30 t, Bigger launchpad 80 t.
    const pads = new Set(['launchpad2', 'launchpad3', 'launchpad4', 'launchpad5']);
    const rich = careerWorld({ researched: catalog.tech.map((node) => node.id).filter((id) => !pads.has(id)), funds: 1e9 });
    const heavy = resizeTank(starterRocket(), catalog, 'stage-1-tank', { diameterM: 2.5 });
    expect(designCost(heavy, catalog).massKg).toBeGreaterThan(30_000);
    expect(launchRefusal(rich, heavy, sim)).toMatchObject({ kind: 'tooHeavy', limitKg: 30_000 });
    expect(launchRefusal({ ...rich, career: { ...rich.career!, researched: [...rich.career!.researched, 'launchpad2'] } }, heavy, sim)).toBeNull();
  });

  it('pays for a launch with the design’s full cost', () => {
    const world = careerWorld();
    const cost = designCost(sounder(), catalog);
    expect(cost.totalFunds).toBeCloseTo(cost.partsFunds + cost.propellantFunds, 9);
    expect(payForLaunch(world, sounder(), sim).career!.funds).toBeCloseTo(world.career!.funds - cost.totalFunds, 9);
    expect(payForLaunch(emptyWorld(), sounder(), sim)).toEqual(emptyWorld());
  });
});

describe('research', () => {
  it('spends science and unlocks what the node gives', () => {
    // Staging comes after Liquid engines and costs 5 science (2026-12-01).
    const world = careerWorld({ science: 20, researched: ['start', 'basics'] });
    const after = applyCommand(world, { type: 'research', techId: 'staging' }, sim).world;
    expect(after.career!.science).toBe(20 - 5);
    expect(after.career!.researched).toContain('staging');
    expect(allowed(after.career, catalog).parts!.has('decoupler')).toBe(true);
  });

  it('is refused without the science or the earlier nodes, and changes nothing', () => {
    const poor = careerWorld({ science: 1, researched: ['start', 'basics'] });
    expect(researchBlocker(poor.career!, 'staging', catalog)).toMatch(/Needs 5 science/);
    expect(researchBlocker(careerWorld({ science: 1000 }).career!, 'staging', catalog)).toMatch(/Needs Liquid engines first/);
    expect(applyCommand(poor, { type: 'research', techId: 'staging' }, sim).world).toBe(poor);
    const rich = careerWorld({ science: 1000 });
    expect(researchBlocker(rich.career!, 'heavyTankage', catalog)).toMatch(/Needs Wider tanks and Staging first/);
    const ready = careerWorld({ science: 1000, researched: ['basics', 'sas'] });
    expect(researchBlocker(ready.career!, 'navigation', catalog)).toMatch(/Needs the milestone First orbit first/);
    expect(researchBlocker({ ...ready.career!, milestones: ['orbit'] }, 'navigation', catalog)).toBeNull();
    expect(applyCommand(emptyWorld(), { type: 'research', techId: 'staging' }, sim).world).toEqual(emptyWorld());
  });

  it('upgrades the launchpad for funds', () => {
    const world = careerWorld({ funds: 25_000 });
    const after = applyCommand(world, { type: 'upgradeLaunchpad' }, sim).world;
    expect(after.career!.launchpadLevel).toBe(1);
    expect(after.career!.funds).toBe(25_000 - catalog.career.launchpad[1]!.costFunds);
    // The funds floor is for launches only: it does not pay for upgrades.
    expect(applyCommand(careerWorld({ funds: 10 }), { type: 'upgradeLaunchpad' }, sim).world.career!.launchpadLevel).toBe(0);
  });
});

describe('SAS modes and maneuver nodes in a career', () => {
  const onPad = (career: Partial<CareerState>): WorldState => spawnOnPad(careerWorld(career), sounder(), 'cradle', sim).world;

  it('refuses what has not been researched', () => {
    const world = onPad({});
    expect(applyCommand(world, { type: 'setSasMode', mode: 'prograde' }, sim).world).toBe(world);
    expect(applyCommand(world, { type: 'setSasMode', mode: 'off' }, sim).world).not.toBe(world);
  });

  it('allows it once researched', () => {
    const world = onPad({ researched: ['basics', 'sas'] });
    expect(activeVessel(applyCommand(world, { type: 'setSasMode', mode: 'prograde' }, sim).world)!.sasMode).toBe('prograde');
  });
});

/** Flies the sounding rocket straight up at full throttle, arms the parachute, lands, and recovers it. */
function hop(start: WorldState): { world: WorldState; events: SimEvent[]; peakM: number } {
  let world = payForLaunch(start, sounder(), sim);
  world = spawnOnPad(world, sounder(), 'cradle', sim).world;
  const events: SimEvent[] = [];
  const tick = (commands: Command[] = []): void => {
    const result = tickWorld(world, commands, sim);
    world = result.world;
    events.push(...result.events);
  };
  tick([{ type: 'setThrottle', value: 1 }, { type: 'stage' }]);
  let peakM = 0;
  for (let i = 0; i < 60 * 60 * 15 && activeVessel(world); i += 1) {
    const vessel = activeVessel(world)!;
    if (vessel.motion.kind === 'physics') {
      const r = vessel.motion.r;
      peakM = Math.max(peakM, Math.hypot(r.x, r.y) - sim.bodies.bodies['cradle']!.radiusM);
    }
    if (vessel.motion.kind === 'landed' && i > 60 * 10) break;
    // Arm the parachute once the engine is out.
    if (vessel.parachute.status === 'stowed' && i > 60 * 40) tick([{ type: 'stage' }]);
    else tick();
  }
  const landed = activeVessel(world);
  if (landed) tick([{ type: 'removeVessel', vesselId: landed.id }]);
  return { world, events, peakM };
}

describe('a career hop', () => {
  it('pays milestones and the refund; flying alone earns no science (Milestone KS: only experiments do)', () => {
    const start = careerWorld();
    const { world, events, peakM } = hop(start);
    const types = events.map((event) => event.type);
    const summary = `peak ${(peakM / 1000).toFixed(1)} km: ${types.filter((type) => !['engineIgnited', 'engineBurnout'].includes(type)).join(', ')}`;
    const career = world.career!;

    expect(types, summary).toContain('landed');
    expect(types, summary).not.toContain('destroyed');
    expect(career.scienceCollected, summary).toEqual({});
    expect(career.milestones, summary).toEqual(['reach10km']);
    // The first flight stays in the air: space is for later research.
    expect(peakM, summary).toBeLessThan(70_000);
    expect(peakM, summary).toBeGreaterThan(18_000);

    const scienceEarned = catalog.career.milestones.reach10km.science;
    expect(career.science, summary).toBeCloseTo(scienceEarned, 6);
    const refund = events.find((event) => event.type === 'recoveryPaid');
    expect(refund?.type === 'recoveryPaid' && refund.funds, summary).toBeGreaterThan(catalog.career.sponsorship.highAir);
    expect(refund, summary).toBeDefined();
    const cost = designCost(sounder(), catalog).totalFunds;
    expect(career.funds, summary).toBeCloseTo(
      catalog.career.startFunds - cost + catalog.career.milestones.reach10km.funds + (refund?.type === 'recoveryPaid' ? refund.funds : 0),
      6,
    );
  }, 60_000);

  it('pays each situation once: a second identical hop earns only the refund', () => {
    const first = hop(careerWorld()).world;
    const second = hop(first);
    expect(second.world.career!.science).toBeCloseTo(first.career!.science, 9);
    expect(second.events.some((event) => event.type === 'milestoneReached')).toBe(false);
  }, 60_000);

  it('pays sponsorship on every recovery, by the best place the capsule reached', () => {
    const { sponsorship, science } = catalog.career;
    expect(sponsorshipFunds([], catalog)).toBe(0);
    expect(sponsorshipFunds(['cradle:lowAir', 'cradle:highAir'], catalog)).toBe(sponsorship.highAir);
    expect(sponsorshipFunds(['cradle:highSpace', 'lumen:landed'], catalog)).toBe(sponsorship.landed * science.bodies['lumen']!.sponsorshipMultiplier);
  });

  it('makes a second, identical hop pay only its refund and sponsorship', () => {
    const first = hop(careerWorld()).world;
    const second = hop(first);
    const paid = second.events.find((event) => event.type === 'recoveryPaid');
    expect(paid?.type === 'recoveryPaid' && paid.science).toBe(0);
    expect(paid?.type === 'recoveryPaid' && paid.funds).toBeGreaterThan(sponsorshipFunds(['cradle:highAir'], catalog));
  }, 60_000);

  it('cannot turn the funds floor into funds by launching and recovering at once', () => {
    const capsuleOnly = blueprintFromStack('Pod', [{ id: 'capsule', partId: 'capsule' }]);
    const allMilestones = { milestones: ['reach10km', 'reachSpace', 'orbit', 'lumenFlyby'] };
    for (const design of [sounder(), capsuleOnly]) {
      // Nothing left: the programme covers the whole launch, and recovery refunds none of it.
      let world = launchDesign(careerWorld({ funds: 0, ...allMilestones }), design, 'cradle', sim);
      expect(activeVessel(world)!.fundedShare).toBe(0);
      expect(world.career!.funds).toBe(0);
      world = applyCommand(world, { type: 'removeVessel', vesselId: activeVessel(world)!.id }, sim).world;
      expect(world.career!.funds, design.name).toBe(0);
      expect(applyCommand(world, { type: 'upgradeLaunchpad' }, sim).world.career!.launchpadLevel).toBe(0);
    }
    // A little left: only the career's own share comes back.
    const own = 2_000;
    let partly = launchDesign(careerWorld({ funds: own }), sounder(), 'cradle', sim);
    partly = applyCommand(partly, { type: 'removeVessel', vesselId: activeVessel(partly)!.id }, sim).world;
    expect(partly.career!.funds).toBeLessThan(own);
    // With enough of its own, the career gets most of it back.
    let paid = launchDesign(careerWorld({ funds: 20_000 }), sounder(), 'cradle', sim);
    expect(activeVessel(paid)!.fundedShare).toBe(1);
    paid = applyCommand(paid, { type: 'removeVessel', vesselId: activeVessel(paid)!.id }, sim).world;
    // Recovered on the pad itself: the parts' share plus the whole near-pad bonus (2026-12-01).
    const back = recoveryBreakdown(sounder(), fullPropellant(assemble(sounder(), catalog)), catalog, 1, 1);
    expect(paid.career!.funds).toBeCloseTo(20_000 - designCost(sounder(), catalog).totalFunds + back.partsFunds + back.propellantFunds + back.nearPadFunds, 6);
  });

  it('refunds a recovered vessel by its parts and the propellant left', () => {
    const blueprint = sounder();
    const funds = recoveryFunds(blueprint, {}, catalog);
    expect(funds).toBeCloseTo(designCost(blueprint, catalog).partsFunds * catalog.career.recoveryPartFraction, 9);
  });
});
