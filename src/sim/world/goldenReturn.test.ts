import { describe, expect, it } from 'vitest';
import { newCareer } from '../career/state';
import { launchDesign } from '../career/launch';
import { capsuleParts, stack } from '../testing/designs';
import { Pilot } from '../testing/flights';
import { golden, normalise } from '../testing/golden';
import { testSim } from '../testing/sim';
import { emptyWorld } from './state';

/**
 * Golden regression for Milestone 11, step 11a-1 (second record): the whole
 * Lumen return, which sits on a knife-edge of heat and drag (Milestone 10):
 * pad, orbit, transfer, landing on Lumen, lift-off, the burn home and the
 * parachute landing. The WHOLE world is recorded at each stage (part
 * temperatures and ablator included), so the root change cannot move them.
 * Written with the body id 'cradle' so it runs on the code before and after.
 * To re-record (only when a change to flight is meant):
 * `UPDATE_GOLDEN=1 npx vitest run src/sim/world/goldenReturn.test.ts`.
 */
const sim = testSim();
const catalog = sim.catalog;

function fly() {
  const tank = (d: number, l: number) => ({ diameterM: d, lengthM: l });
  const returner = stack('Lumen return', [
    ['shield', 'heat-shield'],
    ...capsuleParts,
    ['ascent-tank', 'tank', tank(1.25, 1.2)],
    ['ascent-engine', 'engine-l'],
    ['d3', 'decoupler'],
    ['descent-tank', 'tank', tank(1.25, 1.4)],
    ['descent-engine', 'engine-a', { thrustLimit: 0.15 }],
    ['d2', 'decoupler'],
    ['transfer-tank', 'tank', tank(1.25, 2.0)],
    ['transfer-engine', 'engine-v'],
    ['d1', 'decoupler'],
    ['booster-tank', 'tank', tank(2.5, 3.4)],
    ['booster-engine', 'engine-a'],
  ]);
  // The tree as it was when this was recorded: the Milestone 9 nodes (probes, power, radio) do not change a flight, only the list.
  // The nodes as they were when this was recorded (before Milestone 9), written out so later changes to the tree leave the record alone.
  // Three of them (drogueChutes, structure, thrustVectoring) are retired since Milestone 12t; a career that bought them keeps their parts.
  const researched = ['basics', 'staging', 'tankage', 'sas', 'heavyTankage', 'navigation', 'drogueChutes', 'solidMotors', 'heatShields', 'deepThrottle', 'vacuumEngine', 'thrustVectoring', 'landerEngine', 'sideBoosters', 'structure', 'landingLegs', 'docking', 'instruments', 'fields', 'surfaceScience'];
  const career = { ...newCareer(catalog), researched, launchpadLevel: 3, funds: 1e6 };
  const pilot = new Pilot(launchDesign({ ...emptyWorld(), career }, returner, 'cradle', sim), sim);
  const stages: unknown[] = [];
  const mark = (label: string) => stages.push({ label, world: normalise(pilot.world) });
  pilot.flyToOrbit(100);
  mark('in orbit');
  pilot.transferToLumen();
  pilot.arriveAtLumen(30_000);
  mark('arrived at Lumen');
  pilot.descendTo(150_000);
  pilot.landUnderPower();
  mark('landed on Lumen');
  pilot.flyToOrbit(40, { apoapsisM: 30_000, periapsisM: 20_000, kickAboveM: 500 });
  mark('in orbit round Lumen');
  pilot.headHome(24_000);
  mark('burn home planned and flown');
  pilot.tick([{ type: 'setThrottle', value: 0 }]);
  for (let i = 0; i < 4 && pilot.flying && pilot.read().parachute === 'stowed'; i += 1) pilot.tick([{ type: 'stage' }]);
  for (let i = 0; i < 60 * 60 * 40 && pilot.flying && !pilot.read().landed; i += 1) pilot.tick();
  mark('home');
  return normalise({ stages, events: pilot.events.map((event) => ({ ...event })) });
}

describe('the whole Lumen return, as it was before Milestone 11', () => {
  it('flies exactly as recorded, heat and all', () => {
    const fresh = fly();
    const recorded = golden('golden/mission-lumen-return.json', () => fresh);
    expect(fresh).toEqual(recorded);
    const kinds = fresh.events.map((event: { type: string }) => event.type);
    expect(kinds).toContain('landed');
    expect(kinds).not.toContain('destroyed');
  }, 600_000);
});
