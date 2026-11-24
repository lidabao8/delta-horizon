import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../../data/blueprintSchema';
import type { MilestoneId } from '../../data/careerSchema';
import { Pilot } from '../../testing/flights';
import { lumenRocket, orbiter, sounder, spaceHopper } from '../../testing/designs';
import { testSim } from '../../testing/sim';
import { fullPropellant, assemble } from '../../vessel/assemble';
import { emptyWorld, type WorldState } from '../../world/state';
import { designCost, recoveryFunds, sponsorshipFunds } from '../costs';
import { fundsFloor, launchDesign, launchRefusal } from '../launch';
import { newCareer } from '../state';

/**
 * Milestone 18 audit: the economy. Recovery, sponsorship and the funds floor (the exploit list in docs/roadmap.md part 6).
 * Static where it can be; one hop is flown with the scripted pilot to measure a sponsorship flight's net funds and time.
 */
const sim = testSim();
const catalog = sim.catalog;
const designs: Blueprint[] = [sounder, spaceHopper, orbiter, lumenRocket('Lumen flyby', 0.5), lumenRocket('Lumen lander', 0.1)];
const k = (n: number): string => `₣${(n / 1000).toFixed(1)}k`;

describe('Milestone 18 audit: the economy', () => {
  it('recovery never refunds more than was paid, under every rule preset, even recovered full', () => {
    for (const [name, rules] of Object.entries(catalog.career.rulePresets)) {
      for (const design of designs) {
        const paid = designCost(design, catalog, rules.partCostMult).totalFunds;
        const back = recoveryFunds(design, fullPropellant(assemble(design, catalog)), catalog, rules.partCostMult);
        expect(back, `${name}: ${design.name}`).toBeLessThan(paid);
      }
    }
  });

  it('prints the reference rockets’ cost against the funds floor at their gate', () => {
    const gateOf: Record<string, MilestoneId[]> = {
      Sounder: [],
      'Space hopper': ['reachSpace'],
      Orbiter: ['reachSpace'],
      'Lumen flyby': ['reachSpace', 'orbit'],
      'Lumen lander': ['reachSpace', 'orbit', 'lumenFlyby'],
    };
    const lines = ['| Rocket | Launch mass | Cost | Funds floor when flown | Paid by the floor alone |', '|---|---:|---:|---:|---|'];
    for (const design of designs) {
      const cost = designCost(design, catalog);
      const floor = fundsFloor({ ...newCareer(catalog), milestones: gateOf[design.name]! }, sim);
      lines.push(`| ${design.name} | ${(cost.massKg / 1000).toFixed(2)} t | ${k(cost.totalFunds)} | ${k(floor)} | ${cost.totalFunds <= floor ? 'yes' : 'no'} |`);
    }
    console.log(lines.join('\n'));
    // Finding F3: after a Lumen flyby, the floor (₣45k) pays for a whole Lumen lander; money stops mattering (known since Milestone 2).
    const lander = designCost(designs[4]!, catalog).totalFunds;
    expect(lander).toBeLessThan(fundsFloor({ ...newCareer(catalog), milestones: ['reachSpace', 'orbit', 'lumenFlyby'] }, sim));
  });

  it('sponsorship per recovered flight, by the best place reached', () => {
    const lines = ['| Place | Sponsorship |', '|---|---:|'];
    for (const body of ['cradle', 'lumen', 'vesper', 'rust', 'ember']) {
      for (const band of ['highAir', 'lowSpace', 'highSpace', 'landed'] as const) {
        if ((body === 'cradle' && band === 'landed') || (band === 'highAir' && !sim.bodies.bodies[body]!.atmosphere)) continue;
        lines.push(`| ${body} ${band} | ${k(sponsorshipFunds([`${body}:${band}`], catalog))} |`);
      }
    }
    console.log(lines.join('\n'));
    // A Lumen loop (high space, recovered) pays ₣16k: more than a first docking or a first satellite (₣20k) is only once.
    expect(sponsorshipFunds(['lumen:highSpace'], catalog)).toBe(16_000);
  });

  it('a hop to high space paid by the floor alone earns its sponsorship from nothing (flown)', () => {
    // A broke career after reaching space: funds 0, so the floor (₣12k) pays the whole hopper and the career's share is nothing.
    const career = { ...newCareer(catalog), funds: 0, researched: ['basics', 'staging'], milestones: ['reach10km', 'reachSpace', 'returnFromSpace'] as MilestoneId[], launchpadLevel: 1, recorded: ['cradle:lowAir', 'cradle:highAir', 'cradle:lowSpace', 'cradle:highSpace'], returned: ['cradle:lowAir', 'cradle:highAir', 'cradle:lowSpace', 'cradle:highSpace'] };
    const world: WorldState = { ...emptyWorld(), career };
    expect(launchRefusal(world, spaceHopper, sim)).toBeNull();
    const pilot = new Pilot(launchDesign(world, spaceHopper, 'cradle', sim), sim);
    const startS = pilot.world.timeS;
    pilot.tick([{ type: 'setThrottle', value: 1 }, { type: 'stage' }]);
    let peakM = 0;
    for (let i = 0; i < 60 * 3000 && pilot.flying && !pilot.read().landed; i += 1) {
      peakM = Math.max(peakM, pilot.read().altitudeM);
      const armChute = !pilot.read().thrusting && pilot.read().verticalSpeedMS < 0 && pilot.read().parachute === 'stowed';
      pilot.tick(armChute ? [{ type: 'stage' }] : []);
    }
    const flightS = pilot.world.timeS - startS;
    expect(pilot.flying && pilot.read().landed, `peak ${peakM}`).toBe(true);
    pilot.tick([{ type: 'removeVessel', vesselId: pilot.vessel().id }]);
    const net = pilot.world.career!.funds;
    console.log(`floor-paid hop: peak ${(peakM / 1000).toFixed(0)} km, ${(flightS / 60).toFixed(1)} min of game time (about ${(flightS / 60 / 4).toFixed(1)} min at 4× warp), funds 0 → ${k(net)}`);
    // Finding F4: sponsorship is the repeatable income, and the floor makes it free: about ₣4k a hop from an empty account.
    expect(net).toBeGreaterThan(3_000);
    expect(net).toBeLessThan(catalog.career.milestones.reachSpace.funds);
  }, 600_000);
});
