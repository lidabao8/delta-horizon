import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { drainOrder, feedPlan, fireableEngines } from '../vessel/feed';
import { staged, vesselStats } from '../vessel/deltaV';
import { autoStage } from '../vessel/staging';
import { vesselAssembly } from '../vessel/merged';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';
import { tickWorld } from './warp';
import { decouplerPushes } from './split';

/**
 * Milestone 5b steps B2b, B2c and B4: rockets with tanks and engines hanging
 * from the side of other tanks, with no radial decoupler. Feed, mass, drag,
 * separation and flight use the same attachment tree as ever.
 */

const sim = testSim();
const catalog = sim.catalog;
const orbit = { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } };

/** A capsule on a 2 m tank and an engine, with a 5 m tank and an engine on each side (mirrored), 1 m below the core's top. */
function sideTanks(sides: ('left' | 'right')[] = ['left', 'right']): Blueprint {
  const parts: Blueprint['parts'] = [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'core', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
    { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'core', node: 'bottom' } },
  ];
  for (const side of sides) {
    const s = side === 'left' ? 'l' : 'r';
    const o = side === 'left' ? 'r' : 'l';
    const twin = sides.length === 2 ? { mirror: `tank-${o}` } : {};
    const twinEngine = sides.length === 2 ? { mirror: `engine-${o}` } : {};
    parts.push(
      { id: `tank-${s}`, partId: 'tank', ...twin, params: { diameterM: 1, lengthM: 5 }, attachedTo: { instanceId: 'core', node: side, alongM: 1 } },
      { id: `engine-${s}`, partId: 'engine-a', ...twinEngine, attachedTo: { instanceId: `tank-${s}`, node: 'bottom' } },
    );
  }
  return { formatVersion: 4, name: 'Side tanks', parts };
}

describe('feed through attachments with no decoupler (B2b)', () => {
  const assembly = assemble(sideTanks(), catalog);

  it('every engine draws on the core and both side tanks as one tier, and they share one pool', () => {
    for (const engine of fireableEngines(assembly)) {
      expect(drainOrder(assembly, engine.part.instanceId).map((tier) => [...tier].sort())).toEqual([['core', 'tank-l', 'tank-r']]);
    }
    const plan = feedPlan(assembly, { core: 100, 'tank-l': 300, 'tank-r': 300 }, false);
    expect(plan.pools).toHaveLength(1);
    expect(plan.pools[0]!.tanks.map((tank) => tank.instanceId).sort()).toEqual(['core', 'tank-l', 'tank-r']);
  });

  it('burns the three tanks by the same fraction, and a mirrored pair never turns the rocket', () => {
    let world = spawnInFlight(emptyWorld(), sideTanks(), 'cradle', orbit, 0, sim, true).world;
    world = tickWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
    for (let i = 0; i < 300; i += 1) world = tickWorld(world, [], sim).world;
    const vessel = activeVessel(world)!;
    const full = Object.fromEntries(assemble(vessel.blueprint, catalog).allParts.filter((p) => p.propellantCapacityKg > 0).map((p) => [p.instanceId, p.propellantCapacityKg]));
    const fractions = ['core', 'tank-l', 'tank-r'].map((id) => vessel.propellant[id]! / full[id]!);
    expect(fractions[0]).toBeLessThan(1);
    expect(fractions[1]).toBeCloseTo(fractions[0]!, 9);
    expect(fractions[2]).toBeCloseTo(fractions[0]!, 9);
    expect(Math.abs(vessel.angularRateRadS)).toBeLessThan(1e-9);
  });

  it('a lone side engine is reported as off-centre thrust in the engineer figures', () => {
    const lone = sideTanks(['left']);
    const stats = vesselStats(staged(lone, catalog), catalog, { gravityMS2: 9.8, control: { minRadS2: 0.1, maxRadS2: 1, warnFraction: catalog.tuning.thrustOffsetWarnFraction } });
    expect(stats.stages.some((stage) => stage.offCentre?.warning === true)).toBe(true);
  });
});

describe('separation and staging of a column hanging from a tank (B2c)', () => {
  /** The left side tank has a stack decoupler under it, and a lower tank and engine beyond that. */
  const staged3 = (): Blueprint => {
    const base = sideTanks(['left']);
    const parts = base.parts.filter((part) => part.id !== 'engine-l');
    parts.push(
      { id: 'dec', partId: 'decoupler', attachedTo: { instanceId: 'tank-l', node: 'bottom' } },
      { id: 'low-tank', partId: 'tank', params: { diameterM: 1, lengthM: 2 }, attachedTo: { instanceId: 'dec', node: 'bottom' } },
      { id: 'low-engine', partId: 'engine-a', attachedTo: { instanceId: 'low-tank', node: 'bottom' } },
    );
    return autoStage({ ...base, parts }, catalog);
  };

  it('the decoupler drops everything beyond it as one piece, kicked away down the column', () => {
    let world = spawnInFlight(emptyWorld(), staged3(), 'cradle', orbit, 0, sim, true).world;
    const ids = (w: typeof world) => w.vessels.map((v) => v.blueprint.parts.map((p) => p.id).sort());
    expect(ids(world)).toHaveLength(1);
    const dec = activeVessel(world)!.blueprint.parts.find((part) => part.id === 'dec')!;
    // Press the stage key until the decoupler's stage has fired.
    for (let press = 0; press <= (dec.stage ?? 0) + 1; press += 1) world = tickWorld(world, [{ type: 'stage' }], sim).world;
    for (let i = 0; i < 60; i += 1) world = tickWorld(world, [], sim).world;
    const all = ids(world);
    expect(all.length).toBeGreaterThanOrEqual(2);
    const fallen = all.find((parts) => parts.includes('low-tank'))!;
    expect(fallen).toEqual(['dec', 'low-engine', 'low-tank']);
    const kept = activeVessel(world)!;
    expect(vesselAssembly(kept, catalog).allParts.map((p) => p.instanceId)).not.toContain('low-tank');
    expect(kept.blueprint.parts.map((p) => p.id)).toContain('tank-l');
  });
});

describe('the push of a decoupler above the part that holds it (B2c)', () => {
  it('sends the piece leaving upward, and the part it leaves downward', () => {
    const base = sideTanks(['left']);
    const parts: Blueprint['parts'] = [
      ...base.parts.filter((part) => part.id !== 'engine-l'),
      { id: 'dec-up', partId: 'decoupler', attachedTo: { instanceId: 'tank-l', node: 'top' } },
      { id: 'cone', partId: 'nose-cone', attachedTo: { instanceId: 'dec-up', node: 'top' } },
    ];
    const design = autoStage({ ...base, parts }, catalog);
    const world = spawnInFlight(emptyWorld(), design, 'cradle', orbit, 0, sim, true).world;
    const pushes = decouplerPushes(activeVessel(world)!, ['dec-up'], sim);
    const leaving = pushes.find((push) => push.partId === 'dec-up')!;
    const left = pushes.find((push) => push.partId === 'tank-l')!;
    expect(leaving.alongNs).toBeGreaterThan(0);
    expect(left.alongNs).toBe(-leaving.alongNs);
  });
});

describe('engines off the axis under a wide tank (Milestone 5)', () => {
  const wide = (engines: number[]): Blueprint => ({
    formatVersion: 4,
    name: 'Wide',
    parts: [
      { id: 'capsule', partId: 'capsule', attachedTo: null },
      { id: 'tank', partId: 'tank', params: { diameterM: 2.5, lengthM: 3 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
      ...engines.map((acrossM, i) => ({ id: `e${i}`, partId: 'engine-a', ...(engines.length === 2 ? { mirror: `e${1 - i}` } : {}), attachedTo: { instanceId: 'tank', node: 'bottom' as const, acrossM } })),
    ],
  });
  const burn = (design: Blueprint) => {
    let world = spawnInFlight(emptyWorld(), design, 'cradle', orbit, 0, sim, true).world;
    world = tickWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
    for (let i = 0; i < 120; i += 1) world = tickWorld(world, [], sim).world;
    return activeVessel(world)!;
  };

  it('a symmetric pair draws on the tank and never turns the rocket; both burn', () => {
    const vessel = burn(wide([0.7, -0.7]));
    expect(Math.abs(vessel.angularRateRadS)).toBeLessThan(1e-9);
    expect(vessel.propellant['tank']).toBeLessThan(assemble(vessel.blueprint, catalog).allParts.find((p) => p.instanceId === 'tank')!.propellantCapacityKg);
  });

  it('a lone off-center engine turns the rocket and the engineer warns of it', () => {
    const design = wide([0.7]);
    expect(Math.abs(burn(design).angularRateRadS)).toBeGreaterThan(1e-6);
    const stats = vesselStats(staged(design, catalog), catalog, { gravityMS2: 9.8, control: { minRadS2: 0.1, maxRadS2: 1, warnFraction: catalog.tuning.thrustOffsetWarnFraction } });
    expect(stats.stages.some((stage) => stage.offCentre?.warning === true)).toBe(true);
  });
});
