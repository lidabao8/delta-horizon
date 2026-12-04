import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { vesselKinematics } from '../world/kinematics';
import { groundClearanceM } from '../world/rails';
import { findScenario } from '../world/scenarios';
import { activeVessel, type WorldState } from '../world/state';
import { elementsFromState } from './elements';
import { refineTransfer } from './refine';
import { planTransfer } from './transferPlan';

/** Milestone 12p steps 2 and 3: plans from low Cradle orbit, aimed against the real prediction, give encounters. */

const sim = testSim();
const tuning = sim.catalog.tuning;
const lowOrbit = (): WorldState => findScenario('low-orbit').build(sim, starterRocket());

function aimFor(targetId: string) {
  const world = lowOrbit();
  const vessel = activeVessel(world)!;
  const { r, v } = vesselKinematics(vessel, world.timeS, sim);
  const plan = planTransfer({ r, v }, vessel.bodyId, targetId, world.timeS, sim.bodies, { maxEccentricity: tuning.transferHelperMaxEccentricity });
  if (plan.kind !== 'window') throw new Error(`no window to ${targetId}: ${JSON.stringify(plan)}`);
  const periodS = elementsFromState({ r, v }, getBody(sim.bodies, vessel.bodyId).mu).periodS;
  const options = { clearanceM: groundClearanceM(vessel, sim), searchOrbits: tuning.encounterSearchOrbits, maxPatches: tuning.maxPredictedPatches };
  const startedMs = performance.now();
  const aim = refineTransfer({ r, v }, vessel.bodyId, world.timeS, plan.plannedId, { timeS: plan.burnAtS, progradeMS: plan.progradeMS }, sim.bodies, options, periodS / 16, 2 * (plan.arriveAtS - plan.burnAtS));
  return { world, plan, aim, ms: performance.now() - startedMs };
}

describe('the transfer planner, aimed', () => {
  for (const targetId of ['lumen', 'pip', 'ember', 'vesper', 'rust']) {
    it(`from low Cradle orbit reaches ${targetId}, with a closest pass above the ground`, () => {
      const { plan, aim, ms } = aimFor(targetId);
      const target = getBody(sim.bodies, targetId);
      console.log(targetId, plan.route, 'guess', Math.round(plan.burnAtS), plan.progradeMS.toFixed(1), 'aimed', Math.round(aim.node.timeS), aim.node.progradeMS.toFixed(1), 'pe km', aim.periapsisM && Math.round((aim.periapsisM - target.radiusM) / 1000), 'capture', plan.captureMS.toFixed(0), aim.captureMS?.toFixed(0), Math.round(ms), 'ms');
      expect(aim.encounter).toBe(true);
      expect(aim.periapsisM!).toBeGreaterThan(target.radiusM);
      expect(ms).toBeLessThan(2000);
    });
  }

  it('routes a moon of another planet by its planet', () => {
    const { plan } = aimFor('flint');
    expect(plan.plannedId).toBe('rust');
  });
});
