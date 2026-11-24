import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../../data/blueprintSchema';
import { G0_MS2 } from '../../constants';
import { Pilot } from '../../testing/flights';
import { testSim } from '../../testing/sim';
import { blueprintFromStack } from '../../vessel/blueprint';
import { deltaVBudget } from '../../vessel/budget';
import { withStoredPlaces } from '../../vessel/placement';
import { emptyWorld, type WorldState } from '../../world/state';
import { designCost } from '../costs';
import { launchDesign, launchMassLimitKg, launchRefusal } from '../launch';
import { newCareer } from '../state';

/**
 * Milestone 18 audit: reference missions for the content of Milestones 9 to 11 (docs/roadmap.md part 6). The relay satellite is
 * flown from the pad by the scripted pilot; the planet missions are by Δv budget (the pilot does not fly planet transfers: see
 * aimedTransfer.ts), against the best stack each launchpad takes.
 */
const sim = testSim();
const catalog = sim.catalog;

/**
 * A relay satellite for the 9 t pad: probe core with Solar Cells, a mirrored pair of Small Relays on a Vacuum Engine upper stage, an
 * Engine A first stage. The pair matters: one relay on one side moves the mass off the axis and the rocket tips over (a 4.46 t probe
 * rocket with a single Relay Dish fell back within 31 s); mirrored, the same rocket flies like one with no side parts.
 */
function relaySatellite(): Blueprint {
  const base = blueprintFromStack('Relay satellite', [
    { id: 'core', partId: 'probe-core' },
    { id: 'upper-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 1.2 } },
    { id: 'upper-engine', partId: 'engine-v' },
    { id: 'decoupler', partId: 'decoupler' },
    { id: 'first-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 3.7 } },
    { id: 'first-engine', partId: 'engine-a' },
  ]);
  const relays = (['left', 'right'] as const).map((node) => ({ id: `relay-${node}`, partId: 'small-relay', attachedTo: { instanceId: 'upper-tank', node, alongM: 0.6 } }));
  const placed = withStoredPlaces({ ...base, parts: [...base.parts, ...relays] }, catalog);
  const core = placed.parts.find((part) => part.id === 'core')!;
  return { ...placed, parts: [...placed.parts, { id: 'cells', partId: 'solar-cells', attachedTo: { instanceId: 'core', node: 'overlay' }, place: { ...core.place! } }] };
}

describe('Milestone 18 audit: reference missions', () => {
  it('a relay satellite from the 9 t pad reaches orbit and earns First satellite and First relay (flown)', () => {
    const design = relaySatellite();
    const career = { ...newCareer(catalog), researched: catalog.tech.map((node) => node.id), milestones: ['reach10km', 'reachSpace', 'returnFromSpace', 'orbit'] as never[], launchpadLevel: 2, funds: 100_000 };
    const world: WorldState = { ...emptyWorld(), career };
    const cost = designCost(design, catalog);
    expect(cost.massKg).toBeLessThanOrEqual(launchMassLimitKg(career, sim));
    expect(launchRefusal(world, design, sim)).toBeNull();
    const tries: string[] = [];
    let reached: string[] = [];
    for (const kick of [130, 170]) {
      const pilot = new Pilot(launchDesign(world, design, 'cradle', sim), sim);
      pilot.flyToOrbit(kick, { apoapsisM: 120_000, periapsisM: 75_000 });
      reached = pilot.events.flatMap((event) => (event.type === 'milestoneReached' ? [event.milestone] : []));
      tries.push(`push ${kick}: ${pilot.log.at(-1)}; ${reached.join(', ') || 'none'}`);
      if (reached.includes('firstRelay')) break;
    }
    console.log(`relay satellite: ${(cost.massKg / 1000).toFixed(2)} t, ₣${cost.totalFunds.toFixed(0)}\n${tries.join('\n')}`);
    expect(reached, tries.join('\n')).toEqual(expect.arrayContaining(['firstSatellite', 'firstRelay']));
  }, 600_000);

  /** The most vacuum Δv a three-stage stack (Engine A, then Vacuum Engine stages) gives a payload within a pad's mass, by search. */
  function bestStackDeltaV(padKg: number, payloadKg: number): number {
    const a = catalog.parts['engine-a']!;
    const v = catalog.parts['engine-v']!;
    const dec = catalog.parts['decoupler']!.dryMassKg;
    const dry = catalog.parts['tank']!.tank!.dryMassFraction;
    const dv = (isp: number, m0: number, m1: number): number => isp * G0_MS2 * Math.log(m0 / m1);
    let best = 0;
    const step = padKg / 40;
    for (let p3 = step; p3 < padKg; p3 += step) {
      for (let p2 = step; p2 < padKg; p2 += step) {
        const top = payloadKg + v.dryMassKg + (1 + dry) * p3;
        const mid = top + dec + v.dryMassKg + (1 + dry) * p2;
        // Engine A must lift the whole rocket: 400 kN against the pad's weight, one engine per 25 t or part of it.
        const engines = Math.ceil(padKg / 25_000);
        const p1 = (padKg - mid - dec - engines * a.dryMassKg) / (1 + dry);
        if (p1 <= 0) continue;
        const m0 = mid + dec + engines * a.dryMassKg + (1 + dry) * p1;
        if (m0 > padKg + 1) continue;
        const total = dv(a.engine!.ispVacS, m0, m0 - p1) + dv(v.engine!.ispVacS, mid, mid - p2) + dv(v.engine!.ispVacS, top, top - p3);
        best = Math.max(best, total);
      }
    }
    return best;
  }

  it('prints what each destination asks against what the 30 t and 100 t pads give a capsule (by Δv budget)', () => {
    const legs = Object.fromEntries(deltaVBudget(sim.bodies).map((leg) => [leg.id, leg]));
    // A capsule, parachute and heat shield: what comes home.
    const payloadKg = ['capsule', 'parachute', 'heat-shield'].reduce((sum, id) => sum + catalog.parts[id]!.dryMassKg, 0);
    const pads = [catalog.career.launchpad[3]!.massLimitKg, catalog.career.launchpad[4]!.massLimitKg];
    const have = pads.map((pad) => bestStackDeltaV(pad, payloadKg));
    const missions: [string, number][] = [
      ['Lumen landing', legs['lumenLanding']!.cumulativeMS],
      ['Lumen landing and return', legs['lumenLanding']!.cumulativeMS + legs['return']!.legMS],
      ['Ember flyby', legs['emberTransfer']!.cumulativeMS],
      ['Vesper landing (propulsive capture, then the air)', legs['vesperLanding']!.cumulativeMS],
      ['Rust landing', legs['rustLanding']!.cumulativeMS],
      ['Rust landing and return', legs['rustLanding']!.cumulativeMS + legs['rustLanding']!.legMS + legs['rustOrbit']!.legMS],
      ['Ember landing', legs['emberLanding']!.cumulativeMS],
    ];
    const lines = [`| Mission | Δv from the pad | 30 t pad gives ${have[0]!.toFixed(0)} | 100 t pad gives ${have[1]!.toFixed(0)} |`, '|---|---:|---|---|'];
    const verdict = (need: number, got: number): string => (got >= need * 1.15 ? 'yes, 15% spare' : got >= need ? 'only just' : 'no');
    for (const [name, need] of missions) lines.push(`| ${name} | ${need.toFixed(0)} | ${verdict(need, have[0]!)} | ${verdict(need, have[1]!)} |`);
    console.log(`payload ${payloadKg} kg (capsule, parachute, shield); three-stage stacks, vacuum Δv\n${lines.join('\n')}`);
    // Every mission that exists can be done from the 100 t pad, and the inner system asks for more than the 30 t pad's best.
    for (const [name, need] of missions) expect(have[1]!, name).toBeGreaterThan(need);
    // The 30 t pad covers a Rust return only just (under the 15% margin the career's other checks keep).
    expect(have[0]!).toBeLessThan((legs['rustLanding']!.cumulativeMS + legs['rustLanding']!.legMS + legs['rustOrbit']!.legMS) * 1.15);
  });
});
