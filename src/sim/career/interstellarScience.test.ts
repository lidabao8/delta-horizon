import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld, type VesselState, type WorldState } from '../world/state';
import { experimentAt, experimentDefs, placeOf, scienceList, subjectValues } from './experiments';

// 2026-12-19 (the user chose "swap"): between the stars only the plan's two experiments pay, the interstellar medium sample (a
// ramjet or magnetic sail switched on) and the far-out observation (0.1 light-year from every star), together about what the old
// experiments paid there (43,200); crew reports, thermometers and magnetometers no longer pay there.
const sim = testSim();
const catalog = sim.catalog;
const C = 299_792_458;
const LIGHT_YEAR_M = 9.4607e15;

function at(stack: { id: string; partId: string }[], r: { x: number; y: number }, on: string[] = []): { vessel: VesselState; world: WorldState } {
  const world = spawnInFlight(emptyWorld(), blueprintFromStack('Ship', stack), 'neighborhood', { r, v: { x: 0.05 * C, y: 0 } }, 0, sim).world;
  const vessel = { ...world.vessels[0]!, ...(on.length > 0 ? { machines: Object.fromEntries(on.map((id) => [id, true as const])) } : {}) };
  return { vessel, world: { ...world, vessels: [vessel] } };
}
const part = (id: string) => catalog.parts[id]!;
const halcyon = { x: 0, y: 0 };
const farOut = { x: 1.5e15, y: 4e15 };

describe('science between the stars (swap)', () => {
  it('the two new experiments together offer about what the old ones did there; the old ones offer nothing there', () => {
    const rows = scienceList({ scienceCollected: {} }, catalog).filter((row) => row.bodyId === 'neighborhood');
    expect(new Set(rows.map((row) => row.experimentId))).toEqual(new Set(['mediumSample', 'farObservation']));
    const total = rows.reduce((sum, row) => sum + row.cap, 0);
    expect(total).toBe(43_400);
    for (const old of ['crewReport', 'thermometer', 'magnetometer']) expect(subjectValues(`${old}@neighborhood:highSpace`, catalog).cap).toBe(0);
    // Elsewhere the new ones pay nothing, and the old ones as before.
    expect(subjectValues('mediumSample@cradle:lowSpace', catalog).cap).toBe(0);
    expect(subjectValues('magnetometer@cradle:lowSpace', catalog).cap).toBeGreaterThan(0);
    expect(experimentDefs(catalog).get('farObservation')!.minStarDistanceM).toBeCloseTo(0.1 * LIGHT_YEAR_M, -9);
  });

  it('the medium sample needs a ramjet or magnetic sail switched on', () => {
    const stack = [{ id: 'core', partId: 'probe-core' }, { id: 'coil', partId: 'magnetic-sail-coil' }, { id: 'sampler', partId: 'medium-sampler' }];
    const off = at(stack, farOut);
    expect(experimentAt(part('medium-sampler'), placeOf(off.vessel, off.world, sim), catalog)).toEqual({ refusal: 'wrongPlace' });
    const on = at(stack, farOut, ['coil']);
    expect(experimentAt(part('medium-sampler'), placeOf(on.vessel, on.world, sim), catalog)).toEqual({ key: 'mediumSample@neighborhood:highSpace' });
  });

  it('the far-out observation needs 0.1 light-year from every star', () => {
    const stack = [{ id: 'core', partId: 'probe-core' }, { id: 'camera', partId: 'deep-field-camera' }];
    const near = at(stack, { x: halcyon.x + 0.05 * LIGHT_YEAR_M, y: halcyon.y });
    expect(experimentAt(part('deep-field-camera'), placeOf(near.vessel, near.world, sim), catalog)).toEqual({ refusal: 'wrongPlace' });
    const far = at(stack, farOut);
    expect(placeOf(far.vessel, far.world, sim)!.starDistanceM!).toBeGreaterThan(0.1 * LIGHT_YEAR_M);
    expect(experimentAt(part('deep-field-camera'), placeOf(far.vessel, far.world, sim), catalog)).toEqual({ key: 'farObservation@neighborhood:highSpace' });
  });

  it('a crew report and a magnetometer do not work between the stars any more', () => {
    const ship = at([{ id: 'capsule', partId: 'capsule' }, { id: 'mag', partId: 'magnetometer' }], farOut);
    const place = placeOf(ship.vessel, ship.world, sim);
    expect(experimentAt(part('capsule'), place, catalog)).toEqual({ refusal: 'wrongPlace' });
    expect(experimentAt(part('magnetometer'), place, catalog)).toEqual({ refusal: 'wrongPlace' });
  });

  it('the parts come with the research the experiments belong to', () => {
    const unlocks = (id: string) => catalog.tech.find((node) => node.id === id)!.unlocks.parts ?? [];
    expect(unlocks('relativistic-navigation')).toContain('deep-field-camera');
    expect(unlocks('magnetic-sails')).toContain('medium-sampler');
  });
});
