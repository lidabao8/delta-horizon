import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { schwarzschildRadiusM } from '../math/gravDilation';
import { testSimWithoutMedium } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged } from '../vessel/deltaV';
import { capacityOf } from './charge';
import { toRails } from './rails';
import { shipTimeS } from './shipClock';
import { spawnInFlight } from './spawn';
import { emptyWorld, type WorldState } from './state';
import { tickWorld } from './warp';

// 2026-12-19 (interstellar plan check): inside a compact body's sphere batteries and boil-off run on ship time, gravity's slowing
// included, in physics and on rails alike. The T notes listed this as a limit; the plan check found the code already does it, and
// these tests keep it so.
const sim = testSimWithoutMedium();
const maw = getBody(sim.bodies, 'maw');
const rs = schwarzschildRadiusM(maw.mu);
const probe = () => staged(blueprintFromStack('Probe', [{ id: 'core', partId: 'probe-core' }, { id: 'pack', partId: 'battery-pack' }] as any), sim.catalog);
const tanker = () => staged(blueprintFromStack('Tanker', [{ id: 'capsule', partId: 'capsule' }, { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } }] as any), sim.catalog);

function circling(blueprint: ReturnType<typeof probe>, rails: boolean, warpIndex: number): WorldState {
  const r = 6 * rs;
  const world = spawnInFlight(emptyWorld(), blueprint, 'maw', { r: { x: r, y: 0 }, v: { x: 0, y: Math.sqrt(maw.mu / r) } }, 0, sim).world;
  return { ...world, warpIndex, vessels: world.vessels.map((vessel) => (rails ? toRails({ ...vessel, sasMode: 'off' as const }, world.timeS) : { ...vessel, sasMode: 'off' as const })) };
}
/** The same craft coasting slowly between the stars, where ship time is home time: the rate per second with no slowing. */
function reference(blueprint: ReturnType<typeof probe>): WorldState {
  const world = spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: { x: 1.5e15, y: 4e15 }, v: { x: 1000, y: 0 } }, 0, sim).world;
  return { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, sasMode: 'off' as const })) };
}
const run = (world: WorldState, ticks: number): WorldState => {
  let current = world;
  for (let tick = 0; tick < ticks; tick += 1) current = tickWorld(current, [], sim).world;
  return current;
};

describe('ship systems on ship time near the Maw', () => {
  it('a battery drains at the same rate per second of ship time in physics and on rails, slower than per home second', () => {
    const rates = [run(circling(probe(), false, 0), 600), run(circling(probe(), true, 6), 20)].map((end) => {
      const vessel = end.vessels[0]!;
      const shipS = shipTimeS(vessel, end.timeS);
      expect(shipS).toBeLessThan(0.9 * end.timeS);
      const capacityJ = capacityOf(vessel, sim);
      return (capacityJ - vessel.chargeJ!) / shipS;
    });
    const far = run(reference(probe()), 600);
    const farRate = (capacityOf(far.vessels[0]!, sim) - far.vessels[0]!.chargeJ!) / far.timeS;
    expect(farRate).toBeGreaterThan(0);
    expect(rates[0]! / farRate).toBeCloseTo(1, 4);
    expect(rates[1]! / farRate).toBeCloseTo(1, 4);
  });

  it('boil-off follows ship time the same way in physics and on rails', () => {
    const rates = [run(circling(tanker(), false, 0), 600), run(circling(tanker(), true, 8), 50)].map((end) => {
      const vessel = end.vessels[0]!;
      const heldKg = circling(tanker(), false, 0).vessels[0]!.propellant['tank']!;
      return -Math.log(vessel.propellant['tank']! / heldKg) / shipTimeS(vessel, end.timeS);
    });
    expect(rates[0]!).toBeGreaterThan(0);
    expect(rates[1]! / rates[0]!).toBeCloseTo(1, 4);
  });
});
