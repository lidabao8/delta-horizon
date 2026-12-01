import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { applyCommand } from '../world/commands';
import { emptyRecords, recordsBeaten } from '../world/records';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { designCost, recoveryBreakdown, recoveryFunds } from './costs';
import { launchDesign, launchLoaned, launchRefusal } from './launch';
import { newCareer, withScienceFacilities } from './state';
import { allowed, lockedIssues, withLoan } from './tech';
import { nearPad } from './update';
import { assemble, fullPropellant } from '../vessel/assemble';

/** 2026-12-01: the recovery breakdown and near-pad bonus, the tutorial's lent rocket, and Science games' buildings. */

const sim = testSim();
const catalog = sim.catalog;
const home = sim.bodies.homeId;
const careerWorld = (): WorldState => ({ ...emptyWorld(), career: newCareer(catalog) });

/** Launches the starter rocket in a career with research for it, and moves the standing vessel `fromPadM` along the ground. */
function standing(fromPadM: number): WorldState {
  const world: WorldState = { ...careerWorld(), career: { ...newCareer(catalog), researched: catalog.tech.map((node) => node.id), launchpadLevel: 4, funds: 1e6 } };
  const launched = launchDesign(world, starterRocket(), home, sim);
  const body = getBody(sim.bodies, home);
  return {
    ...launched,
    vessels: launched.vessels.map((vessel) =>
      vessel.motion.kind === 'landed' ? { ...vessel, motion: { kind: 'landed' as const, longitudeRad: body.launchSite!.longitudeRad + fromPadM / body.radiusM } } : vessel,
    ),
  };
}

function recover(world: WorldState) {
  const vessel = activeVessel(world)!;
  const result = applyCommand(world, { type: 'removeVessel', vesselId: vessel.id }, sim);
  const paid = result.events.find((event) => event.type === 'recoveryPaid');
  if (paid?.type !== 'recoveryPaid') throw new Error('no recovery event');
  return { paid, world: result.world, before: world };
}

describe('recovery breakdown', () => {
  it('without the near-pad share, matches the old recovery figure', () => {
    const blueprint = starterRocket();
    const propellant = fullPropellant(assemble(blueprint, catalog));
    const paid = recoveryBreakdown(blueprint, propellant, catalog);
    expect(paid.nearPadFunds).toBe(0);
    expect(paid.partsFunds + paid.propellantFunds).toBeCloseTo(recoveryFunds(blueprint, propellant, catalog), 6);
  });

  it('pays the whole bonus on the pad, none beyond the range, and never more than the parts cost', () => {
    const blueprint = starterRocket();
    const propellant = fullPropellant(assemble(blueprint, catalog));
    const parts = designCost(blueprint, catalog).partsFunds;
    const bonus = catalog.career.recoveryNearPad!.bonusFraction;
    expect(recoveryBreakdown(blueprint, propellant, catalog, 1, 1).nearPadFunds).toBeCloseTo(parts * bonus, 6);
    expect(recoveryBreakdown(blueprint, propellant, catalog, 1, 0).nearPadFunds).toBe(0);
    const top = recoveryBreakdown(blueprint, propellant, catalog, 1, 5);
    expect(top.partsFunds + top.nearPadFunds).toBeLessThanOrEqual(parts + 1e-9);
  });

  it('the near-pad share falls evenly with distance along the ground', () => {
    const withinM = catalog.career.recoveryNearPad!.withinM;
    expect(nearPad(activeVessel(standing(0))!, sim).share).toBeCloseTo(1, 6);
    expect(nearPad(activeVessel(standing(withinM / 2))!, sim).share).toBeCloseTo(0.5, 3);
    expect(nearPad(activeVessel(standing(withinM * 2))!, sim).share).toBe(0);
    expect(nearPad(activeVessel(standing(1234))!, sim).distanceM).toBeCloseTo(1234, 1);
  });

  it('the recovery event carries the breakdown, which adds up to what was paid', () => {
    for (const fromPadM of [0, 4000, 30000]) {
      const { paid, world, before } = recover(standing(fromPadM));
      const b = paid.breakdown!;
      expect(b.partsFunds + b.propellantFunds + b.nearPadFunds + b.sponsorshipFunds).toBeCloseTo(paid.funds, 6);
      expect(b.situationScience + b.experimentScience).toBeCloseTo(paid.science, 6);
      expect(world.career!.funds - before.career!.funds).toBeCloseTo(paid.funds, 6);
      if (fromPadM >= catalog.career.recoveryNearPad!.withinM) expect(b.nearPadFunds).toBe(0);
      else expect(b.nearPadFunds).toBeGreaterThan(0);
    }
  });

  it('a Science game pays no funds of any kind', () => {
    const base = standing(0);
    const { paid } = recover({ ...base, rules: { ...base.rules, scienceMode: true } });
    expect(paid.funds).toBe(0);
    expect(paid.breakdown!.partsFunds + paid.breakdown!.nearPadFunds + paid.breakdown!.sponsorshipFunds).toBe(0);
  });
});

describe('the tutorial rocket on loan', () => {
  it('a new career cannot launch the starter rocket, but may on loan, for free and with nothing paid back for parts', () => {
    const world = careerWorld();
    expect(launchRefusal(world, starterRocket(), sim)?.kind).toBe('locked');
    expect(lockedIssues(starterRocket(), withLoan(allowed(world.career, catalog), starterRocket(), catalog), catalog)).toEqual([]);
    const launched = launchLoaned(world, starterRocket(), home, sim);
    expect(launched.career!.funds).toBe(world.career!.funds);
    expect(activeVessel(launched)!.fundedShare).toBe(0);
    const { paid } = recover(launched);
    expect(paid.breakdown!.partsFunds + paid.breakdown!.propellantFunds + paid.breakdown!.nearPadFunds).toBe(0);
  });

  it('the loan adds only the lent rocket’s parts', () => {
    const rules = withLoan(allowed(newCareer(catalog), catalog), starterRocket(), catalog);
    expect(rules.parts!.has('decoupler')).toBe(true);
    expect(rules.parts!.has('engine-n')).toBe(false);
    expect(withLoan(allowed(null, catalog), starterRocket(), catalog).parts).toBeNull();
  });
});

describe('Science games', () => {
  it('have the launchpad at its top level; careers keep theirs', () => {
    const top = catalog.career.launchpad.length - 1;
    expect(withScienceFacilities(newCareer(catalog), catalog, true).launchpadLevel).toBe(top);
    expect(withScienceFacilities(newCareer(catalog), catalog, false).launchpadLevel).toBe(0);
  });
});

describe('records beaten', () => {
  it('lists only records that already stood and were beaten', () => {
    const before = { ...emptyRecords(), highestM: { cradle: 50_000 }, fastestMS: {}, farthestFromHomeM: 0 };
    const after = { ...before, highestM: { cradle: 90_000, lumen: 5_000 }, fastestMS: { cradle: 2_000 }, farthestFromHomeM: 1e6 };
    const lines = recordsBeaten(before, after, (id) => id);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('highest above cradle');
    expect(recordsBeaten(null, after, (id) => id)).toEqual([]);
  });
});
