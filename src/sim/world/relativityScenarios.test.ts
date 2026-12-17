import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../constants';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { relativityReadouts } from './interstellarReadouts';
import { vesselKinematics } from './kinematics';
import { findScenario } from './scenarios';
import { relativisticGamma } from './shipClock';
import { activeVessel, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/** Milestone R step R10: the "Relativity" dev scenarios build and do what their descriptions say. */
const sim = testSim();
const C = SPEED_OF_LIGHT_MS;
const TOP = warpLevels(sim.catalog.tuning).length - 1;
const build = (id: string): WorldState => findScenario(id).build(sim, starterRocket());

const speed = (at: WorldState): number => {
  const v = vesselKinematics(activeVessel(at)!, at.timeS, sim).v;
  return Math.hypot(v.x, v.y);
};

/** Ticks at the top warp level (asked again after warp stops) until `done` or `most` ticks. */
function fly(start: WorldState, done: (world: WorldState) => boolean, most: number): WorldState {
  let world = start;
  for (let tick = 0; tick < most && !done(world); tick += 1) {
    world = tickWorld(world, world.warpIndex < TOP && tick % 50 === 0 ? [{ type: 'setWarp', index: TOP }] : [], sim).world;
  }
  return world;
}

describe('the Relativity dev scenarios', () => {
  it('1 g to Gloam: in Cradle orbit with the flip and burn to Gloam set, and it burns', () => {
    const world = build('relativity-gloam');
    expect(world.rules.infinitePropellant).toBe(true);
    expect(activeVessel(world)!.burnProgram).toMatchObject({ kind: 'flipBurn', bodyId: 'gloam' });
    // It waits round the orbit for its departure point (under two hours), then burns.
    const later = fly(world, (at) => activeVessel(at)!.throttle > 0, 5000);
    expect(activeVessel(later)!.burnProgram).toMatchObject({ kind: 'flipBurn', bodyId: 'gloam' });
    expect(activeVessel(later)!.throttle).toBeGreaterThan(0);
    expect(later.timeS - world.timeS).toBeLessThan(2 * 3600);
  });

  it('Crossing 1% of c: below the threshold at first, past it soon after', () => {
    const world = build('relativity-crossing');
    expect(relativisticGamma(activeVessel(world)!, world.timeS, sim)).toBeNull();
    // At 1×: burning at 1 g, so it passes 1% of c in under an hour (0.0001c at 1 g is about 51 minutes).
    let later = world;
    for (let tick = 0; tick < 300; tick += 1) later = tickWorld(later, [], sim).world;
    const accelMS2 = (speed(later) - speed(world)) / (later.timeS - world.timeS);
    expect(accelMS2 / G0_MS2).toBeGreaterThan(0.95);
    expect(accelMS2 / G0_MS2).toBeLessThan(1.001);
    expect((0.01 * C - speed(world)) / accelMS2).toBeLessThan(3600);
    expect(activeVessel(later)!.burnProgram).toMatchObject({ kind: 'flipBurn', bodyId: 'gloam', interstellar: true });
  });

  it('Coasting at half c: γ 1.155, Cinder ahead and shortened', () => {
    const world = build('relativity-coasting');
    const readouts = relativityReadouts(activeVessel(world)!, world.timeS, sim)!;
    expect(readouts.gamma).toBeCloseTo(1 / Math.sqrt(0.75), 9);
    expect(readouts.star?.id).toBe('cinder');
    expect(readouts.star!.seenM / readouts.star!.homeM).toBeCloseTo(Math.sqrt(0.75), 3);
    expect(activeVessel(world)!.burnProgram).toBeUndefined();
  });

  it('Coasting at half c: the dust wears the Whipple Shield, not the capsule (Milestone I)', () => {
    const world = build('relativity-coasting');
    expect(activeVessel(world)!.blueprint.parts.some((part) => part.partId === 'whipple-shield')).toBe(true);
    // About 140 days of home time, most of the way to Cinder.
    const later = fly(world, (at) => at.timeS - world.timeS > 140 * 86_400, 5000);
    const dust = activeVessel(later)!.dust!;
    expect(dust.usedKg['whipple'] ?? 0).toBeGreaterThan(0);
    expect(dust.usedKg['whipple'] ?? 0).toBeLessThan(sim.catalog.parts['whipple-shield']!.whipple!.ablatorKg);
    expect(dust.doseJM2['capsule'] ?? 0).toBe(0);
    expect(activeVessel(later)!.blueprint.parts.some((part) => part.id === 'capsule')).toBe(true);
  });

  it('Braking into Cinder: flipped at 0.3c and slowing', () => {
    const world = build('relativity-braking');
    const start = activeVessel(world)!;
    expect(start.burnProgram).toMatchObject({ kind: 'flipBurn', bodyId: 'gloam' });
    expect(speed(world) / C).toBeCloseTo(0.3, 9);
    let later = world;
    for (let tick = 0; tick < 300; tick += 1) later = tickWorld(later, [], sim).world;
    expect(speed(later)).toBeLessThan(speed(world));
    expect(activeVessel(later)!.burnProgram).toMatchObject({ kind: 'flipBurn', bodyId: 'gloam' });
  });
});
