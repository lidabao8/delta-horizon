import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { deltaVBudget } from '../vessel/budget';
import { vesselKinematics } from '../world/kinematics';
import { findScenario } from '../world/scenarios';
import { activeVessel, type WorldState } from '../world/state';
import { transferWindow } from './transfer';
import { planTransfer } from './transferPlan';

/** Milestone 12p step 1: the planner for any moon of the body the vessel orbits. */

const sim = testSim();
const tuning = sim.catalog.tuning;
const lowOrbit = (): WorldState => findScenario('low-orbit').build(sim, starterRocket());
const options = { maxEccentricity: tuning.transferHelperMaxEccentricity };

function planFrom(world: WorldState, targetId: string) {
  const vessel = activeVessel(world)!;
  const { r, v } = vesselKinematics(vessel, world.timeS, sim);
  return { vessel, state: { r, v }, plan: planTransfer({ r, v }, vessel.bodyId, targetId, world.timeS, sim.bodies, options) };
}

describe('the transfer planner, moons', () => {
  it('to Lumen gives the Lumen helper’s window, with a capture estimate near the Δv map’s', () => {
    const world = lowOrbit();
    const { state, plan } = planFrom(world, 'lumen');
    const helper = transferWindow(state, 'cradle', 'lumen', world.timeS, sim.bodies, options.maxEccentricity);
    if (plan.kind !== 'window' || helper.kind !== 'window') throw new Error('no window');
    expect(plan.route).toBe('moon');
    expect(plan.burnAtS).toBe(helper.burnAtS);
    expect(plan.progradeMS).toBe(helper.progradeMS);
    expect(plan.arriveAtS).toBe(helper.burnAtS + helper.transferS);
    const mapCapture = deltaVBudget(sim.bodies).find((leg) => leg.id === 'lumenOrbit')!.legMS;
    expect(plan.captureMS / mapCapture).toBeGreaterThan(0.7);
    expect(plan.captureMS / mapCapture).toBeLessThan(1.3);
  });

  it('to Pip gives a window (aiming it past Lumen is refine.test.ts)', () => {
    const { plan } = planFrom(lowOrbit(), 'pip');
    expect(plan.kind).toBe('window');
    if (plan.kind === 'window') expect(plan.plannedId).toBe('pip');
  });

  it('refuses its own body', () => {
    expect(planFrom(lowOrbit(), 'cradle').plan).toEqual({ kind: 'refused', reason: 'sameBody' });
  });
});
