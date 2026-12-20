import { angleDelta } from '../math/angles';
import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import { assessTouchdown, lowestCornerAltitude } from '../flight/contact';
import { vlen } from '../math/vec2';
import { starterRocket, testCatalog } from '../testing/catalog';
import { capsuleOnly, singleStageRocket, testSim } from '../testing/sim';
import { assemble, fullPropellant } from '../vessel/assemble';
import { massProps } from '../vessel/massProps';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { flightReadouts } from './readouts';
import { SCENARIOS, findScenario } from './scenarios';
import { spawnInFlight, spawnOnPad } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';

const sim = testSim();
const catalog = testCatalog();
const cradle = sim.bodies.bodies['cradle']!;
const limits = { maxVerticalSpeedMS: 12, maxHorizontalSpeedMS: 3, maxTiltRad: 0.35 };

/** Steps until the active vessel lands or is destroyed, returning that event. */
function untilGround(world: WorldState, maxSteps = 60 * 120): { world: WorldState; event: SimEvent } {
  let current = world;
  for (let step = 0; step < maxSteps; step += 1) {
    const result = stepWorld(current, [], sim);
    current = result.world;
    const event = result.events.find((e) => e.type === 'landed' || e.type === 'destroyed');
    if (event) return { world: current, event };
  }
  throw new Error('the vessel never reached the ground');
}

/**
 * A capsule just above the ground at the top of Cradle, moving with the
 * surface plus the given velocity relative to it, tilted by `tiltRad`.
 */
function capsuleAboveGround(descentMS: number, sidewaysMS: number, tiltRad: number): WorldState {
  const ground = surfaceStateAt(cradle, Math.PI / 2, 0, 0.7);
  const state = { r: ground.r, v: { x: ground.v.x + sidewaysMS, y: ground.v.y - descentMS } };
  return spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', state, Math.PI / 2 + tiltRad, sim).world;
}

describe('lowestCornerAltitude', () => {
  const bounds = [{ alongMinM: -2, alongMaxM: 3, acrossMinM: -0.5, acrossMaxM: 0.5, bottomPartId: 'base' }];

  it('is the height of the base when upright', () => {
    const altitude = lowestCornerAltitude(cradle, { x: 0, y: cradle.radiusM + 10 }, Math.PI / 2, bounds);
    expect(altitude).toBeCloseTo(8, 5);
  });

  it('follows the corner that dips when the vessel tilts', () => {
    const r = { x: 0, y: cradle.radiusM + 10 };
    const tilted = lowestCornerAltitude(cradle, r, Math.PI / 2 + 0.3, bounds);
    expect(tilted).toBeCloseTo(10 - (2 * Math.cos(0.3) + 0.5 * Math.sin(0.3)), 4);
    // Lying on its side, the lowest corner is half a width down.
    expect(lowestCornerAltitude(cradle, r, 0, bounds)).toBeCloseTo(9.5, 4);
    // Upside down, the nose is lowest.
    expect(lowestCornerAltitude(cradle, r, -Math.PI / 2, bounds)).toBeCloseTo(7, 4);
  });
});

describe('assessTouchdown', () => {
  const r = { x: 0, y: cradle.radiusM };
  const ground = surfaceStateAt(cradle, Math.PI / 2, 0).v;
  const assess = (descentMS: number, sidewaysMS: number, tiltRad: number) =>
    assessTouchdown(cradle, r, { x: ground.x + sidewaysMS, y: ground.y - descentMS }, Math.PI / 2 + tiltRad, limits);

  it('measures speeds relative to the rotating ground', () => {
    const touchdown = assess(5, -2, 0.1);
    expect(touchdown.descentSpeedMS).toBeCloseTo(5, 9);
    expect(touchdown.horizontalSpeedMS).toBeCloseTo(2, 9);
    expect(touchdown.tiltRad).toBeCloseTo(0.1, 9);
    expect(touchdown.safe).toBe(true);
    // A vessel at rest in non-rotating axes is sliding over the ground at 186 m/s.
    expect(assessTouchdown(cradle, r, { x: 0, y: 0 }, Math.PI / 2, limits).horizontalSpeedMS).toBeCloseTo(186.2, 0);
  });

  it('passes just inside each limit and fails just outside', () => {
    expect(assess(11.99, 0, 0).safe).toBe(true);
    expect(assess(12.01, 0, 0).safe).toBe(false);
    expect(assess(0, 2.99, 0).safe).toBe(true);
    expect(assess(0, 3.01, 0).safe).toBe(false);
    expect(assess(0, -3.01, 0).safe).toBe(false);
    expect(assess(0, 0, 0.349).safe).toBe(true);
    expect(assess(0, 0, 0.351).safe).toBe(false);
    expect(assess(0, 0, -0.351).safe).toBe(false);
  });

  it('does not count rising as a hard landing', () => {
    expect(assess(-50, 0, 0).safe).toBe(true);
  });
});

describe('ground contact in the world', () => {
  it('lands a gentle, upright touchdown and holds it on the surface', () => {
    const { world, event } = untilGround(capsuleAboveGround(2, 0, 0));
    expect(event.type).toBe('landed');
    const vessel = activeVessel(world)!;
    expect(vessel.motion.kind).toBe('landed');
    if (vessel.motion.kind === 'landed') expect(vessel.motion.longitudeRad).toBeCloseTo(Math.PI / 2, 6);
    // It stands on its base: the centre of mass is half the 1 m capsule above the ground, less the few millimetres of give in
    // the ground contact (2026-12-12: landed is only a status and moves the capsule not at all, so it rests where it settled).
    const { r } = vesselKinematics(vessel, world.timeS, sim);
    expect(vlen(r) - cradle.radiusM).toBeLessThan(0.5);
    expect(vlen(r) - cradle.radiusM).toBeGreaterThan(0.5 - 0.01);
    expect(flightReadouts(vessel, world.timeS, sim).altitudeM).toBe(0);
  });

  it('a tilted touchdown on a flat base rocks down onto it and rests there; it lands where it came to rest (2026-12-12)', () => {
    const { world, event } = untilGround(capsuleAboveGround(1, 0, 0.3));
    expect(event.type).toBe('landed');
    const vessel = activeVessel(world)!;
    const { r } = vesselKinematics(vessel, world.timeS, sim);
    // Rocked down onto its base, as a real capsule would, rather than balancing on a corner.
    expect(Math.abs(angleDelta(Math.atan2(r.y, r.x), vessel.angleRad))).toBeLessThan(0.02);
    expect(vessel.motion.kind === 'landed' && vessel.motion.tiltRad).toBeCloseTo(angleDelta(Math.atan2(r.y, r.x), vessel.angleRad), 9);
  });

  it('destroys the vessel when it comes down too fast, naming the cause', () => {
    const { world, event } = untilGround(capsuleAboveGround(20, 0, 0));
    expect(event.type).toBe('destroyed');
    if (event.type !== 'destroyed') return;
    expect(event.cause).toBe('vertical speed');
    expect(event.descentSpeedMS).toBeGreaterThan(19);
    expect(event.vesselName).toBe('Pod');
    expect(event.longitudeRad).toBeCloseTo(Math.PI / 2, 4);
    expect(world.vessels).toEqual([]);
    expect(world.activeVesselId).toBeNull();
  });

  it('survives sliding sideways or arriving tilted when no part hits harder than it can take, as in KSP (2026-12-12)', () => {
    // It used to be destroyed for 3 m/s along the ground or 0.35 rad of tilt, whatever touched.
    const sideways = untilGround(capsuleAboveGround(1, 6, 0)).event;
    expect(sideways.type).toBe('landed');
    const tilted = untilGround(capsuleAboveGround(1, 0, 0.6)).event;
    expect(tilted.type).toBe('landed');
    // Sideways into the ground faster than the capsule can take still breaks it.
    const hard = untilGround(capsuleAboveGround(1, 40, 0.6)).event;
    expect(hard.type).toBe('destroyed');
  });

  it('uses the crash tolerance of the lowest part', () => {
    // An engine (8 m/s) is more fragile than a capsule (12 m/s).
    const ground = surfaceStateAt(cradle, Math.PI / 2, 0, 3);
    const descending = { r: ground.r, v: { x: ground.v.x, y: ground.v.y - 9.5 } };
    const rocket = spawnInFlight(emptyWorld(), singleStageRocket(), 'cradle', descending, Math.PI / 2, sim).world;
    expect(untilGround(rocket).event.type).toBe('destroyed');
    const pod = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', descending, Math.PI / 2, sim).world;
    expect(untilGround(pod).event.type).toBe('landed');
  });

  it('keeps flying the other vessels when one is destroyed', () => {
    const first = spawnOnPad(emptyWorld(), capsuleOnly(), 'cradle', sim).world;
    const ground = surfaceStateAt(cradle, 0, 0, 1);
    const both = spawnInFlight(first, capsuleOnly(), 'cradle', { r: ground.r, v: { x: -60, y: ground.v.y } }, 0, sim).world;
    const { world, event } = untilGround(both);
    expect(event.type).toBe('destroyed');
    expect(world.vessels.map((vessel) => vessel.id)).toEqual(['vessel-1']);
    expect(world.activeVesselId).toBeNull();
  });
});

describe('flightReadouts', () => {
  it('reads zero altitude and speed on the pad, with no mission time yet', () => {
    const world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
    expect(readouts.landed).toBe(true);
    expect(readouts.altitudeM).toBe(0);
    expect(readouts.verticalSpeedMS).toBeCloseTo(0, 9);
    expect(readouts.horizontalSpeedMS).toBeCloseTo(0, 9);
    expect(readouts.orbitalSpeedMS).toBeCloseTo(186.2, 0);
    expect(readouts.noseFromVerticalRad).toBeCloseTo(0, 12);
    expect(readouts.surfaceProgradeFromVerticalRad).toBeNull();
    expect(readouts.missionTimeS).toBeNull();
    expect(readouts.bodyName).toBe('Cradle');
    expect(readouts.thrusting).toBe(false);
    expect(readouts.thrustN).toBe(0);

    const assembly = assemble(starterRocket(), catalog);
    expect(readouts.massKg).toBeCloseTo(massProps(assembly, fullPropellant(assembly)).massKg, 6);
    // The first stage's 1.75 × 5 m tank, full.
    expect(readouts.stagePropellantKg).toBeCloseTo(Math.PI * 0.875 ** 2 * 5 * 1000, 6);
    expect(readouts.stagePropellantCapacityKg).toBeCloseTo(Math.PI * 0.875 ** 2 * 5 * 1000, 6);
    expect(readouts.airDensityKgM3).toBeCloseTo(1.225, 2);
  });

  it('agrees with the sim during a climb', () => {
    let world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    world = stepWorld(world, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], sim).world;
    for (let step = 0; step < 60 * 15; step += 1) world = stepWorld(world, [], sim).world;

    const vessel = activeVessel(world)!;
    const readouts = flightReadouts(vessel, world.timeS, sim);
    const { r } = vesselKinematics(vessel, world.timeS, sim);
    expect(readouts.landed).toBe(false);
    expect(readouts.thrusting).toBe(true);
    expect(readouts.missionTimeS).toBeCloseTo(15 + 1 / 60, 6);
    // The lowest point is the centre-of-mass height minus the distance down to the base.
    const assembly = assemble(vessel.blueprint, catalog);
    const comM = massProps(assembly, vessel.propellant).comM;
    expect(readouts.altitudeM).toBeCloseTo(vlen(r) - cradle.radiusM - comM, 2);
    expect(readouts.altitudeM).toBeGreaterThan(300);
    expect(readouts.verticalSpeedMS).toBeGreaterThan(40);
    expect(readouts.horizontalSpeedMS).toBeLessThan(1);
    // Climbing straight up: travel is along local vertical, and so is the nose.
    // (SAS holds a fixed direction while the ground turns beneath, so not exactly.)
    expect(readouts.surfaceProgradeFromVerticalRad).toBeCloseTo(0, 1);
    expect(readouts.noseFromVerticalRad).toBeCloseTo(0, 1);
    // In non-rotating axes it is also carrying the ground's sideways speed.
    expect(Math.abs(readouts.orbitalProgradeFromVerticalRad!)).toBeGreaterThan(0.5);
    expect(readouts.thrustN).toBeGreaterThan(350_000);
    expect(readouts.thrustN).toBeLessThan(400_000);
    expect(readouts.dynamicPressurePa).toBeGreaterThan(0);
    expect(readouts.stagePropellantKg).toBeLessThan(readouts.stagePropellantCapacityKg);
  });
});

describe('orbit readouts', () => {
  it('are absent on the pad', () => {
    const world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
    expect(readouts.apoapsisAltitudeM).toBeNull();
    expect(readouts.periapsisAltitudeM).toBeNull();
    expect(readouts.timeToApoapsisS).toBeNull();
    expect(readouts.timeToPeriapsisS).toBeNull();
  });

  it('give both ends of a circular low orbit as about 80 km', () => {
    const world = findScenario('low-orbit').build(sim, starterRocket());
    const readouts = flightReadouts(activeVessel(world)!, 0, sim);
    expect(readouts.apoapsisAltitudeM!).toBeCloseTo(80_000, -1);
    expect(readouts.periapsisAltitudeM!).toBeCloseTo(80_000, -1);
  });

  it('give apoapsis, periapsis and the time to each for an ellipse', () => {
    // From 80 km at 2,600 m/s, flying east: this point is the periapsis.
    const radius = cradle.radiusM + 80_000;
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 0, y: radius }, v: { x: 2600, y: 0 } }, 0, sim).world;
    const readouts = flightReadouts(activeVessel(world)!, 0, sim);
    const semiMajor = 1 / (2 / radius - 2600 ** 2 / cradle.mu);
    const period = 2 * Math.PI * Math.sqrt(semiMajor ** 3 / cradle.mu);
    expect(readouts.periapsisAltitudeM!).toBeCloseTo(80_000, 3);
    expect(readouts.apoapsisAltitudeM!).toBeCloseTo(2 * semiMajor - radius - cradle.radiusM, 3);
    expect(readouts.timeToPeriapsisS!).toBeCloseTo(0, 3);
    expect(readouts.timeToApoapsisS!).toBeCloseTo(period / 2, 3);
  });

  it('show a periapsis below the surface as a negative altitude during ascent', () => {
    let world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    world = stepWorld(world, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], sim).world;
    for (let step = 0; step < 600; step += 1) world = stepWorld(world, [], sim).world;
    const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
    expect(readouts.periapsisAltitudeM!).toBeLessThan(0);
    expect(readouts.apoapsisAltitudeM!).toBeGreaterThan(readouts.altitudeM);
    expect(readouts.timeToApoapsisS!).toBeGreaterThan(0);
  });

  it('have no apoapsis on an escape path', () => {
    const radius = cradle.radiusM + 80_000;
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 0, y: radius }, v: { x: 4000, y: 0 } }, 0, sim).world;
    const readouts = flightReadouts(activeVessel(world)!, 0, sim);
    expect(readouts.apoapsisAltitudeM).toBeNull();
    expect(readouts.timeToApoapsisS).toBeNull();
    expect(readouts.periapsisAltitudeM!).toBeCloseTo(80_000, 3);
  });
});

describe('scenarios', () => {
  it('each builds a world with an active vessel that steps without error', () => {
    for (const scenario of SCENARIOS) {
      let world = scenario.build(sim, starterRocket());
      expect(activeVessel(world), scenario.id).toBeDefined();
      for (let step = 0; step < 120; step += 1) world = stepWorld(world, [], sim).world;
      expect(JSON.parse(JSON.stringify(world)), scenario.id).toEqual(world);
    }
  });

  it('low orbit is a circular orbit above the atmosphere, flying east, engine ready', () => {
    let world = findScenario('low-orbit').build(sim, starterRocket());
    const vessel = activeVessel(world)!;
    // Its engine's stage (the first) has fired.
    expect(vessel.nextStage).toBe(1);
    expect(vessel.blueprint.parts.map((part) => part.id)).not.toContain('stage-1-engine');
    const readouts = flightReadouts(vessel, 0, sim);
    expect(readouts.altitudeM).toBeGreaterThan(79_000);
    expect(readouts.orbitalSpeedMS).toBeCloseTo(Math.sqrt(cradle.mu / (cradle.radiusM + 80_000)), 6);
    // East is the way Cradle spins, so speed over the ground is less than orbital speed.
    expect(readouts.surfaceSpeedMS).toBeLessThan(readouts.orbitalSpeedMS);
    expect(readouts.noseFromVerticalRad).toBeCloseTo(-Math.PI / 2, 9);

    for (let step = 0; step < 60 * 600; step += 1) world = stepWorld(world, [], sim).world;
    const later = flightReadouts(activeVessel(world)!, world.timeS, sim);
    expect(later.altitudeM).toBeGreaterThan(79_000);
    expect(later.altitudeM).toBeLessThan(81_000);
  });

  it('falling ends on the ground', () => {
    const { event } = untilGround(findScenario('falling').build(sim, starterRocket()));
    expect(event.type).toBe('destroyed');
    expect(() => findScenario('nope')).toThrow('Unknown scenario "nope"');
  });
});
