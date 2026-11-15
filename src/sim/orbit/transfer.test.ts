import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { starterRocket } from '../testing/catalog';
import { Pilot } from '../testing/flights';
import { capsuleOnly, testSim } from '../testing/sim';
import type { Command } from '../world/commands';
import { vesselKinematics } from '../world/kinematics';
import { groundClearanceM } from '../world/rails';
import { findScenario } from '../world/scenarios';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { predictWithNode } from './patches';
import { transferWindow } from './transfer';

/** Milestone 4 step B6: the Lumen transfer helper. */

const sim = testSim();
const tuning = sim.catalog.tuning;
const lowOrbit = (): WorldState => findScenario('low-orbit').build(sim, starterRocket());
const windowFor = (world: WorldState) => {
  const vessel = activeVessel(world)!;
  const { r, v } = vesselKinematics(vessel, world.timeS, sim);
  return transferWindow({ r, v }, vessel.bodyId, 'lumen', world.timeS, sim.bodies, tuning.transferHelperMaxEccentricity);
};

describe('the Lumen transfer helper', () => {
  it('from low orbit, places a node whose predicted path meets Lumen’s sphere', () => {
    const world = lowOrbit();
    const found = windowFor(world);
    expect(found.kind).toBe('window');
    if (found.kind !== 'window') return;
    expect(found.burnAtS).toBeGreaterThan(world.timeS);
    expect(found.progradeMS).toBeGreaterThan(700);
    expect(found.progradeMS).toBeLessThan(1000);
    const vessel = activeVessel(world)!;
    const { r, v } = vesselKinematics(vessel, world.timeS, sim);
    const prediction = predictWithNode({ r, v }, 'cradle', world.timeS, { timeS: found.burnAtS, progradeMS: found.progradeMS, radialMS: 0 }, sim.bodies, {
      clearanceM: groundClearanceM(vessel, sim),
      searchOrbits: tuning.encounterSearchOrbits,
      maxPatches: tuning.maxPredictedPatches,
    });
    const entry = prediction.after.findIndex((patch) => patch.end === 'soiEntry');
    expect(entry).toBeGreaterThanOrEqual(0);
    expect(prediction.after[entry + 1]?.bodyId).toBe('lumen');
  });

  it('agrees with the scripted pilot, which waits for the same phase angle, within the pilot’s own aim (0.01 rad, about 8 s)', () => {
    const world = lowOrbit();
    const found = windowFor(world);
    if (found.kind !== 'window') throw new Error('no window');
    const pilot = new Pilot(world, sim);
    let departedAtS: number | null = null;
    const tick = pilot.tick.bind(pilot);
    pilot.tick = (commands: Command[] = []) => {
      if (departedAtS === null && commands.some((command) => command.type === 'setThrottle' && command.value > 0)) departedAtS = pilot.world.timeS;
      tick(commands);
    };
    pilot.transferToLumen();
    expect(departedAtS).not.toBeNull();
    expect(Math.abs(departedAtS! - found.burnAtS)).toBeLessThan(10);
  });

  it('refuses from an eccentric orbit, from around Lumen, and on an escape path', () => {
    const cradle = getBody(sim.bodies, 'cradle');
    const radiusM = cradle.radiusM + 100_000;
    const circular = Math.sqrt(cradle.mu / radiusM);
    const around = (speed: number) => spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: -speed } }, 0, sim).world;
    expect(windowFor(around(circular * 1.1))).toEqual({ kind: 'refused', reason: 'eccentric' });
    expect(windowFor(around(circular * 1.6))).toEqual({ kind: 'refused', reason: 'notClosed' });
    // Going round the other way from Lumen.
    expect(windowFor(around(-circular))).toEqual({ kind: 'refused', reason: 'wrongWay' });
    const lumen = getBody(sim.bodies, 'lumen');
    const atLumen = spawnInFlight(emptyWorld(), capsuleOnly(), 'lumen', { r: { x: lumen.radiusM + 30_000, y: 0 }, v: { x: 0, y: 500 } }, 0, sim).world;
    expect(windowFor(atLumen)).toEqual({ kind: 'refused', reason: 'notAroundParent' });
  });
});

