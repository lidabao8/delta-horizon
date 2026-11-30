import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { G0_MS2 } from '../constants';
import { simWithRootBody } from '../testing/sim';
import { testCatalog } from '../testing/catalog';
import { withPlaces } from '../testing/placed';
import { assemble } from '../vessel/assemble';
import { massProps } from '../vessel/massProps';
import { burnEngines, burnTurnRad, engineStatus, netThrustN, totalAcrossThrustN, totalThrustN } from './advanceVessel';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld } from './warp';

/**
 * Engines lying on their side push across the vessel's axis (Milestone SFS, F4):
 * the rocket equation holds along their own direction, a mirrored pair cancels
 * exactly, and an engine beside the centre of mass turns the vessel.
 */
const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const catalog = testCatalog();
const engineDef = catalog.parts['engine-a']!.engine!;
const START = { r: { x: 0, y: 7.4e6 }, v: { x: 0, y: 0 } };

function burn(blueprint: Blueprint, steps: number, angleRad = 0): { start: WorldState; world: WorldState } {
  const start = spawnInFlight(emptyWorld(), blueprint, 'cradle', START, angleRad, sim, false).world;
  // The stage key lights the engine (it has stage 0); the burn starts with the same tick.
  let world = tickWorld(start, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], sim).world;
  for (let i = 1; i < steps; i += 1) world = tickWorld(world, [], sim).world;
  return { start, world };
}
const propellantKg = (world: WorldState) => Object.values(activeVessel(world)!.propellant).reduce((sum, kg) => sum + kg, 0);

describe('a rocket laid on its side: every part lies on the table, so the engine pushes across the axis through the centre of mass', () => {
  // Capsule, tank and engine in a row along the table's x axis, all centred at y = 0 and turned a quarter.
  const row = (): Blueprint => {
    const stack: Blueprint = {
      formatVersion: 5,
      name: 'Sideways',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'tank', node: 'bottom' } },
      ],
    };
    const [c, t, e] = ['capsule', 'tank', 'engine'].map((id) => assemble(stack, catalog).allParts.find((part) => part.instanceId === id)!);
    // Top toward the vessel's left (rot 1) means the nose points left; each part's bottom faces right, so the engine is on the right.
    const x0 = 0;
    const tankX = x0 + c!.heightM / 2 + t!.heightM / 2;
    const engineX = tankX + t!.heightM / 2 + e!.heightM / 2;
    return withPlaces(stack, { capsule: { x: x0, y: 0, rot: 1 }, tank: { x: tankX, y: 0, rot: 1 }, engine: { x: engineX, y: 0, rot: 1 } }, { engine: 0 });
  };

  it('is a column of its own for each part, and the engine fires', () => {
    const assembly = assemble(row(), catalog);
    expect(assembly.columns.map((column) => column.length)).toEqual([1, 1, 1]);
    expect(assembly.allParts.map((part) => part.turns)).toEqual([1, 1, 1]);
  });

  it('reaches the rocket-equation Δv across the axis, and none along it', () => {
    const { start, world } = burn(row(), 120);
    const before = activeVessel(start)!;
    const after = activeVessel(world)!;
    const m0 = massProps(assemble(before.blueprint, catalog), before.propellant).massKg;
    const m1 = massProps(assemble(after.blueprint, catalog), after.propellant).massKg;
    expect(m1).toBeLessThan(m0);
    const expected = engineDef.ispVacS * G0_MS2 * Math.log(m0 / m1);
    const v = (after.motion as { v: { x: number; y: number } }).v;
    // Nose along +x, so the vessel's left is +y: the engine's top points left, and it pushes the vessel left.
    expect(v.y).toBeCloseTo(expected, 6);
    expect(Math.abs(v.x)).toBeLessThan(1e-9);
    // The thrust line passes through every centre, so it passes through the centre of mass to rounding.
    expect(Math.abs(after.angularRateRadS)).toBeLessThan(1e-12);
    expect(propellantKg(start) - propellantKg(world)).toBeGreaterThan(0);
  });

  it('aims the push, not the nose, in maneuver mode, and the HUD shows the whole push', () => {
    const vessel = activeVessel(burn(row(), 1).world)!;
    const assembly = assemble(vessel.blueprint, catalog);
    // The engine pushes toward the vessel's left: a quarter turn counter-clockwise of the nose.
    expect(burnTurnRad(vessel, assembly)).toBeCloseTo(Math.PI / 2, 12);
    const status = engineStatus(vessel, assembly);
    expect(netThrustN(status.burningEngines, 0)).toBeCloseTo(engineDef.thrustVacN, 6);
  });

  it('aims at the engine the next press will light, before any is lit', () => {
    const start = spawnInFlight(emptyWorld(), row(), 'cradle', START, 0, sim, false).world;
    const vessel = activeVessel(start)!;
    const assembly = assemble(vessel.blueprint, catalog);
    expect(burnEngines(vessel, assembly).map((engine) => engine.def.id)).toEqual(['engine-a']);
    expect(burnTurnRad(vessel, assembly)).toBeCloseTo(Math.PI / 2, 12);
  });

  it('adds no thrust along the nose to the readouts, so it cannot lift a landed vessel', () => {
    const vessel = activeVessel(burn(row(), 1).world)!;
    const status = engineStatus(vessel, assemble(vessel.blueprint, catalog));
    expect(status.burningEngines).toHaveLength(1);
    expect(totalThrustN(status.burningEngines, 0)).toBe(0);
    expect(totalAcrossThrustN(status.burningEngines, 0)).toBeCloseTo(engineDef.thrustVacN, 6);
  });
});

describe('a mirrored pair of engines lying on opposite sides', () => {
  // Capsule, tank, and an engine on each side of the tank, tops toward it (rot 3 on the left pushes right; rot 1 on the right pushes left).
  const pair = (): Blueprint => {
    const stack: Blueprint = {
      formatVersion: 5,
      name: 'Pair',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 4 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'engine-l', partId: 'engine-a', mirror: 'engine-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: 1 } },
        { id: 'engine-r', partId: 'engine-a', mirror: 'engine-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: 1 } },
      ],
    };
    const engine = assemble(stack, catalog).allParts.find((part) => part.instanceId === 'engine-l')!;
    const out = 1.25 / 2 + engine.heightM / 2;
    return withPlaces(stack, { 'engine-l': { x: -out, rot: 3 }, 'engine-r': { x: out, rot: 1, flip: true } }, { 'engine-l': 0, 'engine-r': 0 });
  };

  it('cancels exactly: no velocity and no turn after a long burn, and the propellant drains', () => {
    const { start, world } = burn(pair(), 300);
    const after = activeVessel(world)!;
    const motion = after.motion as { v: { x: number; y: number } };
    expect(motion.v.x).toBe(0);
    expect(motion.v.y).toBe(0);
    expect(after.angularRateRadS).toBe(0);
    expect(propellantKg(start) - propellantKg(world)).toBeGreaterThan(1);
  });

  it('turns the vessel when one of them is switched off, by its height above the centre of mass', () => {
    const start = spawnInFlight(emptyWorld(), pair(), 'cradle', START, 0, sim, false).world;
    const vessel = activeVessel(start)!;
    const off: WorldState = { ...start, vessels: start.vessels.map((v) => (v.id === vessel.id ? { ...v, disabledEngines: ['engine-r'] } : v)) };
    let world = tickWorld(off, [{ type: 'setSasMode', mode: 'off' } as never, { type: 'stage' }, { type: 'setThrottle', value: 1 }], sim).world;
    const after = activeVessel(world)!;
    const assembly = assemble(after.blueprint, catalog);
    const props = massProps(assembly, vessel.propellant);
    const engine = assembly.allParts.find((part) => part.instanceId === 'engine-l')!;
    const thrustN = engineDef.thrustVacN;
    // Pushes right (−y when the nose is +x): torque = lever × across force, counter-clockwise positive; across is −thrust.
    const expectedRate = (((engine.centreM - props.comM) * -thrustN) / props.inertiaKgM2) * (1 / 60);
    expect(after.angularRateRadS).toBeCloseTo(expectedRate, 6);
    expect((after.motion as { v: { y: number } }).v.y).toBeLessThan(0);
    world = tickWorld(world, [], sim).world;
  });
});

describe('a decoupler in a stack lying on its side (Milestone SFS, F5)', () => {
  // A row on the table, tops toward the vessel's left: capsule, tank, decoupler, tank, engine, left to right.
  const row = (): Blueprint => {
    const ids = ['capsule', 'tank-a', 'decoupler', 'tank-b', 'engine'];
    const stack: Blueprint = {
      formatVersion: 5,
      name: 'Row',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank-a', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'decoupler', partId: 'decoupler', attachedTo: { instanceId: 'tank-a', node: 'bottom' } },
        { id: 'tank-b', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'decoupler', node: 'bottom' } },
        { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'tank-b', node: 'bottom' } },
      ],
    };
    const placedParts = assemble(stack, catalog).allParts;
    const overrides: Record<string, { x: number; y: number; rot: 1 }> = {};
    // Centres along x: running sum of lengths.
    let cursor = 0;
    for (const id of ids) {
      const length = placedParts.find((part) => part.instanceId === id)!.heightM;
      overrides[id] = { x: cursor + length / 2, y: 0, rot: 1 };
      cursor += length;
    }
    return withPlaces(stack, overrides, { engine: 0, decoupler: 1 });
  };

  it('drops the far side along the join, away from the capsule, and conserves momentum', () => {
    const start = spawnInFlight(emptyWorld(), row(), 'cradle', START, 0, sim, false).world;
    let world = tickWorld(start, [{ type: 'setSasMode', mode: 'off' } as never, { type: 'stage' }], sim).world;
    world = tickWorld(world, [{ type: 'stage' }], sim).world;
    expect(world.vessels).toHaveLength(2);
    const kept = world.vessels.find((vessel) => !vessel.isDebris)!;
    const debris = world.vessels.find((vessel) => vessel.isDebris)!;
    expect(kept.blueprint.parts.map((part) => part.id).sort()).toEqual(['capsule', 'tank-a']);
    expect(debris.blueprint.parts.map((part) => part.id)).toContain('engine');
    // The row lies along the table's x axis, so across the vessel: the debris leaves toward the right (−y with the nose along +x).
    const keptV = (kept.motion as { v: { y: number } }).v;
    const debrisV = (debris.motion as { v: { y: number } }).v;
    expect(debrisV.y).toBeLessThan(keptV.y);
    const massOf = (vessel: typeof kept) => massProps(assemble(vessel.blueprint, catalog), vessel.propellant).massKg;
    expect(massOf(kept) * keptV.y + massOf(debris) * debrisV.y).toBeCloseTo(0, 6);
  });
});

describe('a decoupler placed upside down (rot 2) in an upright stack', () => {
  const stack = (): Blueprint =>
    withPlaces(
      {
        formatVersion: 5,
        name: 'Upside down',
        parts: [
          { id: 'capsule', partId: 'capsule', attachedTo: null },
          { id: 'tank-a', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
          { id: 'decoupler', partId: 'decoupler', attachedTo: { instanceId: 'tank-a', node: 'bottom' } },
          { id: 'tank-b', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'decoupler', node: 'bottom' } },
        ],
      },
      { decoupler: { rot: 2 } },
      { decoupler: 0 },
    );

  it('still sends the lower piece away from the capsule, and turns no piece', () => {
    const start = spawnInFlight(emptyWorld(), stack(), 'cradle', START, 0.3, sim, false).world;
    const world = tickWorld(start, [{ type: 'setSasMode', mode: 'off' } as never, { type: 'stage' }], sim).world;
    expect(world.vessels).toHaveLength(2);
    const kept = world.vessels.find((vessel) => !vessel.isDebris)!;
    const debris = world.vessels.find((vessel) => vessel.isDebris)!;
    expect(kept.angleRad).toBeCloseTo(0.3, 9);
    expect(debris.angleRad).toBeCloseTo(0.3, 9);
    // The nose points along (cos 0.3, sin 0.3): the debris leaves the other way.
    const along = (vessel: typeof kept) => {
      const v = (vessel.motion as { v: { x: number; y: number } }).v;
      return v.x * Math.cos(0.3) + v.y * Math.sin(0.3);
    };
    expect(along(debris)).toBeLessThan(along(kept));
  });
});
