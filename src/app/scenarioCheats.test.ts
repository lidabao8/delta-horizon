import { describe, expect, it } from 'vitest';
import { starterRocket } from '../sim/testing/catalog';
import { testSim } from '../sim/testing/sim';
import { findScenario } from '../sim/world/scenarios';
import { stepWorld } from '../sim/world/step';
import { activeVessel, emptyWorld, type WorldState } from '../sim/world/state';
import { withGameCheats } from './scenarioCheats';

const sim = testSim();
const cheating = { ...emptyWorld(), rules: { ...emptyWorld().rules, infinitePropellant: true as const } };

/** Full throttle and the first stage, then `seconds` of flight. */
function burn(world: WorldState, seconds: number): WorldState {
  let current = stepWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
  for (let i = 1; i < seconds * 60; i += 1) current = stepWorld(current, [], sim).world;
  return current;
}

/** Each tank still aboard, with how much it went down (kg). */
function drops(before: WorldState, after: WorldState): Map<string, number> {
  const was = activeVessel(before)!.propellant;
  const now = activeVessel(after)!.propellant;
  return new Map(Object.keys(now).map((id) => [id, (was[id] ?? 0) - (now[id] ?? 0)]));
}

describe('dev scenarios and the infinite propellant cheat', () => {
  it('keep the cheat when the game has it on', () => {
    const scenario = findScenario('pad').build(sim, starterRocket());
    expect(scenario.rules.infinitePropellant).toBeUndefined();
    expect(withGameCheats(scenario, cheating).rules.infinitePropellant).toBe(true);
  });

  it('leave the scenario as built when the game has it off', () => {
    const scenario = findScenario('pad').build(sim, starterRocket());
    expect(withGameCheats(scenario, emptyWorld())).toBe(scenario);
  });

  // Boil-off and power plants still use fuel (Milestone A: infinite propellant covers only what engines burn), so each tank may
  // lose a trace: all of them together lose less than 1% of what the same burn takes without the cheat, which does take some.
  it.each(['pad', 'low-orbit', 'fusion-torch-cradle', 'antimatter-beam-core', 'rcs-pair'])('burn no propellant in %s', (id) => {
    const built = findScenario(id).build(sim, starterRocket());
    const plain = drops(built, burn(built, 5));
    const loaded = withGameCheats(built, cheating);
    const cheated = drops(loaded, burn(loaded, 5));
    const total = (kgs: Map<string, number>): number => [...kgs.values()].reduce((sum, kg) => sum + kg, 0);
    expect(total(plain)).toBeGreaterThan(0);
    expect(total(cheated)).toBeLessThanOrEqual(0.01 * total(plain));
  });
});
