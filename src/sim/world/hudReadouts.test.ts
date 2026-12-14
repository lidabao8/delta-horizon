import { describe, expect, it } from 'vitest';
import { boosterRocket } from '../testing/designs';
import { LEGS_OUT, LEGS_STOWED, legLander, overLumen } from '../testing/landers';
import { testSim } from '../testing/sim';
import { onBooster } from '../vessel/tree';
import { flightReadouts } from './readouts';
import { spawnOnPad } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';

/** Milestone 3b step 4: the readouts behind the HUD's legs warning and stage propellant. */

const sim = testSim();
const warnBelowM = sim.catalog.tuning.legs.warnBelowM;
const read = (world: WorldState) => flightReadouts(activeVessel(world)!, world.timeS, sim);

describe('the retracted-legs warning', () => {
  it('is on when descending below the warning height with the legs stowed', () => {
    expect(read(overLumen(legLander(), LEGS_STOWED, { gapM: warnBelowM - 100, descentMS: 20 })).legsWarning).toBe(true);
  });

  it('is off above the warning height', () => {
    expect(read(overLumen(legLander(), LEGS_STOWED, { gapM: warnBelowM + 100, descentMS: 20 })).legsWarning).toBe(false);
  });

  it('is off with the legs out, and clears as soon as they start to deploy', () => {
    expect(read(overLumen(legLander(), LEGS_OUT, { gapM: 500, descentMS: 20 })).legsWarning).toBe(false);
    const deploying = stepWorld(overLumen(legLander(), LEGS_STOWED, { gapM: 500, descentMS: 20 }), [{ type: 'toggleLegs' }], sim).world;
    expect(read(deploying).legs).toBe('moving');
    expect(read(deploying).legsWarning).toBe(false);
  });

  it('is off when climbing', () => {
    expect(read(overLumen(legLander(), LEGS_STOWED, { gapM: 500, descentMS: -20 })).legsWarning).toBe(false);
  });

  it('is off without legs, and once landed', () => {
    expect(read(overLumen(legLander(false), LEGS_STOWED, { gapM: 500, descentMS: 20 })).legsWarning).toBe(false);
    let world = overLumen(legLander(), LEGS_STOWED, { gapM: 0.05, descentMS: 1 });
    for (let step = 0; step < 60 * 30 && activeVessel(world)!.motion.kind !== 'landed'; step += 1) world = stepWorld(world, [], sim).world;
    expect(activeVessel(world)!.motion.kind).toBe('landed');
    expect(read(world).legsWarning).toBe(false);
  });

  it('only reads: working it out changes nothing', () => {
    const world = overLumen(legLander(), LEGS_STOWED, { gapM: 500, descentMS: 20 });
    const before = JSON.stringify(world);
    read(world);
    expect(JSON.stringify(world)).toBe(before);
  });
});

describe('stage propellant', () => {
  const tankKg = (diameterM: number, lengthM: number) => Math.PI * (diameterM / 2) ** 2 * lengthM * 1000;

  it('counts every tank the lit engines reach: the core and both boosters, crossfeed off', () => {
    let world = spawnOnPad(emptyWorld(), boosterRocket(), 'cradle', sim).world;
    // Before the first press: the engines it will light.
    const core = tankKg(1.25, 4);
    const boosters = 2 * tankKg(1, 3);
    expect(read(world).stagePropellantCapacityKg).toBeCloseTo(core + boosters, 6);
    world = stepWorld(world, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], sim).world;
    const lit = read(world);
    expect(lit.stagePropellantCapacityKg).toBeCloseTo(core + boosters, 6);
    const vessel = activeVessel(world)!;
    expect(lit.stagePropellantKg).toBeCloseTo((vessel.propellant['core'] ?? 0) + (vessel.propellant['bt-l'] ?? 0) + (vessel.propellant['bt-r'] ?? 0), 9);
  });

  it('leaves out the upper stage behind a stack decoupler', () => {
    const world = spawnOnPad(emptyWorld(), boosterRocket({ upperStage: true }), 'cradle', sim).world;
    expect(read(world).stagePropellantCapacityKg).toBeCloseTo(tankKg(1.25, 4) + 2 * tankKg(1, 3), 6);
  });
});

describe('onBooster', () => {
  it('knows a booster’s parts from the core’s', () => {
    const blueprint = boosterRocket({ upperStage: true });
    for (const id of ['rd-l', 'bt-l', 'be-l', 'nc-r']) expect(onBooster(blueprint, sim.catalog, id), id).toBe(true);
    for (const id of ['capsule', 'core', 'engine', 'decoupler', 'upper-engine', 'nowhere']) expect(onBooster(blueprint, sim.catalog, id), id).toBe(false);
  });
});
