import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { legLander } from '../testing/landers';
import { setLegDeployedAtLaunch } from '../vessel/builder';
import { emptyWorld } from './state';
import { spawnOnPad } from './spawn';
import { activeVessel } from './state';

describe('landing legs at launch', () => {
  const sim = testSim();
  const legsOf = (blueprint: ReturnType<typeof legLander>) => activeVessel(spawnOnPad(emptyWorld(), blueprint, sim.bodies.homeId, sim).world)!.legs;

  it('leave the pad retracted unless a leg is set to deployed at launch', () => {
    expect(legsOf(legLander(true)).deployed).toBe(false);
    const out = setLegDeployedAtLaunch(legLander(true), sim.catalog, 'leg-l', true);
    expect(out.parts.find((p) => p.id === 'leg-r')!.params?.deployedAtLaunch).toBe(true);
    expect(legsOf(out).deployed).toBe(true);
    expect(legsOf(setLegDeployedAtLaunch(out, sim.catalog, 'leg-l', false)).deployed).toBe(false);
  });

  it('are unchanged for a vessel with no legs, and refused on parts that are not legs', () => {
    expect(legsOf(legLander(false)).deployed).toBe(true);
    const lander = legLander(true);
    expect(setLegDeployedAtLaunch(lander, sim.catalog, 'tank', true)).toBe(lander);
  });
});
