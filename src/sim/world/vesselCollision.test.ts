import { describe, expect, it } from 'vitest';
import { boosterRocket } from '../testing/designs';
import { capsuleOnly, simWithRootBody } from '../testing/sim';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import type { SimEvent } from './events';
import { spawnInFlight } from './spawn';
import { emptyWorld, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';

/** Milestone 7b step B3: vessels collide with each other. */

const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const BASE = 7.4e6;

/** Two capsules on the x axis, both nose along +x: A behind at x = 0 moving at `speed`, B ahead at `gapM` beyond touching, at rest. */
function headOn(speedMS: number, { gapM = 0.2, offsetY = 0, mirrored = false } = {}): WorldState {
  const height = vesselAssembly({ blueprint: capsuleOnly(), docked: [] }, sim.catalog).heightM;
  const sign = mirrored ? -1 : 1;
  const a = { r: { x: 0, y: BASE }, v: { x: sign * speedMS, y: 0 } };
  const b = { r: { x: sign * (height + gapM), y: BASE + offsetY }, v: { x: 0, y: 0 } };
  const angle = mirrored ? Math.PI : 0;
  const first = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', a, angle, sim).world;
  const both = spawnInFlight(first, capsuleOnly(), 'cradle', b, angle, sim).world;
  // SAS off, so only the contact turns them.
  return { ...both, vessels: both.vessels.map((vessel) => ({ ...vessel, sasMode: 'off' as const })) };
}

function run(world: WorldState, steps: number) {
  let current = world;
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i += 1) {
    const result = stepWorld(current, [], sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

const physics = (vessel: VesselState) => vessel.motion as Extract<VesselState['motion'], { kind: 'physics' }>;
function totals(world: WorldState) {
  let px = 0;
  let py = 0;
  let l = 0;
  for (const vessel of world.vessels) {
    const props = massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant);
    const { r, v } = physics(vessel);
    px += props.massKg * v.x;
    py += props.massKg * v.y;
    // Angular momentum about a fixed point beside them (not the body's far-off center, where rounding would hide it): r × mv plus Iω.
    const x = r.x;
    const y = r.y - BASE;
    l += props.massKg * (x * v.y - y * v.x) + props.inertiaKgM2 * vessel.angularRateRadS;
  }
  return { px, py, l };
}

describe('vessels colliding', () => {
  it('two vessels drifting slowly into each other stop against each other, momentum kept, no turn from a square hit', () => {
    const start = headOn(0.5);
    const { world, events } = run(start, 120);
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
    const [a, b] = world.vessels as [VesselState, VesselState];
    // Equal masses, no bounce: both move on at half the speed.
    expect(physics(a).v.x).toBeCloseTo(0.25, 9);
    expect(physics(b).v.x).toBeCloseTo(0.25, 9);
    expect(Math.abs(a.angularRateRadS)).toBeLessThan(1e-12);
    expect(Math.abs(b.angularRateRadS)).toBeLessThan(1e-12);
    const before = totals(start);
    const after = totals(world);
    expect(after.px).toBeCloseTo(before.px, 6);
    expect(after.py).toBeCloseTo(before.py, 6);
    expect(after.l).toBeCloseTo(before.l, 6);
    // They no longer overlap by more than the slop.
    expect(physics(b).r.x - physics(a).r.x).toBeGreaterThan(vesselAssembly(a, sim.catalog).heightM - 2e-3);
  });

  it('an off-center hit turns both, keeping linear and angular momentum', () => {
    const start = headOn(1, { offsetY: 0.5 });
    const { world } = run(start, 90);
    const [a, b] = world.vessels as [VesselState, VesselState];
    expect(a.angularRateRadS).not.toBe(0);
    expect(b.angularRateRadS).not.toBe(0);
    const before = totals(start);
    const after = totals(world);
    expect(after.px).toBeCloseTo(before.px, 6);
    expect(after.py).toBeCloseTo(before.py, 6);
    expect(after.l).toBeCloseTo(before.l, 6);
  });

  it('a mirrored approach gives a mirrored result', () => {
    const plain = run(headOn(1, { offsetY: 0.4 }), 90).world;
    const mirror = run(headOn(1, { offsetY: 0.4, mirrored: true }), 90).world;
    plain.vessels.forEach((vessel, index) => {
      const other = mirror.vessels[index]!;
      expect(physics(other).v.x).toBeCloseTo(-physics(vessel).v.x, 9);
      expect(physics(other).v.y).toBeCloseTo(physics(vessel).v.y, 9);
      expect(other.angularRateRadS).toBeCloseTo(-vessel.angularRateRadS, 9);
    });
  });

  it('a hit faster than the touching part can take destroys the vessel, with the cause and where', () => {
    const tolerance = sim.catalog.parts['capsule']!.crashToleranceMS;
    const { world, events } = run(headOn(tolerance + 3), 30);
    const lost = events.filter((event) => event.type === 'destroyed');
    expect(lost.length).toBe(2);
    for (const event of lost) {
      if (event.type !== 'destroyed') continue;
      expect(event.cause).toBe('collision');
      expect(event.collision!.closingSpeedMS).toBeGreaterThan(tolerance);
    }
    expect(world.vessels).toEqual([]);
    expect(world.activeVesselId).toBeNull();
  });

  it('is deterministic', () => {
    expect(run(headOn(1, { offsetY: 0.3 }), 90).world).toEqual(run(headOn(1, { offsetY: 0.3 }), 90).world);
  });

  it('a vessel and its own dropped boosters do not collide at separation', () => {
    const start = spawnInFlight(emptyWorld(), boosterRocket(), 'cradle', { r: { x: 0, y: BASE }, v: { x: 0, y: 0 } }, Math.PI / 2, sim, true).world;
    // Light the core and the boosters, then drop the boosters at once.
    let world = stepWorld(start, [{ type: 'setThrottle', value: 1 }], sim).world;
    const result = stepWorld(world, [{ type: 'stage' }], sim);
    world = result.world;
    expect(result.events.some((event) => event.type === 'stageSeparated')).toBe(true);
    const after = run(world, 120);
    expect(after.events.filter((event) => event.type === 'destroyed')).toEqual([]);
  });
});
