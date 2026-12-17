import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { capsuleOnly, testSim } from '../testing/sim';
import {
  beamAxisRad,
  beamDuty,
  beamFluxOverStepWm2,
  beamPeakFluxWm2,
  catchUpPulsar,
  pulsarHeatFailureInS,
  pulsarOf,
  railsBeamFluxWm2,
  secondsInBeam,
} from './pulsarBeam';
import { toRails } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { stepPhysics } from './step';
import { tickWorld } from './warp';

/** Milestone T step T6: Lantern's beam. */
const sim = testSim();
const tuning = sim.catalog.tuning;
const lantern = getBody(sim.bodies, 'lantern');
const pulsar = pulsarOf(lantern)!;
const half = (pulsar.beamHalfWidthDeg * Math.PI) / 180;

/** Seconds in a beam by brute force: is the axis (either end) within the half-width of the direction, sampled finely? */
function sampledInBeam(directionRad: number, fromS: number, toS: number, samples = 200_000): number {
  let inside = 0;
  const h = (toS - fromS) / samples;
  for (let i = 0; i < samples; i += 1) {
    const t = fromS + (i + 0.5) * h;
    let d = (beamAxisRad(lantern, pulsar, t) - directionRad) % Math.PI;
    if (d < 0) d += Math.PI;
    if (d <= half || d >= Math.PI - half) inside += h;
  }
  return inside;
}

const circular = (radiusM: number) => ({ r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(lantern.mu / radiusM) } });

describe('Lantern’s beam (T6)', () => {
  it('turns once a second with two 10° beams: 5.6% of the time', () => {
    expect(Math.abs(lantern.rotationRateRadS)).toBeCloseTo(2 * Math.PI, 12);
    expect(beamDuty(pulsar)).toBeCloseTo(1 / 18, 12);
    for (const direction of [0, 1, 2.5, -2]) expect(secondsInBeam(lantern, pulsar, direction, 3, 13)).toBeCloseTo(10 / 18, 9);
  });

  it('the exact share matches fine sampling over odd spans', () => {
    for (const [direction, from, to] of [
      [0.3, 0, 0.01],
      [0.3, 0.123, 0.77],
      [-1.7, 5.01, 7.33],
      [2.9, 100.5, 100.53],
    ] as const) {
      expect(secondsInBeam(lantern, pulsar, direction, from, to)).toBeCloseTo(sampledInBeam(direction, from, to), 5);
    }
  });

  it('60 physics steps of 1/60 s see the same beam time as the whole second (none missed between samples)', () => {
    let total = 0;
    for (let i = 0; i < 60; i += 1) total += secondsInBeam(lantern, pulsar, 1.1, i / 60, (i + 1) / 60);
    expect(total).toBeCloseTo(secondsInBeam(lantern, pulsar, 1.1, 0, 1), 12);
    expect(total).toBeCloseTo(1 / 18, 12);
  });

  it('falls with the square of the distance and ends at its reach', () => {
    expect(beamPeakFluxWm2(pulsar, 1e6)).toBe(1e8);
    expect(beamPeakFluxWm2(pulsar, 1e7)).toBeCloseTo(1e6, 3);
    expect(beamPeakFluxWm2(pulsar, 2e11)).toBe(0);
    expect(beamFluxOverStepWm2(lantern, { x: 1e7, y: 0 }, 0, 10)).toBeCloseTo(1e6 / 18, 3);
  });

  it('on rails the flux is the duty times the peak on a circle, and the whole-turn average on an ellipse', () => {
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'lantern', circular(5e6), 0, sim).world;
    const vessel = toRails(activeVessel(world)!, 0);
    expect(railsBeamFluxWm2(vessel, lantern, 0, 1e5, sim)).toBeCloseTo(beamPeakFluxWm2(pulsar, 5e6) / 18, 0);
    expect(railsBeamFluxWm2(vessel, lantern, 0, 0.7, sim)).toBeCloseTo(beamPeakFluxWm2(pulsar, 5e6) / 18, 0);
  });

  it('a capsule in a 1,000 km physics orbit heats up fast; one at 10,000 km barely warms', () => {
    let near = spawnInFlight(emptyWorld(), capsuleOnly(), 'lantern', circular(1e6), 0, sim).world;
    let far = spawnInFlight(emptyWorld(), capsuleOnly(), 'lantern', circular(1e7), 0, sim).world;
    for (let i = 0; i < 600; i += 1) {
      near = stepPhysics(near, sim).world;
      far = stepPhysics(far, sim).world;
    }
    const hottest = (world: WorldState): number => Math.max(tuning.heat!.equilibriumK, ...Object.values(activeVessel(world)?.heat?.tempsK ?? {}));
    expect(hottest(near) - tuning.heat!.equilibriumK).toBeGreaterThan(30);
    expect(hottest(far) - tuning.heat!.equilibriumK).toBeLessThan(1);
  });

  it('rails warp in a 1,000 km orbit stops for the heat before the capsule is lost', () => {
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'lantern', circular(1e6), 0, sim).world;
    world = { ...world, vessels: world.vessels.map((vessel) => toRails(vessel, 0)) };
    const flown = activeVessel(world)!;
    expect(pulsarHeatFailureInS(flown, 0, sim, 1)).toBeLessThan(1000);
    const level = tuning.physicsWarpLevels.length + 2;
    const events: string[] = [];
    for (let tick = 0; tick < 2000 && activeVessel(world) && !events.includes('warpStopped'); tick += 1) {
      const result = tickWorld(world, world.warpIndex === level ? [] : [{ type: 'setWarp', index: level }], sim);
      world = result.world;
      events.push(...result.events.map((event) => event.type));
    }
    expect(events).toContain('warpStopped');
    expect(events).not.toContain('destroyed');
    expect(activeVessel(world)).toBeDefined();
  });

  it('a capsule at 100,000 km warps for a month at top rails with no stop and no harm', () => {
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'lantern', circular(1e8), 0, sim).world;
    world = { ...world, vessels: world.vessels.map((vessel) => toRails(vessel, 0)) };
    const top = tuning.physicsWarpLevels.length + tuning.railsWarpLevels.length - 1;
    const events: string[] = [];
    for (let tick = 0; tick < 5000 && world.timeS < 2.6e6; tick += 1) {
      const result = tickWorld(world, world.warpIndex === top ? [] : [{ type: 'setWarp', index: top }], sim);
      world = result.world;
      events.push(...result.events.map((event) => event.type));
    }
    expect(events.filter((type) => type !== 'warpChanged' && type !== 'warpRefused')).toEqual([]);
    expect(world.timeS).toBeGreaterThan(2.6e6);
    expect(activeVessel(world)).toBeDefined();
  });

  it('round any other body the catch-up returns the world itself', () => {
    const cradle = getBody(sim.bodies, 'cradle');
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: cradle.radiusM + 1e5, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / (cradle.radiusM + 1e5)) } }, 0, sim).world;
    world = { ...world, vessels: world.vessels.map((vessel) => toRails(vessel, 0)) };
    const after = { ...world, timeS: 1e6 };
    expect(catchUpPulsar(world, after, sim).world).toBe(after);
  });
});
