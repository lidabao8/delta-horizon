import { describe, expect, it } from 'vitest';
import { assemble, type Assembly, type StackPart } from '../vessel/assemble';
import { nozzleExitWidthM } from '../vessel/engineForm';
import { plumeShape } from '../vessel/plumeShape';
import { blueprintFromStack } from '../vessel/blueprint';
import { canFire } from '../vessel/feed';
import { maxTempK, plumeWatts } from '../flight/heat';
import { plumeHalfWidthM, plumeHeatShares, plumeTarget } from '../vessel/plume';
import { simWithRootBody } from '../testing/sim';
import type { SimEvent } from './events';
import { spawnInFlight } from './spawn';
import { emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';

/** 2026-12-16 (the user): a blocked engine fires anyway, and its exhaust burns the part in its way. */
describe('a blocked engine', () => {
  const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
  const blocked = blueprintFromStack('Blocked', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 2 } },
    { id: 'engine', partId: 'engine-a' },
    { id: 'under', partId: 'tank', params: { diameterM: 1, lengthM: 1 } },
  ]);

  it('has the part under it in its plume', () => {
    const assembly = assemble(blocked, sim.catalog);
    const engine = assembly.allParts.find((part) => part.instanceId === 'engine')!;
    expect(canFire(assembly, engine)).toBe(false);
    expect(plumeTarget(assembly, engine)?.instanceId).toBe('under');
    const clear = assemble(blueprintFromStack('Clear', [{ id: 'tank', partId: 'tank' }, { id: 'engine', partId: 'engine-a' }]), sim.catalog);
    expect(plumeTarget(clear, clear.allParts.find((part) => part.instanceId === 'engine')!)).toBeNull();
  });

  it('fires when staged and burns the part under it off', () => {
    let world: WorldState = spawnInFlight(emptyWorld(), blocked, 'cradle', { r: { x: 0, y: 7.4e6 }, v: { x: 0, y: 0 } }, Math.PI / 2, sim, true).world;
    world = stepWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
    const events: SimEvent[] = [];
    const start = world.vessels[0]!.motion;
    for (let i = 0; i < 60 * 40 && !events.some((event) => event.type === 'partLost'); i += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    // It moved under its own thrust.
    const now = world.vessels.find((vessel) => vessel.id === world.activeVesselId)!.motion;
    expect(now.kind === 'physics' && start.kind === 'physics' && Math.hypot(now.v.x, now.v.y) > 10).toBe(true);
    const lost = events.find((event) => event.type === 'partLost');
    expect(lost && lost.type === 'partLost' ? { cause: lost.cause, partId: lost.partId } : null).toEqual({ cause: 'heat', partId: 'under' });
  });

  it('burns a full solid motor stacked under another one before the upper one burns out (the user: "exhaust not causing parts under to overheat")', () => {
    const stack = blueprintFromStack('Stack', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'upper', partId: 'solid-motor' },
      // A short lower motor (2 m before the 2026-12-19 rebalance): the upper motor now burns for about 18 s, not 21, and the
      // heavier case warms more slowly, so a full-size lower motor outlasts the burn.
      { id: 'lower', partId: 'solid-motor', params: { diameterM: 1, lengthM: 1 } },
    ]);
    let world: WorldState = spawnInFlight(emptyWorld(), stack, 'cradle', { r: { x: 0, y: 7.4e6 }, v: { x: 0, y: 0 } }, Math.PI / 2, sim, true).world;
    world = stepWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
    let lostAtS: number | null = null;
    for (let i = 0; i < 60 * 30 && lostAtS === null; i += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      const lost = result.events.find((event) => event.type === 'partLost' && event.partId === 'lower');
      if (lost) lostAtS = i / 60;
    }
    expect(lostAtS).not.toBeNull();
    expect(lostAtS!).toBeLessThan(20);
  });
});

/** 2026-12-17 (the user): parts heat by how much of the drawn exhaust touches them, the core hottest, never instantly from a little. */
describe('exhaust heat follows the drawn plume', () => {
  const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
  const rocket = assemble(blueprintFromStack('Rocket', [{ id: 'tank', partId: 'tank' }, { id: 'engine', partId: 'engine-a' }, { id: 'under', partId: 'tank', params: { diameterM: 1, lengthM: 1 } }]), sim.catalog);
  const engine = rocket.allParts.find((part) => part.instanceId === 'engine')!;
  const under = rocket.allParts.find((part) => part.instanceId === 'under')!;
  const tank = rocket.allParts.find((part) => part.instanceId === 'tank')!;
  const exitM = nozzleExitWidthM(engine.def, engine.diameterM);
  /** The rocket with `under` moved: `belowM` below the nozzle face, `acrossM` off the centre line. */
  const withUnder = (belowM: number, acrossM: number, sizeM = under.diameterM): Assembly => {
    const moved: StackPart = { ...under, diameterM: sizeM, heightM: sizeM, bottomM: engine.bottomM - belowM - sizeM, acrossM };
    return { ...rocket, allParts: [tank, engine, moved] };
  };
  const shareOf = (assembly: Assembly, output = 1, vacuum = 0): number => plumeHeatShares(assembly, engine, output, vacuum).find((s) => s.part.instanceId === 'under')?.share ?? 0;

  it('gives a part right under the nozzle all of it', () => {
    expect(shareOf(rocket)).toBeCloseTo(1, 6);
  });

  it('heats a part the drawn flame reaches beyond the old one-diameter strip (the bug)', () => {
    const far = withUnder(engine.diameterM * 3, 0);
    expect(plumeTarget(far, engine)).toBeNull();
    expect(shareOf(far)).toBeGreaterThan(0.3);
  });

  it('is hottest in the core near the nozzle, cooler down the flame, nothing past the tail', () => {
    const { lengthM } = plumeShape(1, 0, exitM);
    const near = shareOf(withUnder(lengthM * 0.1, 0));
    const mid = shareOf(withUnder(lengthM * 0.5, 0));
    expect(near).toBeGreaterThan(mid * 2);
    expect(mid).toBeGreaterThan(0);
    expect(shareOf(withUnder(lengthM * 1.01, 0))).toBe(0);
  });

  it('gives a part the outer flame only grazes a small share, and one in the core a big one', () => {
    // In vacuum the flame bulges to 2.4 nozzle widths. A small part with its inner edge 80% of the way out, a little way down.
    const { lengthM, bulgeM } = plumeShape(1, 1, exitM);
    const sizeM = 0.4;
    const grazed = shareOf(withUnder(lengthM * 0.15, bulgeM / 2 * 0.8 + sizeM / 2, sizeM), 1, 1);
    const cored = shareOf(withUnder(lengthM * 0.15, 0, sizeM), 1, 1);
    expect(grazed).toBeGreaterThan(0);
    expect(grazed).toBeLessThan(0.05);
    expect(cored).toBeGreaterThan(grazed * 8);
    // Outside the flame altogether: nothing.
    expect(shareOf(withUnder(lengthM * 0.15, bulgeM / 2 + sizeM, sizeM), 1, 1)).toBe(0);
  });

  it('changes smoothly with throttle and air, with no jumps', () => {
    const part = withUnder(2, 0.3, 0.5);
    let last = shareOf(part, 0.05, 0);
    for (let i = 1; i <= 200; i += 1) {
      const output = 0.05 + (0.95 * i) / 200;
      const now = shareOf(part, output, i / 200);
      expect(Math.abs(now - last)).toBeLessThan(0.03);
      last = now;
    }
  });

  it('uses the outline drawPlume draws (its knots at 0, 22%, 62% and 100% of the length)', () => {
    expect(plumeHalfWidthM(0, 10, 1, 2)).toBeCloseTo(0.5);
    expect(plumeHalfWidthM(2.2, 10, 1, 2)).toBeCloseTo(1);
    expect(plumeHalfWidthM(6.2, 10, 1, 2)).toBeCloseTo(0.56);
    expect(plumeHalfWidthM(10, 10, 1, 2)).toBeCloseTo(0);
    expect(plumeHalfWidthM(10.1, 10, 1, 2)).toBe(0);
  });
});

/** 2026-12-17 (the user: "Fix light parts first"): a small graze warms any part slowly, whatever it weighs. */
describe('exhaust heat on light parts', () => {
  const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
  const heat = sim.catalog.tuning.heat!;
  const part = assemble(blueprintFromStack('One', [{ id: 'p', partId: 'tank', params: { diameterM: 1, lengthM: 1 } }]), sim.catalog).allParts[0]!;
  const weighing = (kg: number): StackPart => ({ ...part, dryMassKg: kg });
  /** Seconds from equilibrium to the part's limit under `watts` for a `share` of the plume. */
  const burnS = (kg: number, watts: number, share: number): number => {
    const p = weighing(kg);
    return ((maxTempK(p, heat) - heat.equilibriumK) * Math.max(kg, 1) * heat.specificHeatJKgK) / plumeWatts(watts, share, p, heat);
  };

  it('takes at least plumeFastestBurnS divided by the share, however light the part', () => {
    const limitS = heat.plumeFastestBurnS!;
    for (const kg of [1, 5, 50]) {
      expect(burnS(kg, 60e6 * 0.03, 0.03)).toBeGreaterThanOrEqual(limitS / 0.03 - 1e-6);
      expect(burnS(kg, 60e6, 1)).toBeGreaterThanOrEqual(limitS - 1e-6);
    }
  });

  it('leaves a heavy part heating as before', () => {
    expect(plumeWatts(1e5, 0.5, weighing(2000), heat)).toBe(1e5);
  });

  it('grows smoothly with the share, with no jumps', () => {
    const p = weighing(3);
    let last = plumeWatts(0, 0, p, heat);
    for (let i = 1; i <= 1000; i += 1) {
      const share = i / 1000;
      const now = plumeWatts(60e6 * share, share, p, heat);
      expect(now).toBeGreaterThanOrEqual(last);
      expect(now - last).toBeLessThan(plumeWatts(60e6, 1, p, heat) / 500);
      last = now;
    }
  });
});
