import { describe, expect, it } from 'vitest';
import { capsuleParts, stack } from '../testing/designs';
import { Pilot } from '../testing/flights';
import { golden, normalise } from '../testing/golden';
import { testSim } from '../testing/sim';
import { spawnOnPad } from './spawn';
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

function fly() {
  const tank = (d: number, l: number) => ({ diameterM: d, lengthM: l });
  const returner = stack('Lumen return', [
    ['shield', 'heat-shield'],
    ...capsuleParts,
    // Stages enlarged and a Heavy Engine below (2026-12-20, 76 t): the 2026-12-19 rebalance left the 30 t design short of Δv.
    ['ascent-tank', 'tank', tank(1.25, 2)],
    ['ascent-engine', 'engine-l'],
    ['d3', 'decoupler'],
    ['descent-tank', 'tank', tank(1.25, 2)],
    ['descent-engine', 'engine-a', { thrustLimit: 0.15 }],
    ['d2', 'decoupler'],
    ['transfer-tank', 'tank', tank(1.25, 4)],
    ['transfer-engine', 'engine-v'],
    ['d1', 'decoupler'],
    ['booster-tank', 'tank', tank(3, 7)],
    ['booster-engine', 'engine-h'],
  ]);
  // Launched in Sandbox since 2026-12-20 (it was launched from a career with the tree of the time).
  const pilot = new Pilot(spawnOnPad(emptyWorld(), returner, 'cradle', sim).world, sim);
  const stages: unknown[] = [];
  const mark = (label: string) => stages.push({ label, world: normalise(pilot.world) });
  pilot.flyToOrbitProgram();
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
    // Dropped stages fall and crash since 2026-11-29; the vessel flown is never lost.
    expect(fresh.events.some((event: { type: string; isDebris?: boolean }) => event.type === 'destroyed' && !event.isDebris)).toBe(false);
  }, 600_000);
});
