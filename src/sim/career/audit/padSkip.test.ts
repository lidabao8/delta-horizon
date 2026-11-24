import { describe, expect, it } from 'vitest';
import type { MilestoneId } from '../../data/careerSchema';
import { Pilot } from '../../testing/flights';
import { stack } from '../../testing/designs';
import { testSim } from '../../testing/sim';
import { emptyWorld, type WorldState } from '../../world/state';
import { designCost } from '../costs';
import { launchDesign, launchMassLimitKg, launchRefusal } from '../launch';
import { newCareer } from '../state';

/**
 * Milestone 18 audit: can a part added after Milestone 2 skip a launchpad? progression.test.ts shows the 4.5 t pad's best capsule
 * rocket cannot reach orbit. A probe core (60 kg against a capsule and parachute's 900 kg) unlocks with "reach space", which the
 * 4.5 t pad already earns, so the same pad is flown here with a probe on top. Flown with the scripted pilot.
 */
const sim = testSim();
const catalog = sim.catalog;

describe('Milestone 18 audit: skipping the 9 t launchpad with a probe', () => {
  it('the 4.5 t pad puts a probe in orbit, earning First orbit and First satellite before the 9 t pad (finding)', () => {
    // After the space hopper: Staging, the Stability system and Probes (15 + 15 + 30 science, 60 of the 70 the career has by then).
    const career = { ...newCareer(catalog), researched: ['basics', 'staging', 'sas', 'probes'], milestones: ['reach10km', 'reachSpace', 'returnFromSpace'] as MilestoneId[], launchpadLevel: 1, funds: 30_000 };
    const world: WorldState = { ...emptyWorld(), career };
    const probe = stack('Probe on the 4.5 t pad', [
      ['core', 'probe-core'],
      ['tank', 'tank', { diameterM: 1, lengthM: 4.3 }],
      ['engine', 'engine-a', { thrustLimit: 0.5 }],
    ]);
    const cost = designCost(probe, catalog);
    expect(cost.massKg).toBeLessThanOrEqual(launchMassLimitKg(career, sim));
    expect(launchRefusal(world, probe, sim)).toBeNull();
    const results: string[] = [];
    let best: { lowPointKm: number; milestones: string[] } = { lowPointKm: -Infinity, milestones: [] };
    for (const kick of [130, 170, 200]) {
      const pilot = new Pilot(launchDesign(world, probe, 'cradle', sim), sim);
      pilot.flyToOrbit(kick, { apoapsisM: 120_000, periapsisM: 71_000 });
      const lowPointKm = pilot.flying ? (pilot.read().periapsisAltitudeM ?? -Infinity) / 1000 : -Infinity;
      const milestones = pilot.events.flatMap((event) => (event.type === 'milestoneReached' ? [event.milestone] : []));
      results.push(`push ${kick}: low point ${lowPointKm.toFixed(0)} km, ${milestones.join(', ') || 'no milestones'}`);
      if (lowPointKm > best.lowPointKm) best = { lowPointKm, milestones };
    }
    console.log(`4.5 t probe (${(cost.massKg / 1000).toFixed(2)} t, ₣${cost.totalFunds.toFixed(0)}):\n${results.join('\n')}`);
    // Half thrust (the lowest Sounding rockets allows) and a coast to 120 km: drag, not Δv (about 4.4 km/s in vacuum), was what limited
    // full-thrust profiles. Finding F5: the probe reaches orbit and is paid First orbit (₣25k, 20 science) and First satellite (₣20k, 20 science).
    expect(best.lowPointKm, results.join('\n')).toBeGreaterThan(70);
    expect(best.milestones).toEqual(expect.arrayContaining(['orbit', 'firstSatellite']));
  }, 600_000);
});
