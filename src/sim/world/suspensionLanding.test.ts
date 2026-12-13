import { describe, expect, it } from 'vitest';
import { bodyRotationAt } from '../bodies/rotation';
import { getBody } from '../bodies/system';
import { deserializeSave, serializeSave } from '../save/game';
import { footCompressionsM, vesselFeet } from '../flight/suspension';
import { worldSnapshot } from '../testing/golden';
import { LEGS_OUT, legLander, overLumen } from '../testing/landers';
import { testSim } from '../testing/sim';
import { assemble, fullPropellant } from '../vessel/assemble';
import { massProps } from '../vessel/massProps';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { standingPose } from './standing';
import { activeVessel, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld } from './warp';

/**
 * Landing on sprung legs (2026-12-12): each deployed leg's foot is a spring and damper with a hard stop at the end of its stroke and
 * friction on the ground. The feet squash with the vessel's weight and the touchdown's speed, the lower feet take more on a slope or a
 * tilted touchdown, sideways speed makes the feet slide a little, and the vessel counts as landed once it has settled.
 */
const sim = testSim();
const catalog = sim.catalog;
const tuning = catalog.tuning;

function untilDown(world: WorldState): { world: WorldState; events: SimEvent[]; steps: number } {
  const events: SimEvent[] = [];
  let steps = 0;
  for (; steps < 60 * 60; steps += 1) {
    const result = stepWorld(world, [], sim);
    world = result.world;
    events.push(...result.events);
    const vessel = activeVessel(world);
    if (!vessel || vessel.motion.kind === 'landed') break;
  }
  return { world, events, steps };
}

/** The lander over Lumen as `overLumen` sets it, plus `sidewaysMS` along the ground. */
function withSideways(world: WorldState, sidewaysMS: number): WorldState {
  const vessel = activeVessel(world)!;
  if (vessel.motion.kind !== 'physics') throw new Error('expected a vessel in flight');
  const { r, v } = vessel.motion;
  const radiusM = Math.hypot(r.x, r.y);
  const moved = { x: v.x - (sidewaysMS * r.y) / radiusM, y: v.y + (sidewaysMS * r.x) / radiusM };
  return { ...world, vessels: [{ ...vessel, motion: { ...vessel.motion, v: moved } }] };
}

const landedLongitude = (world: WorldState): number => {
  const motion = activeVessel(world)!.motion;
  if (motion.kind !== 'landed') throw new Error('expected a landed vessel');
  return motion.longitudeRad;
};

/** Each leg's squash (m) with the lander standing upright at `longitudeRad`, its propellant at `fraction` of full. */
function standingSquash(bodyId: string, longitudeRad: number, fraction = 1, tiltRad = 0): number[] {
  const body = getBody(sim.bodies, bodyId);
  const assembly = assemble(legLander(), catalog);
  const propellant = Object.fromEntries(Object.entries(fullPropellant(assembly)).map(([id, kg]) => [id, kg * fraction]));
  const props = massProps(assembly, propellant);
  const pose = standingPose(body, assembly, props, true, longitudeRad, 0, tuning, tiltRad);
  return [...footCompressionsM(body, pose.r, pose.angleRad, vesselFeet(assembly, props), bodyRotationAt(body, 0)).values()];
}

describe('sprung landing legs', () => {
  it('squash further on a stronger world and under a heavier load, carrying the vessel’s weight', () => {
    const lumen = standingSquash('lumen', 0.3);
    const cradle = standingSquash('cradle', 0.3);
    const lightCradle = standingSquash('cradle', 0.3, 0.1);
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    // Cradle pulls about six times as hard as Lumen.
    expect(sum(cradle) / sum(lumen)).toBeGreaterThan(4);
    expect(sum(lightCradle)).toBeLessThan(sum(cradle));
    // The springs carry the weight: k × total squash = m g, within the hills' small slope.
    const assembly = assemble(legLander(), catalog);
    const props = massProps(assembly, fullPropellant(assembly));
    const body = getBody(sim.bodies, 'cradle');
    const weightN = (props.massKg * body.mu) / body.radiusM ** 2;
    const springNPerM = catalog.parts['landing-leg']!.leg!.suspension!.springNPerM;
    expect((springNPerM * sum(cradle)) / weightN).toBeCloseTo(1, 1);
    for (const squash of cradle) expect(squash).toBeLessThan(catalog.parts['landing-leg']!.leg!.suspension!.strokeM);
  });

  it('presses the lower leg in further when the vessel stands tilted', () => {
    const [left, right] = standingSquash('cradle', 0.3, 1, 0.1);
    const [leftOther, rightOther] = standingSquash('cradle', 0.3, 1, -0.1);
    expect(Math.abs(left! - right!)).toBeGreaterThan(0.01);
    // Tilting the other way swaps which leg is lower.
    expect(Math.sign(left! - right!)).toBe(-Math.sign(leftOther! - rightOther!));
  });

  it('reports the touchdown on its feet first, then lands once it has settled', () => {
    const { events, steps } = untilDown(overLumen(legLander(), LEGS_OUT, { descentMS: 4 }));
    const touchdown = events.find((event) => event.type === 'touchdown');
    expect(touchdown).toMatchObject({ type: 'touchdown', descentSpeedMS: expect.closeTo(4, 0) });
    expect(events.find((event) => event.type === 'landed')).toMatchObject({ type: 'landed', settled: true });
    expect(events.findIndex((event) => event.type === 'touchdown')).toBeLessThan(events.findIndex((event) => event.type === 'landed'));
    // Settling takes a moment, not the step it touched.
    expect(steps).toBeGreaterThan(10);
  });

  it('hardly slides with sideways speed up to 2 m/s, and still lands upright (2026-12-13, friction 0.8)', () => {
    const lumen = getBody(sim.bodies, 'lumen');
    const still = landedLongitude(untilDown(overLumen(legLander(), LEGS_OUT, { descentMS: 2 })).world);
    const slideM = (sidewaysMS: number): number => {
      const { world, events } = untilDown(withSideways(overLumen(legLander(), LEGS_OUT, { descentMS: 2 }), sidewaysMS));
      expect(events.find((event) => event.type === 'landed' || event.type === 'destroyed')).toMatchObject({ type: 'landed' });
      expect(Math.abs((activeVessel(world)!.motion as { tiltRad?: number }).tiltRad!)).toBeLessThan(0.05);
      return Math.abs(landedLongitude(world) - still) * lumen.radiusM;
    };
    // With the ground's friction at 0.3 it slid about 2 m from 2 m/s, and at 0.4 up to 0.42 m from 1.5 m/s; the user asked twice for
    // more friction between the feet and the ground ("Still not enough friction between landing feet and ground", 2026-12-13). At 0.8
    // the feet hold where they touch down: what is left is the sideways drift while the legs first squash, a few centimetres.
    for (const sidewaysMS of [0.5, 1, 1.5, 2]) expect(slideM(sidewaysMS)).toBeLessThan(0.1);
  });

  it('survives a hard touchdown below the legs’ crash tolerance, and breaks a leg above it', () => {
    const hard = untilDown(overLumen(legLander(), LEGS_OUT, { descentMS: 12 }));
    expect(hard.events.find((event) => event.type === 'landed' || event.type === 'destroyed')).toMatchObject({ type: 'landed' });
    expect(hard.events.some((event) => event.type === 'partLost')).toBe(false);
    const tooHard = untilDown(overLumen(legLander(), LEGS_OUT, { descentMS: 15 }));
    expect(tooHard.events.find((event) => event.type === 'partLost')).toMatchObject({ type: 'partLost', cause: 'impact', partName: expect.stringMatching(/leg/i) });
  });

  it('lifts off its legs again and climbs away without landing again', () => {
    let { world } = untilDown(overLumen(legLander(), LEGS_OUT, { descentMS: 3, tiltRad: 0.1 }));
    let landings = 0;
    let liftoffs = 0;
    for (let tick = 0; tick < 120; tick += 1) {
      const commands = tick === 0 ? [{ type: 'stage' as const }, { type: 'setThrottle' as const, value: 1 }] : [];
      const result = tickWorld(world, commands, sim);
      world = result.world;
      landings += result.events.filter((event) => event.type === 'landed').length;
      liftoffs += result.events.filter((event) => event.type === 'liftoff').length;
    }
    expect(liftoffs).toBe(1);
    expect(landings).toBe(0);
    expect(activeVessel(world)!.motion.kind).toBe('physics');
  });

  it('a save taken while the legs are still springing loads and lands on bit-for-bit', () => {
    let world = overLumen(legLander(), LEGS_OUT, { descentMS: 4 });
    for (let step = 0; step < 6; step += 1) world = stepWorld(world, [], sim).world;
    expect(activeVessel(world)!.motion.kind).toBe('physics');
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, catalog))), catalog, 'test').world;
    let copy = loaded;
    for (let step = 0; step < 240; step += 1) {
      world = stepWorld(world, [], sim).world;
      copy = stepWorld(copy, [], sim).world;
    }
    expect(worldSnapshot(copy)).toEqual(worldSnapshot(world));
    expect(vesselKinematics(activeVessel(copy)!, copy.timeS, sim)).toEqual(vesselKinematics(activeVessel(world)!, world.timeS, sim));
  });
});
