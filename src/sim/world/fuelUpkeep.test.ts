import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged } from '../vessel/deltaV';
import { upkeepFuel } from './fuelUpkeep';
import { spawnInFlight } from './spawn';
import { emptyWorld, type VesselState } from './state';

/** Milestone F: boil-off, the cryo-cooler, and scooping fuel at a gas giant. */

const sim = testSim();
const DAY_S = 86_400;

function inOrbit(bodyId: string, altitudeM: number, parts: { id: string; partId: string; params?: Record<string, unknown> }[]): VesselState {
  const body = getBody(sim.bodies, bodyId);
  const radiusM = body.radiusM + altitudeM;
  const blueprint = staged(blueprintFromStack('Ship', [{ id: 'capsule', partId: 'capsule' }, ...(parts as any)]), sim.catalog);
  return spawnInFlight(emptyWorld(), blueprint, bodyId, { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(body.mu / radiusM) } }, 0, sim).world.vessels[0]!;
}

/** An empty cryo tank with a Magnetic Scoop on its side, `altitudeM` up at Tempest, its nose at `angleRad`, the scoop deployed or not. */
function scoopShip(altitudeM: number, angleRad: number, out: boolean): VesselState {
  const base = inOrbit('tempest', altitudeM, [{ id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } }]);
  const parts = [...base.blueprint.parts, { id: 'mag', partId: 'mag-scoop', attachedTo: { instanceId: 'tank', node: 'left', alongM: 1 } } as any];
  return { ...base, angleRad, propellant: { ...base.propellant, tank: 0 }, blueprint: { ...base.blueprint, parts }, ...(out ? { panels: { mag: { out: true, atS: -100 } } } : {}) };
}

describe('fusion fuel upkeep (Milestone F)', () => {
  it('deuterium boils off about 0.5% a day near Cradle; a cooler stops it', () => {
    const ship = inOrbit('cradle', 1_000_000, [{ id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } }]);
    const day = upkeepFuel(ship, 0, DAY_S, sim);
    const kept = day.propellant['tank']! / ship.propellant['tank']!;
    expect(kept).toBeGreaterThan(0.993);
    expect(kept).toBeLessThan(0.997);
    const cooled = inOrbit('cradle', 1_000_000, [{ id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } }, { id: 'cooler', partId: 'cryo-cooler' } as any]);
    expect(upkeepFuel(cooled, 0, DAY_S, sim).propellant['tank']).toBe(cooled.propellant['tank']);
  });

  it('leaves a chemical vessel untouched', () => {
    const ship = inOrbit('cradle', 1_000_000, [{ id: 'tank', partId: 'tank' }, { id: 'engine', partId: 'engine-l' }]);
    expect(upkeepFuel(ship, 0, DAY_S, sim)).toBe(ship);
  });

  it('a magnetic scoop at Tempest collects its passive yield, falling with the square of the distance', () => {
    const tempest = getBody(sim.bodies, 'tempest');
    // Two radii from the centre: a quarter of 40 kg a day.
    const ship = scoopShip(tempest.radiusM, Math.PI / 2, true);
    const after = upkeepFuel(ship, 0, DAY_S, sim);
    expect(after.propellant['tank']).toBeCloseTo(10, 0);
  });

  it('a magnetic scoop collects only when deployed, and by how squarely it faces the way it orbits', () => {
    const tempest = getBody(sim.bodies, 'tempest');
    // This orbit runs toward +y (90°): the nose there is prograde.
    const collected = (angleRad: number, out: boolean): number => upkeepFuel(scoopShip(tempest.radiusM, angleRad, out), 0, DAY_S, sim).propellant['tank']!;
    expect(collected(Math.PI / 2, false)).toBe(0);
    const full = collected(Math.PI / 2, true);
    expect(full).toBeGreaterThan(0);
    expect(collected(Math.PI / 2 + Math.PI / 3, true) / full).toBeCloseTo(0.5, 6);
    expect(collected(Math.PI / 2 - Math.PI / 3, true) / full).toBeCloseTo(0.5, 6);
    expect(collected(0, true)).toBeCloseTo(0, 9);
    expect(collected(-Math.PI / 2, true)).toBe(0);
  });

  it('an atmospheric scoop dipping in Tempest air collects up to its cap', () => {
    const capKgS = sim.catalog.parts['atmo-scoop']!.scoop!.maxKgS;
    const parts = [{ id: 'scoop', partId: 'atmo-scoop' }, { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } }];
    const dip = (altitudeM: number): number => {
      const base = inOrbit('tempest', altitudeM, parts);
      const ship: VesselState = { ...base, propellant: { ...base.propellant, tank: 0 } };
      return upkeepFuel(ship, 0, 100, sim).propellant['tank']!;
    };
    // Deep in the air the intake is limited by the scoop's cap; higher up the thinner air limits it first.
    expect(dip(100_000)).toBeCloseTo(capKgS * 100, 6);
    expect(dip(150_000)).toBeGreaterThan(0);
    expect(dip(150_000)).toBeLessThan(capKgS * 100);
  });
});
