import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { sounder } from '../testing/designs';
import { legLander, LEGS_OUT, overLumen } from '../testing/landers';
import { getBody, type Body } from '../bodies/system';
import { terrainHeightM } from '../bodies/terrain';
import { bodyRotationAt, surfaceStateAt } from '../bodies/rotation';
import { angleDelta } from '../math/angles';
import { liftsOff, lowestCorner } from '../flight/contact';
import { withStoredPlaces } from '../vessel/placement';
import { assemble, fullPropellant } from '../vessel/assemble';
import { contactShape, massProps, type ContactShape } from '../vessel/massProps';
import type { Blueprint } from '../data/blueprintSchema';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld } from './warp';

/**
 * Keeping the landing angle (2026-12-12): a vessel that touches down safely stands at the tilt it touched down with, its lowest
 * corner on the ground, instead of snapping upright. It can still lift off, on level ground and on slopes, and does not land again.
 */
const sim = testSim();
const tuning = sim.catalog.tuning;

/** The steepest longitude of a body's hills. */
function steepest(body: Body): number {
  let best = 0;
  let at = 0;
  for (let i = 0; i < 20000; i += 1) {
    const lon = (i / 20000) * 2 * Math.PI;
    const d = 1 / body.radiusM;
    const slope = Math.abs(terrainHeightM(body, lon + d) - terrainHeightM(body, lon - d)) / 2;
    if (slope > best) (best = slope), (at = lon);
  }
  return at;
}

function shapeOf(blueprint: Blueprint, legsOut: boolean): ContactShape {
  const assembly = assemble(blueprint, sim.catalog);
  return contactShape(assembly, massProps(assembly, fullPropellant(assembly)), legsOut);
}

/** The vessel over `longitudeRad`, nose `tiltRad` off vertical, its lowest corner `gapM` above the ground, coming down at `descentMS`, SAS off. */
function dropped(blueprint: Blueprint, bodyId: string, longitudeRad: number, tiltRad: number, gapM = 0.05, descentMS = 1.5): WorldState {
  const body = getBody(sim.bodies, bodyId);
  const shape = shapeOf(blueprint, true);
  let altitudeM = terrainHeightM(body, longitudeRad) + 10;
  let state = surfaceStateAt(body, longitudeRad, 0, altitudeM);
  for (let pass = 0; pass < 8; pass += 1) {
    const angle = Math.atan2(state.r.y, state.r.x) + tiltRad;
    altitudeM += gapM - lowestCorner(body, state.r, angle, shape, bodyRotationAt(body, 0)).altitudeM;
    state = surfaceStateAt(body, longitudeRad, 0, altitudeM);
  }
  const radiusM = Math.hypot(state.r.x, state.r.y);
  const up = { x: state.r.x / radiusM, y: state.r.y / radiusM };
  const world = spawnInFlight(
    emptyWorld(),
    blueprint,
    bodyId,
    { r: state.r, v: { x: state.v.x - descentMS * up.x, y: state.v.y - descentMS * up.y } },
    Math.atan2(state.r.y, state.r.x) + tiltRad,
    sim,
  ).world;
  return { ...world, vessels: [{ ...activeVessel(world)!, legs: LEGS_OUT, sasMode: 'off' }] };
}

function untilDown(world: WorldState): { world: WorldState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  for (let step = 0; step < 60 * 60; step += 1) {
    const result = stepWorld(world, [], sim);
    world = result.world;
    events.push(...result.events);
    const vessel = activeVessel(world);
    if (!vessel || vessel.motion.kind === 'landed') break;
  }
  return { world, events };
}

/** The landed vessel's tilt from local vertical, and its lowest corner's height above the ground. */
function standing(world: WorldState, legsOut = true): { tiltRad: number; cornerM: number } {
  const vessel = activeVessel(world)!;
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r, angleRad } = vesselKinematics(vessel, world.timeS, sim);
  const shape = contactShape(assemble(vessel.blueprint, sim.catalog), massProps(assemble(vessel.blueprint, sim.catalog), vessel.propellant), legsOut);
  return {
    tiltRad: angleDelta(Math.atan2(r.y, r.x), angleRad),
    cornerM: lowestCorner(body, r, angleRad, shape, bodyRotationAt(body, world.timeS)).altitudeM,
  };
}

/** Full throttle from standing; the lift-offs and landings over two seconds, and whether it ends off the ground. */
function takeOff(world: WorldState, throttle = 1): { landings: number; liftoffs: number; flying: boolean; climbedM: number } {
  const vessel = activeVessel(world)!;
  const body = getBody(sim.bodies, vessel.bodyId);
  const startM = Math.hypot(vesselKinematics(vessel, world.timeS, sim).r.x, vesselKinematics(vessel, world.timeS, sim).r.y);
  let landings = 0;
  let liftoffs = 0;
  for (let tick = 0; tick < 120; tick += 1) {
    const commands = tick === 0 ? [{ type: 'stage' as const }, { type: 'setThrottle' as const, value: throttle }] : [];
    const result = tickWorld(world, commands, sim);
    world = result.world;
    landings += result.events.filter((event) => event.type === 'landed').length;
    liftoffs += result.events.filter((event) => event.type === 'liftoff').length;
  }
  const after = activeVessel(world)!;
  const endM = Math.hypot(vesselKinematics(after, world.timeS, sim).r.x, vesselKinematics(after, world.timeS, sim).r.y);
  expect(body.id).toBe(after.bodyId);
  return { landings, liftoffs, flying: after.motion.kind !== 'landed', climbedM: endM - startM };
}

describe('a landed vessel keeps its touchdown angle', () => {
  it('stands at the tilt it touched down with, its lowest corner on the ground, and stays there', () => {
    for (const tilt of [0.2, -0.2]) {
      const { world, events } = untilDown(overLumen(legLander(), LEGS_OUT, { descentMS: 2, tiltRad: tilt }));
      expect(events.find((event) => event.type === 'landed' || event.type === 'destroyed')).toMatchObject({ type: 'landed' });
      const vessel = activeVessel(world)!;
      expect(vessel.motion.kind).toBe('landed');
      const saved = (vessel.motion as { tiltRad?: number }).tiltRad!;
      // The tilt it had as it touched (the step's turn is tiny with SAS off and no steering).
      expect(saved).toBeCloseTo(tilt, 2);
      const now = standing(world);
      expect(now.tiltRad).toBeCloseTo(saved, 9);
      expect(Math.abs(now.cornerM)).toBeLessThan(1e-6);
      // Standing a while (and through the ground turning) changes neither.
      let later = world;
      for (let tick = 0; tick < 300; tick += 1) later = tickWorld(later, [], sim).world;
      expect(standing(later).tiltRad).toBeCloseTo(saved, 9);
      expect(Math.abs(standing(later).cornerM)).toBeLessThan(1e-6);
    }
  });

  it('an upright touchdown still stands upright, exactly as before', () => {
    const { world } = untilDown(overLumen(legLander(), LEGS_OUT, { descentMS: 2 }));
    const vessel = activeVessel(world)!;
    expect(Math.abs((vessel.motion as { tiltRad?: number }).tiltRad!)).toBeLessThan(1e-3);
  });

  it('lifts off from a tilted landing on level ground and climbs away without landing again', () => {
    for (const tilt of [0.2, -0.2]) {
      const { world } = untilDown(overLumen(legLander(), LEGS_OUT, { descentMS: 2, tiltRad: tilt }));
      const result = takeOff(world);
      expect(result.liftoffs).toBe(1);
      expect(result.landings).toBe(0);
      expect(result.flying).toBe(true);
      expect(result.climbedM).toBeGreaterThan(1);
    }
  });

  it.each(['cradle', 'rust', 'pip'])('on the steepest slope of %s it lands tilted, either way, and lifts off again', (id) => {
    const body = getBody(sim.bodies, id);
    const blueprint = withStoredPlaces(sounder, sim.catalog);
    for (const tilt of [0.25, -0.25, 0]) {
      const { world, events } = untilDown(dropped(blueprint, id, steepest(body), tilt));
      expect(events.find((event) => event.type === 'landed' || event.type === 'destroyed')).toMatchObject({ type: 'landed' });
      const now = standing(world);
      expect(now.tiltRad).toBeCloseTo(tilt, 2);
      expect(Math.abs(now.cornerM)).toBeLessThan(1e-6);
      const result = takeOff(world);
      expect(result.landings).toBe(0);
      expect(result.flying).toBe(true);
      expect(result.climbedM).toBeGreaterThan(1);
    }
  });

  it('counts only the thrust along local vertical when a tilted vessel lifts off', () => {
    const body = getBody(sim.bodies, 'cradle');
    const r = { x: body.radiusM, y: 0 };
    const weightN = (1000 * body.mu) / body.radiusM ** 2;
    expect(liftsOff(weightN * 1.02, 1000, body, r)).toBe(true);
    expect(liftsOff(weightN * 1.02, 1000, body, r, 0)).toBe(true);
    // cos 0.3 = 0.955: 2% over its weight is not enough at that tilt.
    expect(liftsOff(weightN * 1.02, 1000, body, r, 0.3)).toBe(false);
    expect(liftsOff(weightN * 1.1, 1000, body, r, -0.3)).toBe(true);
  });

  it('in a game with no crash damage, a touchdown past the tilt limit leans at the limit', () => {
    const start = overLumen(legLander(false), { deployed: false, changedAtS: null }, { descentMS: 2, tiltRad: 0.8 });
    const { world, events } = untilDown({ ...start, rules: { ...start.rules, noCrashDamage: true } });
    expect(events.find((event) => event.type === 'landed' || event.type === 'destroyed')).toMatchObject({ type: 'landed' });
    const saved = (activeVessel(world)!.motion as { tiltRad?: number }).tiltRad!;
    expect(saved).toBeCloseTo(tuning.touchdown.maxTiltRad, 9);
    expect(Math.abs(standing(world, false).cornerM)).toBeLessThan(1e-6);
  });
});
