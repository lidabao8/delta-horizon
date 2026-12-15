import { describe, expect, it } from 'vitest';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { testSimWithoutMedium } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged } from '../vessel/deltaV';
import { vesselAssembly } from '../vessel/merged';
import { advanceCharge, capacityOf } from './charge';
import { boilOffRates, upkeepFuel } from './fuelUpkeep';
import { thrustShare } from './fusionEngine';
import { toRails } from './rails';
import { shipTimeS } from './shipClock';
import { spawnInFlight } from './spawn';
import { emptyWorld, type WorldState } from './state';
import { tickWorld } from './warp';

/** Milestone R step R5: batteries, boil-off and fusion timers run on each vessel's own clock above 1% of c. */
// Milestone I: these flights measure time and propellant only; the medium (dust on an unshielded front) is left out.
const sim = testSimWithoutMedium();
const C = SPEED_OF_LIGHT_MS;
const DEEP = { x: 1.5e15, y: 4e15 };
const GAMMA_2 = (Math.sqrt(3) / 2) * C;

const probe = () => staged(blueprintFromStack('Probe', [{ id: 'core', partId: 'probe-core' }, { id: 'pack', partId: 'battery-pack' }] as any), sim.catalog);
const tanker = () => staged(blueprintFromStack('Tanker', [{ id: 'capsule', partId: 'capsule' }, { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } }] as any), sim.catalog);

function coasting(blueprint: ReturnType<typeof probe>, speedMS: number, warpIndex: number): WorldState {
  const world = spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: DEEP, v: { x: speedMS, y: 0 } }, 0, sim).world;
  return { ...world, warpIndex, vessels: world.vessels.map((vessel) => toRails({ ...vessel, sasMode: 'off' }, world.timeS)) };
}

const run = (world: WorldState, ticks: number): WorldState => {
  let current = world;
  for (let tick = 0; tick < ticks; tick += 1) current = tickWorld(current, [], sim).world;
  return current;
};

describe('ship systems on ship time', () => {
  it('a battery draining at γ = 2 lasts twice as long in home time', () => {
    const slow = run(coasting(probe(), 0.0099 * C, 6), 120);
    const fast = run(coasting(probe(), GAMMA_2, 6), 60);
    expect(fast.timeS).toBeCloseTo(slow.timeS, 9);
    const capacityJ = capacityOf(slow.vessels[0]!, sim);
    const slowUsed = capacityJ - slow.vessels[0]!.chargeJ!;
    const fastUsed = capacityJ - fast.vessels[0]!.chargeJ!;
    expect(slowUsed).toBeGreaterThan(0);
    expect(fastUsed / slowUsed).toBeCloseTo(0.5, 9);
  });

  it('boil-off over a coast between the stars follows the closed form in ship time, at the interstellar floor', () => {
    const start = coasting(tanker(), 0.6 * C, 12);
    const heldKg = start.vessels[0]!.propellant['tank']!;
    const end = run(start, 40);
    expect(end.timeS).toBeGreaterThan(1e7);
    const vessel = end.vessels[0]!;
    const rate = boilOffRates(vesselAssembly(vessel, sim.catalog), Infinity, sim).get('tank')!;
    const shipS = shipTimeS(vessel, end.timeS);
    expect(vessel.propellant['tank']! / (heldKg * Math.exp(-rate * shipS))).toBeCloseTo(1, 9);
    // The interstellar floor is 0.02 against 0.25 inside a system (user, 2026-12-14).
    const inSystem = boilOffRates(vesselAssembly(vessel, sim.catalog), 1e30, sim).get('tank')!;
    expect(rate / inSystem).toBeCloseTo(0.02 / 0.25, 12);
  });

  it('is bit-for-bit today’s below the threshold (a rate of 1 changes nothing)', () => {
    const world = coasting(probe(), 0.0099 * C, 6);
    const vessel = { ...world.vessels[0]!, chargeJ: 1e6 };
    const assembly = vesselAssembly(vessel, sim.catalog);
    expect(advanceCharge(vessel, assembly, 0, 1000, sim, 0, 1)).toEqual(advanceCharge(vessel, assembly, 0, 1000, sim));
    const half = advanceCharge(vessel, assembly, 0, 1000, sim, 0, 0.5);
    expect(1e6 - half.chargeJ!).toBeCloseTo((1e6 - advanceCharge(vessel, assembly, 0, 1000, sim).chargeJ!) / 2, 6);
    const tank = coasting(tanker(), 0.0099 * C, 6).vessels[0]!;
    expect(upkeepFuel(tank, 0, 1e5, sim, 1)).toEqual(upkeepFuel(tank, 0, 1e5, sim));
  });

  it('a fusion engine spools up over ship time', () => {
    const def = sim.catalog.parts[Object.keys(sim.catalog.parts).find((id) => sim.catalog.parts[id]!.engine?.fusion && sim.catalog.parts[id]!.engine!.fusion!.spoolS > 0)!]!;
    const spoolS = def.engine!.fusion!.spoolS;
    expect(thrustShare(0, spoolS / 2, def)).toBeCloseTo(0.5, 12);
    expect(thrustShare(0, spoolS / 2, def, 0.5)).toBeCloseTo(0.25, 12);
    expect(thrustShare(0, spoolS / 2, def, 1)).toBe(thrustShare(0, spoolS / 2, def));
  });
});
