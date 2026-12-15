import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { extendedSet, powerSummary } from '../power/summary';
import { testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { vesselAssembly } from '../vessel/merged';
import { commNetwork } from './comms';
import { radiatorThrottleLimit } from './fusionEngine';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';
import { tickWorld } from './warp';

// Milestone X: the Droplet Radiator and the Deep Space Dish, and the station's longer reach (questions 4 and 5).
const sim = testSim();

const torchShip = (radiatorPart: string, count: number): Blueprint => ({
  formatVersion: 5,
  name: 'Torch radiators',
  parts: [
    { id: 'core', partId: 'probe-core', attachedTo: null },
    { id: 'tank', partId: 'tank', params: { diameterM: 3.5, lengthM: 6 }, attachedTo: { instanceId: 'core', node: 'bottom' } },
    { id: 'torch', partId: 'fusion-torch', attachedTo: { instanceId: 'tank', node: 'bottom' } },
    ...Array.from({ length: count }, (_, i) => ({
      id: `rad-${i}`,
      partId: radiatorPart,
      attachedTo: { instanceId: 'tank', node: i % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 0.5 + 0.5 * Math.floor(i / 2) },
    })),
  ],
});

describe('the Droplet Radiator (Milestone X)', () => {
  const droplet = sim.catalog.parts['droplet-radiator']!;
  const panel = sim.catalog.parts['radiator']!;

  it('rejects 30 MW, ten old radiators’ worth, for about a third of their mass', () => {
    expect(droplet.radiator!.rejectW).toBe(30_000_000);
    expect(droplet.radiator!.rejectW).toBe(10 * panel.radiator!.rejectW);
    expect(droplet.dryMassKg / (10 * panel.dryMassKg)).toBeCloseTo(1 / 3, 1);
  });

  it('one carries a Fusion Torch’s whole waste heat; one old radiator carries a tenth of it', () => {
    expect(radiatorThrottleLimit(assemble(torchShip('droplet-radiator', 1), sim.catalog))).toBe(1);
    expect(radiatorThrottleLimit(assemble(torchShip('radiator', 1), sim.catalog))).toBeCloseTo(0.1);
    expect(radiatorThrottleLimit(assemble(torchShip('radiator', 10), sim.catalog))).toBe(1);
  });

  it('folds and unfolds like the other radiators: folded it rejects nothing', () => {
    const blueprint: Blueprint = {
      formatVersion: 5,
      name: 'Droplet panels',
      parts: [
        { id: 'core', partId: 'probe-core', attachedTo: null },
        { id: 'tank', partId: 'tank', params: { diameterM: 0.75, lengthM: 1.5 }, attachedTo: { instanceId: 'core', node: 'bottom' } },
        { id: 'rad', partId: 'droplet-radiator', attachedTo: { instanceId: 'tank', node: 'right', alongM: 0.75 } },
      ],
    };
    const rejectW = (world: ReturnType<typeof tickWorld>['world']): number => {
      const vessel = activeVessel(world)!;
      return powerSummary(vesselAssembly(vessel, sim.catalog), extendedSet(vessel.panels)).radiatorRejectW;
    };
    let world = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } }, 0, sim, false).world;
    expect(rejectW(world)).toBe(0);
    world = tickWorld(world, [{ type: 'toggleExtend', partId: 'rad' }], sim).world;
    expect(rejectW(world)).toBe(30_000_000);
    world = tickWorld(world, [{ type: 'toggleExtend', partId: 'rad' }], sim).world;
    expect(rejectW(world)).toBe(0);
  });
});

describe('the Deep Space Dish and the station’s reach (Milestone X)', () => {
  const dishProbe = (partId = 'deep-space-dish'): Blueprint => ({
    formatVersion: 5,
    name: 'Deep space probe',
    parts: [
      { id: 'core', partId: 'probe-core', attachedTo: null },
      { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 1.5 }, attachedTo: { instanceId: 'core', node: 'bottom' } },
      { id: 'dish', partId, attachedTo: { instanceId: 'tank', node: 'left' as const, alongM: 0.75 } },
    ],
  });
  const linkAt = (bodyId: string, orbitM: number, extend: boolean, partId?: string): string => {
    const mu = sim.bodies.bodies[bodyId]!.mu;
    const speed = Math.sqrt(mu / orbitM);
    let world = spawnInFlight(emptyWorld(), dishProbe(partId), bodyId, { r: { x: 0, y: orbitM }, v: { x: -speed, y: 0 } }, 0, sim, false).world;
    if (extend) world = tickWorld(world, [{ type: 'toggleExtend', partId: 'dish' }], sim).world;
    return commNetwork(world, sim).byVessel[activeVessel(world)!.id]!.state;
  };

  it('the station reaches 3e16 m, and the dish as far', () => {
    expect(sim.catalog.tuning.power?.stationRangeM).toBe(3e16);
    expect(sim.catalog.parts['deep-space-dish']!.antenna!.rangeM).toBe(3e16);
    expect(sim.catalog.parts['deep-space-dish']!.antenna!.deploys).toBe(true);
  });

  it('no older antenna reaches past 8e10 m, so no older link changes with the station’s longer reach', () => {
    const older = Object.values(sim.catalog.parts).filter((part) => part.antenna && part.id !== 'deep-space-dish');
    expect(older.length).toBeGreaterThan(0);
    for (const part of older) expect(part.antenna!.rangeM).toBeLessThanOrEqual(8e10);
  });

  it('an extended dish at Lantern (2e16 m from home) links to the station; folded it does not', () => {
    expect(linkAt('lantern', 1e8, true)).toBe('linked');
    expect(linkAt('lantern', 1e8, false)).not.toBe('linked');
  });

  it('an extended dish at Cinder links; the Relay Dish there does not', () => {
    expect(linkAt('cinder', 1e9, true)).toBe('linked');
    expect(linkAt('cinder', 1e9, true, 'relay-dish')).not.toBe('linked');
  });

  it('at the Maw (1e18 m) even the dish is out of reach', () => {
    expect(linkAt('maw', 3e11, true)).not.toBe('linked');
  });
});
