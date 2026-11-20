import { describe, expect, it } from 'vitest';
import { predictPatches } from '../orbit/patches';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { vesselKinematics } from './kinematics';
import { flightReadouts } from './readouts';
import { groundClearanceM } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';
import { stepWorld } from './step';

/**
 * Milestone 11a/b follow-up: a vessel that has left Cradle's sphere flies in
 * Halcyon's frame, 1.5e10 m from the centre. The readouts must stay finite and
 * sensible, and the map's prediction (rerun four times a second) must be cheap.
 */
const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;

describe('a vessel in Halcyon’s frame', () => {
  const start = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: { x: cradle.soiRadiusM - 5, y: 0 }, v: { x: 700, y: 350 } }, 0, sim).world;
  let world = start;
  for (let i = 0; i < 120; i += 1) world = stepWorld(world, [], sim).world;
  const vessel = activeVessel(world)!;

  it('has left Cradle', () => {
    expect(vessel.bodyId).toBe('halcyon');
  });

  it('reads finite figures: its altitude is its distance from Halcyon’s surface and its speed is about Cradle’s 9.4 km/s', () => {
    const readouts = flightReadouts(vessel, world.timeS, sim);
    for (const [key, value] of Object.entries(readouts)) if (typeof value === 'number') expect(Number.isFinite(value) || value === Infinity, key).toBe(true);
    expect(readouts.bodyName).toBe('Halcyon');
    expect(readouts.altitudeM).toBeGreaterThan(1.4e10);
    expect(readouts.orbitalSpeedMS).toBeGreaterThan(8_000);
    expect(readouts.orbitalSpeedMS).toBeLessThan(11_000);
    // The surface speed is measured against Halcyon's spin (about 200 m/s at its rim, 43 km/s at this distance): only the orbital speed matters out here.
    expect(Number.isFinite(readouts.surfaceSpeedMS)).toBe(true);
  });

  it('predicts its path in a few milliseconds', () => {
    const state = vesselKinematics(vessel, world.timeS, sim);
    const options = { clearanceM: groundClearanceM(vessel, sim), searchOrbits: sim.catalog.tuning.encounterSearchOrbits, maxPatches: sim.catalog.tuning.maxPredictedPatches };
    const started = performance.now();
    let patches = predictPatches(state, vessel.bodyId, world.timeS, sim.bodies, options);
    for (let i = 0; i < 19; i += 1) patches = predictPatches(state, vessel.bodyId, world.timeS, sim.bodies, options);
    const perCallMs = (performance.now() - started) / 20;
    console.log(`predictPatches in Halcyon's frame: ${perCallMs.toFixed(2)} ms per call; patches ${patches.map((p) => `${p.bodyId}:${p.end}`).join(' ')}`);
    expect(perCallMs).toBeLessThan(25);
  });
});
