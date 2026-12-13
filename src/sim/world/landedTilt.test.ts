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
import { activeFeet, hardContactShape } from './standing';
import { footCompressionsM, groundAt } from '../flight/suspension';

/**
 * Keeping the landing angle (2026-12-12): a vessel that touches down safely stands at the tilt it touched down with, its lowest
 * corner on the ground, instead of snapping upright. It can still lift off, on level ground and on slopes, and does not land again.
 * On legs with shock struts (2026-12-12) the feet settle it instead: it rocks onto both feet and rests at the ground's slope.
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

/** A landed legged vessel: its tilt, the ground's slope under it (both from local vertical), its legs' squash and its hard shape's lowest corner. */
function onLegs(world: WorldState): { tiltRad: number; slopeRad: number; compressionsM: number[]; hardCornerM: number } {
  const vessel = activeVessel(world)!;
  const body = getBody(sim.bodies, vessel.bodyId);
  const { r, angleRad } = vesselKinematics(vessel, world.timeS, sim);
  const assembly = assemble(vessel.blueprint, sim.catalog);
  const props = massProps(assembly, vessel.propellant);
  const feet = activeFeet(assembly, props, true, tuning);
  const rotation = bodyRotationAt(body, world.timeS);
  const up = Math.atan2(r.y, r.x);
  const { normal } = groundAt(body, r, rotation);
  return {
    tiltRad: angleDelta(up, angleRad),
    slopeRad: angleDelta(up, Math.atan2(normal.y, normal.x)),
    compressionsM: [...footCompressionsM(body, r, angleRad, feet, rotation).values()],
    hardCornerM: lowestCorner(body, r, angleRad, hardContactShape(assembly, props, true, feet), rotation).altitudeM,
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
  it('on legs, a tilted touchdown on gentle ground rocks onto both feet and rests at the ground’s slope (2026-12-12, sprung legs)', () => {
    const lumen = getBody(sim.bodies, 'lumen');
    for (const tilt of [0.2, -0.2, 0]) {
      const { world, events } = untilDown(overLumen(legLander(), LEGS_OUT, { descentMS: 2, tiltRad: tilt }));
      expect(events.find((event) => event.type === 'landed' || event.type === 'destroyed')).toMatchObject({ type: 'landed', settled: true });
      const vessel = activeVessel(world)!;
      expect(vessel.motion.kind).toBe('landed');
      const saved = (vessel.motion as { tiltRad?: number }).tiltRad!;
      const now = onLegs(world);
      expect(now.tiltRad).toBeCloseTo(saved, 9);
      // Both feet down, so it leans with the ground (within the difference in its legs’ give), not at the angle it arrived with.
      expect(Math.abs(saved - now.slopeRad)).toBeLessThan(0.01);
      expect(Math.min(...now.compressionsM)).toBeGreaterThan(0);
      expect(now.hardCornerM).toBeGreaterThan(0.5);
      // Landed is only a label (2026-12-13): physics runs on, so what is left of the settling carries on a little; then standing a
      // while (and through the ground turning) changes nothing.
      let later = world;
      for (let tick = 0; tick < 300; tick += 1) later = tickWorld(later, [], sim).world;
      const settled = onLegs(later);
      expect(Math.abs(settled.tiltRad - saved)).toBeLessThan(0.01);
      expect(Math.abs(settled.tiltRad - settled.slopeRad)).toBeLessThan(0.01);
      for (let tick = 0; tick < 300; tick += 1) later = tickWorld(later, [], sim).world;
      expect(onLegs(later).tiltRad).toBeCloseTo(settled.tiltRad, 6);
      expect(onLegs(later).compressionsM).toEqual(settled.compressionsM.map((m) => expect.closeTo(m, 6)));
      expect(lumen.id).toBe(vessel.bodyId);
    }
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

  it.each(['cradle', 'rust', 'pip'])('on the steepest slope of %s it comes to rest, settles, stays there, and lifts off again', (id) => {
    const body = getBody(sim.bodies, id);
    const blueprint = withStoredPlaces(sounder, sim.catalog);
    // 2026-12-12: contact is physical now, so this tall, legless rocket (it tips past about 0.25 rad) is set down gently, close to
    // the ground's own lean, rather than hard and at any angle: dropped on one corner it rocks, and on a steep slope it may topple.
    const longitudeRad = steepest(body);
    const d = 1 / body.radiusM;
    const groundLeanRad = -Math.atan((terrainHeightM(body, longitudeRad + d) - terrainHeightM(body, longitudeRad - d)) / 2);
    for (const tilt of [groundLeanRad + 0.01, groundLeanRad - 0.005, groundLeanRad]) {
      const { world, events } = untilDown(dropped(blueprint, id, longitudeRad, tilt, 0.01, 0.4));
      expect(events.find((event) => event.type === 'landed' || event.type === 'destroyed')).toMatchObject({ type: 'landed' });
      // It rocks onto the slope as the ground lets it (2026-12-12: it is no longer held at its touchdown angle), its lowest
      // corner resting on the ground (within the hull's few millimetres of give), and landing moved it not at all.
      const now = standing(world);
      expect(Math.abs(now.cornerM)).toBeLessThan(0.005);
      // Physics runs on under the label (2026-12-13): it finishes settling (on Pip's weak gravity its corner takes about ten seconds
      // to sink the last few millimetres into the hull's give), then stays exactly there.
      let later = world;
      for (let tick = 0; tick < 900; tick += 1) later = tickWorld(later, [], sim).world;
      const settled = standing(later);
      expect(Math.abs(settled.tiltRad - now.tiltRad)).toBeLessThan(0.02);
      expect(Math.abs(settled.cornerM)).toBeLessThan(0.005);
      for (let tick = 0; tick < 300; tick += 1) later = tickWorld(later, [], sim).world;
      expect(standing(later).tiltRad).toBeCloseTo(settled.tiltRad, 6);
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

  it('in a game with no crash damage, a touchdown past the tipping angle falls over and rests on its side (2026-12-12)', () => {
    const start = overLumen(legLander(false), { deployed: false, changedAtS: null }, { descentMS: 2, tiltRad: 0.8 });
    const { world, events } = untilDown({ ...start, rules: { ...start.rules, noCrashDamage: true } });
    expect(events.find((event) => event.type === 'landed' || event.type === 'destroyed')).toMatchObject({ type: 'landed' });
    const saved = (activeVessel(world)!.motion as { tiltRad?: number }).tiltRad!;
    expect(Math.abs(saved)).toBeGreaterThan(1);
    expect(events.some((event) => event.type === 'partLost')).toBe(false);
    expect(Math.abs(standing(world, false).cornerM)).toBeLessThan(0.005);
  });
});
