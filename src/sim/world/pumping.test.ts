import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { rcsCraft } from '../testing/rcs';
import { testSim } from '../testing/sim';
import { applyCommand, type Command } from './commands';
import { findScenario } from './scenarios';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';

/** Milestone 7 step A7: the pumpPropellant command. */

const sim = testSim();
const apply = (world: WorldState, command: Command): WorldState => applyCommand(world, command, sim).world;
const total = (world: WorldState) => Object.values(activeVessel(world)!.propellant).reduce((sum, kg) => sum + kg, 0);

/** The starter rocket's upper stage in low orbit: lander tank above the lander engine, then a decoupler and stage 2's tank. */
const orbit = (): WorldState => findScenario('low-orbit').build(sim, starterRocket());

describe('pumping propellant', () => {
  it('refuses to pump across a decoupler', () => {
    const world = orbit();
    const vessel = activeVessel(world)!;
    // Room in the lander tank, so only the decoupler stands in the way.
    const roomy = { ...world, vessels: world.vessels.map((v) => (v.id === vessel.id ? { ...v, propellant: { ...v.propellant, 'lander-tank': 100 } } : v)) };
    const ids = Object.keys(vessel.propellant);
    expect(ids).toContain('lander-tank');
    // The lander tank and stage 2's tank are on either side of a decoupler.
    const refused = apply(roomy, { type: 'pumpPropellant', fromId: 'stage-2-tank', toId: 'lander-tank', amountKg: 500 });
    expect(refused).toBe(roomy);
  });

  it('pumps between two tanks with nothing between them, and refuses while RCS or an engine fires', () => {
    const craft = rcsCraft();
    // Split the craft's tank into two: capsule, upper tank, lower tank, engine.
    const twoTanks = {
      ...craft,
      parts: [
        craft.parts[0]!,
        { id: 'upper', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 }, attachedTo: { instanceId: 'capsule', node: 'bottom' as const } },
        { ...craft.parts[1]!, attachedTo: { instanceId: 'upper', node: 'bottom' as const } },
        ...craft.parts.slice(2),
      ],
    };
    const spawned = spawnInFlight(emptyWorld(), twoTanks, 'cradle', { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } }, 0, sim, true).world;
    const id = activeVessel(spawned)!.id;
    const world = { ...spawned, vessels: spawned.vessels.map((v) => (v.id === id ? { ...v, propellant: { ...v.propellant, upper: 0 } } : v)) };
    const pumped = apply(world, { type: 'pumpPropellant', fromId: 'tank', toId: 'upper', amountKg: 400 });
    expect(activeVessel(pumped)!.propellant['upper']).toBe(400);
    expect(Math.abs(total(pumped) - total(world))).toBeLessThan(1e-9);
    // All that fits, then back.
    const full = apply(world, { type: 'pumpPropellant', fromId: 'tank', toId: 'upper', amountKg: null });
    expect(activeVessel(full)!.propellant['upper']).toBeGreaterThan(400);
    const back = apply(full, { type: 'pumpPropellant', fromId: 'upper', toId: 'tank', amountKg: null });
    expect(activeVessel(back)!.propellant['upper']).toBe(0);

    // While RCS fires, or the engine burns: refused.
    const firing = stepWorld(world, [{ type: 'setTranslate', along: 1, across: 0 }], sim).world;
    expect(apply(firing, { type: 'pumpPropellant', fromId: 'tank', toId: 'upper', amountKg: 400 })).toBe(firing);
    const burning = stepWorld(world, [{ type: 'setThrottle', value: 1 }], sim).world;
    expect(apply(burning, { type: 'pumpPropellant', fromId: 'tank', toId: 'upper', amountKg: 400 })).toBe(burning);
  });

  it('refuses a part that is not a tank, and does nothing with nothing flown', () => {
    const world = orbit();
    expect(apply(world, { type: 'pumpPropellant', fromId: 'lander-tank', toId: 'capsule', amountKg: 10 })).toBe(world);
    const nobody = { ...world, activeVesselId: null };
    expect(apply(nobody, { type: 'pumpPropellant', fromId: 'lander-tank', toId: 'stage-2-tank', amountKg: 10 })).toBe(nobody);
  });
});
