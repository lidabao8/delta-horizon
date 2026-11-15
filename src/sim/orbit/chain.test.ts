import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { testSim } from '../testing/sim';
import { starterRocket } from '../testing/catalog';
import { findScenario } from '../world/scenarios';
import { vesselKinematics } from '../world/kinematics';
import { activeVessel } from '../world/state';
import { elementsFromState } from './elements';
import { propagateKepler, type StateVector } from './kepler';
import { applyNode } from './maneuver';
import { predictChain, predictPatches, predictWithNode } from './patches';
import { transferWindow } from './transfer';

const sim = testSim();
const cradle = getBody(sim.bodies, 'cradle');
const options = { clearanceM: 5, searchOrbits: sim.catalog.tuning.encounterSearchOrbits, maxPatches: sim.catalog.tuning.maxPredictedPatches };
const lowOrbit: StateVector = { r: { x: 0, y: 717_100 }, v: { x: Math.sqrt(cradle.mu / 717_100), y: 0 } };

describe('the chain prediction', () => {
  it('with no nodes is the plain prediction', () => {
    const chain = predictChain(lowOrbit, 'cradle', 100, [], sim.bodies, options);
    expect(chain.nodes).toEqual([]);
    expect(chain.legs).toEqual([predictPatches(lowOrbit, 'cradle', 100, sim.bodies, options)]);
  });

  it('with one node on the first patch equals the single-node prediction exactly', () => {
    for (const node of [
      { timeS: 700, progradeMS: 120, radialMS: -15 },
      { timeS: 2500, progradeMS: -40, radialMS: 8 },
      { timeS: 400, progradeMS: 880, radialMS: 0 },
    ]) {
      const single = predictWithNode(lowOrbit, 'cradle', 100, node, sim.bodies, options);
      const chain = predictChain(lowOrbit, 'cradle', 100, [node], sim.bodies, options);
      expect(chain.legs).toEqual([single.before, single.after]);
      expect(chain.nodes).toEqual([{ state: single.atNode, bodyId: 'cradle', spheresFromStart: 0 }]);
    }
  });

  it('with two nodes equals applying both burns in order by hand', () => {
    const first = { timeS: 700, progradeMS: 150, radialMS: 0 };
    const second = { timeS: 2600, progradeMS: -60, radialMS: 20 };
    const chain = predictChain(lowOrbit, 'cradle', 100, [first, second], sim.bodies, options);
    const atFirst = propagateKepler(lowOrbit, cradle.mu, first.timeS - 100);
    const afterFirst = applyNode(first, atFirst);
    const atSecond = propagateKepler(afterFirst, cradle.mu, second.timeS - first.timeS);
    const afterSecond = applyNode(second, atSecond);
    expect(chain.nodes.map((node) => node.state)).toEqual([atFirst, atSecond]);
    expect(chain.legs).toHaveLength(3);
    expect(chain.legs[1]!.at(-1)).toMatchObject({ end: 'maneuver', endS: second.timeS, state: afterFirst });
    expect(chain.legs[2]).toEqual(predictPatches(afterSecond, 'cradle', second.timeS, sim.bodies, options));
  });

  it('applies a node past a change of sphere in the new sphere', () => {
    // A Lumen transfer from the low-orbit scenario, then a braking burn near Lumen.
    const world = findScenario('low-orbit').build(sim, starterRocket());
    const vessel = activeVessel(world)!;
    const { r, v } = vesselKinematics(vessel, world.timeS, sim);
    const found = transferWindow({ r, v }, 'cradle', 'lumen', world.timeS, sim.bodies, sim.catalog.tuning.transferHelperMaxEccentricity);
    if (found.kind !== 'window') throw new Error('no transfer window');
    // 4 m/s less than the helper's burn passes about 70 km above Lumen instead of hitting it.
    const transfer = { timeS: found.burnAtS, progradeMS: found.progradeMS - 4, radialMS: 0 };
    const alone = predictChain({ r, v }, 'cradle', world.timeS, [transfer], sim.bodies, options);
    const around = alone.legs[1]!.find((patch) => patch.bodyId === 'lumen');
    expect(around).toBeDefined();
    // Brake at Lumen's periapsis, enough to stay.
    const lumen = getBody(sim.bodies, 'lumen');
    const elements = elementsFromState(around!.state, lumen.mu);
    const atPeriapsisS = around!.startS + timeToPeriapsis(around!.state, lumen.mu);
    const periapsisSpeed = Math.sqrt(lumen.mu * (2 / elements.periapsisRadiusM - 1 / elements.semiMajorAxisM));
    const circular = Math.sqrt(lumen.mu / elements.periapsisRadiusM);
    const capture = { timeS: atPeriapsisS, progradeMS: circular - periapsisSpeed, radialMS: 0 };
    const chain = predictChain({ r, v }, 'cradle', world.timeS, [transfer, capture], sim.bodies, options);
    expect(chain.nodes).toHaveLength(2);
    expect(chain.nodes[1]).toMatchObject({ bodyId: 'lumen', spheresFromStart: 1 });
    // After both burns: a closed orbit around Lumen that never leaves.
    const final = chain.legs[2]!;
    expect(final[0]!.bodyId).toBe('lumen');
    const after = elementsFromState(final[0]!.state, lumen.mu);
    expect(after.eccentricity).toBeLessThan(0.05);
    expect(final.some((patch) => patch.end === 'soiExit')).toBe(false);
  });

  it('leaves out a node that is not reached, and every node after it', () => {
    const reached = { timeS: 700, progradeMS: 10, radialMS: 0 };
    // Straight down from here: the path ends in the air long before the second node's time.
    const dive = { timeS: 800, progradeMS: -2000, radialMS: 0 };
    const never = { timeS: 50_000, progradeMS: 5, radialMS: 0 };
    const last = { timeS: 60_000, progradeMS: 5, radialMS: 0 };
    const chain = predictChain(lowOrbit, 'cradle', 100, [reached, dive, never, last], sim.bodies, options);
    expect(chain.nodes).toHaveLength(2);
    expect(chain.legs).toHaveLength(3);
    expect(chain.legs[2]!.at(-1)!.end).toBe('atmosphereEntry');
  });
});

/** Seconds from `state` to its periapsis on an inbound hyperbola or ellipse. */
function timeToPeriapsis(state: StateVector, mu: number): number {
  let lo = 0;
  let hi = 1e6;
  const radial = (t: number) => {
    const s = propagateKepler(state, mu, t);
    return s.r.x * s.v.x + s.r.y * s.v.y;
  };
  // The radial speed changes sign at the periapsis: bisect for it.
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    if (radial(mid) < 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
