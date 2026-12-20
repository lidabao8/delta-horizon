import { describe, expect, it } from 'vitest';
import { capsuleOnly, testSim } from '../testing/sim';
import { crewAgeReadout, interstellarReadouts, relativityReadouts } from './interstellarReadouts';
import { blueprintFromStack } from '../vessel/blueprint';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';

const sim = testSim();

describe('the readouts between the stars (Milestone N)', () => {
  it('give the nearest star, the speed as a share of c and the time to the next sphere', () => {
    // Halfway to Cinder (3.2e15, 2.4e15), heading straight for it at 2,000 km/s.
    const dir = { x: 0.8, y: 0.6 };
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'neighborhood', { r: { x: 1.6e15, y: 1.2e15 }, v: { x: dir.x * 2e6, y: dir.y * 2e6 } }, 0, sim).world;
    const readouts = interstellarReadouts(activeVessel(world)!, 0, sim)!;
    expect(readouts.nearestStarId).toBe('halcyon');
    expect(readouts.nearestStarDistanceM).toBeCloseTo(2e15, -3);
    expect(readouts.speedMS).toBeCloseTo(2e6, 3);
    expect(readouts.fractionOfC).toBeCloseTo(0.00667, 5);
    expect(readouts.next?.starId).toBe('cinder');
    expect(readouts.next!.inS).toBeCloseTo((2e15 - 5e11) / 2e6, -2);
  });

  it('are null inside a star system', () => {
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 8e5, y: 0 }, v: { x: 0, y: 2300 } }, 0, sim).world;
    expect(interstellarReadouts(activeVessel(world)!, 0, sim)).toBeNull();
  });
});

describe('the clocks and distances of Milestone R', () => {
  const C = SPEED_OF_LIGHT_MS;
  const dir = { x: 0.8, y: 0.6 };
  const at = (speedMS: number, clockLagS?: number) => {
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'neighborhood', { r: { x: 1.6e15, y: 1.2e15 }, v: { x: dir.x * speedMS, y: dir.y * speedMS } }, 0, sim).world;
    const vessel = activeVessel(world)!;
    return clockLagS === undefined ? vessel : { ...vessel, clockLagS };
  };

  it('at half c toward Cinder: γ, home days per ship day, and the distance seen from the ship shortened along the motion', () => {
    const readouts = relativityReadouts(at(0.5 * C, 1000), 5000, sim)!;
    const gamma = 1 / Math.sqrt(1 - 0.25);
    expect(readouts.gamma).toBeCloseTo(gamma, 12);
    expect(readouts.homeDaysPerShipDay).toBe(readouts.gamma);
    expect(readouts.fractionOfC).toBeCloseTo(0.5, 12);
    expect(readouts.shipTimeS).toBe(4000);
    expect(readouts.homeTimeS).toBe(5000);
    expect(readouts.star?.id).toBe('cinder');
    expect(readouts.star!.homeM).toBeCloseTo(2e15, -3);
    // Straight at the star, all of the distance is along the motion.
    expect(readouts.star!.seenM / readouts.star!.homeM).toBeCloseTo(1 / gamma, 9);
  });

  it('only the part along the motion shortens', () => {
    // Moving across the line to Cinder: the distance seen is the home one.
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'neighborhood', { r: { x: 1.6e15, y: 1.2e15 }, v: { x: -dir.y * 0.5 * C, y: dir.x * 0.5 * C } }, 0, sim).world;
    const readouts = relativityReadouts(activeVessel(world)!, 0, sim)!;
    expect(readouts.star!.seenM / readouts.star!.homeM).toBeCloseTo(1, 9);
  });

  it('are null for a vessel of today’s game, and stay (clocks only) once a clock is behind', () => {
    expect(relativityReadouts(at(2e6), 0, sim)).toBeNull();
    const slowed = relativityReadouts(at(2e6, 86_400), 1e7, sim)!;
    expect(slowed.gamma).toBe(1);
    expect(slowed.shipTimeS).toBe(1e7 - 86_400);
  });
});

describe('the crew age readout (2026-12-20)', () => {
  const launch = (blueprint = capsuleOnly()) =>
    activeVessel(spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: { x: 1.6e15, y: 1.2e15 }, v: { x: 0, y: 0 } }, 0, sim).world)!;

  it('gives the time aged on the ship, the time passed at home, and how much younger the crew is', () => {
    const vessel = { ...launch(), launchedAtS: 1000, clockLagS: 86_400 };
    const crew = crewAgeReadout(vessel, 1e7, sim)!;
    expect(crew.homeS).toBe(1e7 - 1000);
    expect(crew.agedS).toBe(1e7 - 1000 - 86_400);
    expect(crew.youngerS).toBe(86_400);
    expect(relativityReadouts(vessel, 1e7, sim)!.crew).toEqual(crew);
  });

  it('is null for a probe, before launch, and while the clock was never behind', () => {
    const probe = { ...launch(blueprintFromStack('Probe', [{ id: 'core', partId: 'probe-core' }])), launchedAtS: 0, clockLagS: 500 };
    expect(crewAgeReadout(probe, 1e6, sim)).toBeNull();
    expect(crewAgeReadout({ ...launch(), launchedAtS: null, clockLagS: 500 }, 1e6, sim)).toBeNull();
    expect(crewAgeReadout({ ...launch(), launchedAtS: 0 }, 1e6, sim)).toBeNull();
  });
});
