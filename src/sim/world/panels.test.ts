import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { extendedSet, powerSummary } from '../power/summary';
import { testSim } from '../testing/sim';
import { vesselAssembly } from '../vessel/merged';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';
import { commNetwork } from './comms';
import { tickWorld } from './warp';

const sim = testSim();
const orbit = { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } };
const probe: Blueprint = {
  formatVersion: 5,
  name: 'Panels test',
  parts: [
    { id: 'core', partId: 'probe-core', attachedTo: null },
    { id: 'tank', partId: 'tank', params: { diameterM: 0.75, lengthM: 1.5 }, attachedTo: { instanceId: 'core', node: 'bottom' } },
    { id: 'array', partId: 'solar-array', attachedTo: { instanceId: 'tank', node: 'left', alongM: 0.75 } },
    { id: 'rad', partId: 'radiator', attachedTo: { instanceId: 'tank', node: 'right', alongM: 0.75 } },
  ],
};

describe('extending solar arrays and radiators', () => {
  const start = () => spawnInFlight(emptyWorld(), probe, 'cradle', orbit, 0, sim, false).world;
  const figures = (world: ReturnType<typeof start>) => {
    const vessel = activeVessel(world)!;
    return powerSummary(vesselAssembly(vessel, sim.catalog), extendedSet(vessel.panels));
  };

  it('a folded array makes no power and a folded radiator rejects no heat; extending them turns both on, retracting off', () => {
    let world = start();
    expect(figures(world).solarArrayW).toBe(0);
    expect(figures(world).radiatorRejectW).toBe(0);
    world = tickWorld(world, [{ type: 'toggleExtend', partId: 'array' }, { type: 'toggleExtend', partId: 'rad' }], sim).world;
    expect(figures(world).solarArrayW).toBeGreaterThan(0);
    expect(figures(world).radiatorRejectW).toBeGreaterThan(0);
    world = tickWorld(world, [{ type: 'toggleExtend', partId: 'array' }], sim).world;
    expect(figures(world).solarArrayW).toBe(0);
    expect(figures(world).radiatorRejectW).toBeGreaterThan(0);
  });

  it('only a solar array or radiator can be extended', () => {
    const world = tickWorld(start(), [{ type: 'toggleExtend', partId: 'tank' }], sim).world;
    expect(activeVessel(world)!.panels).toBeUndefined();
  });
});

describe('a deployable dish', () => {
  const dishProbe: Blueprint = {
    formatVersion: 5,
    name: 'Dish test',
    parts: [
      { id: 'core', partId: 'probe-core', attachedTo: null },
      { id: 'tank', partId: 'tank', params: { diameterM: 0.75, lengthM: 1.5 }, attachedTo: { instanceId: 'core', node: 'bottom' } },
      { id: 'dish', partId: 'dish-antenna', attachedTo: { instanceId: 'tank', node: 'left', alongM: 0.75 } },
    ],
  };
  const state = (world: ReturnType<typeof tickWorld>['world']): string => {
    const vessel = activeVessel(world)!;
    return commNetwork(world, sim).byVessel[vessel.id]!.state;
  };

  it('reaches only as far as the probe core’s own antenna while folded, and far once extended; retracting takes the reach away', () => {
    const reach = (world: ReturnType<typeof tickWorld>['world']): number => {
      const vessel = activeVessel(world)!;
      return powerSummary(vesselAssembly(vessel, sim.catalog), extendedSet(vessel.panels)).antennaRangeM;
    };
    let world = spawnInFlight(emptyWorld(), dishProbe, 'cradle', orbit, 0, sim, false).world;
    const folded = reach(world);
    expect(folded).toBe(sim.catalog.parts['probe-core']!.antenna!.rangeM);
    world = tickWorld(world, [{ type: 'toggleExtend', partId: 'dish' }], sim).world;
    expect(reach(world)).toBe(sim.catalog.parts['dish-antenna']!.antenna!.rangeM);
    expect(reach(world)).toBeGreaterThan(folded * 100);
    expect(commNetwork(world, sim).byVessel[activeVessel(world)!.id]!.state).toBe('linked');
    world = tickWorld(world, [{ type: 'toggleExtend', partId: 'dish' }], sim).world;
    expect(reach(world)).toBe(folded);
  });
});
