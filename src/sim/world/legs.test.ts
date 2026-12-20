import { describe, expect, it } from 'vitest';
import { bodyRotationAt } from '../bodies/rotation';
import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { lowestCorner } from '../flight/contact';
import { deserializeSave, serializeSave } from '../save/game';
import { testCatalog } from '../testing/catalog';
import { worldSnapshot } from '../testing/golden';
import { LEGS_OUT, LEGS_STOWED, legLander, overLumen } from '../testing/landers';
import { testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { contactShape, legTipAngleRad, massProps, standingHeightM } from '../vessel/massProps';
import { vesselDragAreas } from './advanceVessel';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { flightReadouts } from './readouts';
import { activeVessel, type LegsState, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpToIndex } from './warp';

/** Milestone 3, step 5: ground contact with landing legs, which deploy and stow. */

const catalog = testCatalog();
const sim = testSim();
const lumen = getBody(sim.bodies, 'lumen');
const tuning = sim.catalog.tuning;

const lander = legLander;

const OUT: LegsState = LEGS_OUT;
const STOWED: LegsState = LEGS_STOWED;

/** Steps until the vessel lands or is lost, returning every event. */
function untilDown(world: WorldState, commandsAt: (step: number) => Parameters<typeof stepWorld>[1] = () => []): { world: WorldState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  for (let step = 0; step < 60 * 120; step += 1) {
    const result = stepWorld(world, commandsAt(step), sim);
    world = result.world;
    events.push(...result.events);
    const vessel = activeVessel(world);
    if (!vessel || vessel.motion.kind === 'landed') break;
  }
  return { world, events };
}

const outcome = (events: SimEvent[]) => events.find((event) => event.type === 'landed' || event.type === 'destroyed');

describe('landing legs and ground contact', () => {
  it('touches first with its feet when the legs are out, and with its engine when they are stowed', () => {
    const assembly = assemble(lander(), catalog);
    const props = massProps(assembly, {});
    const r = { x: 0, y: lumen.radiusM + 10 };
    expect(lowestCorner(lumen, r, Math.PI / 2, contactShape(assembly, props, true)).partId).toMatch(/^leg-/);
    expect(lowestCorner(lumen, r, Math.PI / 2, contactShape(assembly, props, false)).partId).toBe('engine');
    // Mounted at the tank's foot, the feet reach 2.08 m below it (2.6 m before the 2026-11-30 0.8 scale): 0.83 m below the
    // 1.25 m Engine A.
    expect(standingHeightM(assembly, props, true) - standingHeightM(assembly, props, false)).toBeCloseTo(2.08 - 1.25, 12);
  });

  it('survives a 12 m/s touchdown on legs that destroys a lander on its engine', () => {
    const fast = { descentMS: 11.5 };
    expect(outcome(untilDown(overLumen(lander(), OUT, fast)).events)).toMatchObject({ type: 'landed' });
    const without = outcome(untilDown(overLumen(lander(false), STOWED, fast)).events);
    expect(without).toMatchObject({ type: 'destroyed', cause: 'vertical speed' });
    // Legs stowed: the engine takes the blow, and it is lost too.
    expect(outcome(untilDown(overLumen(lander(), STOWED, fast)).events)).toMatchObject({ type: 'destroyed' });
  });

  it('survives a 25° touchdown on a wide stance, which tips over without legs', () => {
    const assembly = assemble(lander(), catalog);
    const tipRad = legTipAngleRad(assembly, massProps(assembly, { tank: Math.PI * 0.625 ** 2 * 2 * 1000 }))!;
    expect(tipRad).toBeGreaterThan((25 * Math.PI) / 180);
    expect(tipRad).toBeLessThan(tuning.legs.maxTiltRad);
    const tilted = { descentMS: 2, tiltRad: (25 * Math.PI) / 180 };
    expect(outcome(untilDown(overLumen(lander(), OUT, tilted)).events)).toMatchObject({ type: 'landed' });
    // Without legs it is no longer destroyed for the tilt alone (2026-12-12, as in KSP): it tips over and comes to rest on its side.
    const bare = untilDown(overLumen(lander(false), STOWED, tilted));
    expect(outcome(bare.events)).toMatchObject({ type: 'landed' });
    expect(Math.abs((activeVessel(bare.world)!.motion as { tiltRad: number }).tiltRad)).toBeGreaterThan(1);
  });

  it('reports a too-fast landing at 25° on legs as too fast, not as tilt', () => {
    const tooFast = { descentMS: 16, tiltRad: (25 * Math.PI) / 180 };
    expect(outcome(untilDown(overLumen(lander(), OUT, tooFast)).events)).toMatchObject({ type: 'destroyed', cause: 'vertical speed' });
  });

  it('a lander deploys its legs on the way down and lands upright where it would tip over without them', () => {
    // Dropped from 15 m it meets the ground at about 7 m/s (2026-12-12: from 30 m at 3 m/s, 10 m/s on one sprung foot tips it over).
    const start = (blueprint: Blueprint) => overLumen(blueprint, STOWED, { gapM: 15, descentMS: 0, tiltRad: 0.4 });
    const pressG = (step: number) => (step === 0 ? [{ type: 'toggleLegs' as const }] : []);
    const withLegs = untilDown(start(lander()), pressG);
    expect(withLegs.events.map((event) => event.type)).toContain('legsMoving');
    expect(outcome(withLegs.events)).toMatchObject({ type: 'landed' });
    expect(Math.abs((activeVessel(withLegs.world)!.motion as { tiltRad: number }).tiltRad)).toBeLessThan(0.2);
    // Without legs it is no longer destroyed outright (2026-12-12): it falls over onto its side, or breaks a part doing so.
    const bare = untilDown(start(lander(false)));
    const vessel = activeVessel(bare.world);
    expect(vessel === undefined || Math.abs((vessel.motion as { tiltRad?: number }).tiltRad ?? 0) > 1).toBe(true);
  });
});

describe('deploying and stowing', () => {
  it('counts the legs as out only once they have swung all the way', () => {
    let world = overLumen(lander(), STOWED, { gapM: 5000, descentMS: 0 });
    world = stepWorld(world, [{ type: 'toggleLegs' }], sim).world;
    const legsAt = () => flightReadouts(activeVessel(world)!, world.timeS, sim).legs;
    expect(legsAt()).toBe('moving');
    while (world.timeS - activeVessel(world)!.legs.changedAtS! < tuning.legs.deployTimeS - 0.02) world = stepWorld(world, [], sim).world;
    expect(legsAt()).toBe('moving');
    for (let step = 0; step < 3; step += 1) world = stepWorld(world, [], sim).world;
    expect(legsAt()).toBe('out');
  });

  it('refuses to move the legs while landed, and does nothing for a vessel without legs', () => {
    const { world } = untilDown(overLumen(lander(), OUT));
    const refused = stepWorld(world, [{ type: 'toggleLegs' }], sim);
    expect(refused.events.map((event) => event.type)).toContain('legsRefused');
    expect(activeVessel(refused.world)!.legs).toEqual(OUT);
    const none = stepWorld(overLumen(lander(false), STOWED, { gapM: 5000 }), [{ type: 'toggleLegs' }], sim);
    expect(none.events).toEqual([]);
    expect(activeVessel(none.world)!.legs).toEqual(STOWED);
  });

  it('settles legs caught mid-swing at touchdown, and they never move under the landed vessel', () => {
    // Pressed half a second before touchdown: they cannot be out in time.
    const start = overLumen(lander(), STOWED, { gapM: 2.4, descentMS: 5 });
    const { world: landedWorld, events } = untilDown(start, (step) => (step === 0 ? [{ type: 'toggleLegs' }] : []));
    expect(outcome(events)).toMatchObject({ type: 'landed' });
    let world = landedWorld;
    // Caught mid-swing when it touches the ground, the legs stay where they count, stowed (2026-12-13: at the touch, since landing
    // is now only a label and changes nothing), so they never spring out under the vessel.
    expect(activeVessel(world)!.legs).toEqual({ deployed: false, changedAtS: null });
    const lowest = () => {
      const vessel = activeVessel(world)!;
      const assembly = assemble(vessel.blueprint, catalog);
      const { r, angleRad } = vesselKinematics(vessel, world.timeS, sim);
      // Milestone LF: against the ground there (Lumen has low hills).
      return lowestCorner(lumen, r, angleRad, contactShape(assembly, massProps(assembly, vessel.propellant), vessel.legs.deployed), bodyRotationAt(lumen, world.timeS)).altitudeM;
    };
    // Within a centimetre: an upright landed vessel on one of Lumen's gentle slopes floats a corner 0.6 m off the axis by about
    // slope × 0.6 m (before terrain: within a few micrometres); one that keeps a touchdown tilt (2026-12-12) rests that corner on it.
    // On its feet, squashed by its weight (a few centimetres on Lumen), or resting on a hard corner (a few millimetres in).
    expect(Math.abs(lowest())).toBeLessThan(0.05);
    // Landed is only a label over continuing physics (2026-12-13), so let what is left of the settling finish first.
    for (let step = 0; step < 300; step += 1) world = tickWorld(world, [], sim).world;
    const settled = lowest();
    const before = activeVessel(world)!.motion;
    world = tickWorld(world, [{ type: 'setWarp', index: warpToIndex(tuning) }], sim).world;
    for (let step = 0; step < 30; step += 1) world = tickWorld(world, [], sim).world;
    // It does not move under the vessel: the same height after standing and warping.
    expect(Math.abs(lowest() - settled)).toBeLessThan(5e-6);
    // Warp pins it where it stood: the same spot on the ground, without the live position and velocity.
    const { r: _r, v: _v, ...pinned } = before as typeof before & { r?: unknown; v?: unknown };
    const after = activeVessel(world)!.motion;
    expect(after).not.toHaveProperty('r');
    expect(after).toMatchObject({ ...pinned, longitudeRad: expect.closeTo((pinned as { longitudeRad: number }).longitudeRad, 9) });
  });

  it('adds the legs’ faces to the end-on drag only while they are out', () => {
    const assembly = assemble(lander(), catalog);
    const out = vesselDragAreas(assembly, 1, { status: 'stowed' }, 0, 2, true);
    const stowed = vesselDragAreas(assembly, 1, { status: 'stowed' }, 0, 2, false);
    // The leg: 0.375 m wide, drag coefficients 0.9375 nose-first and 1.25 tail-first.
    const face = (Math.PI / 4) * 0.375 ** 2;
    expect(out.noseFirstM2 - stowed.noseFirstM2).toBeCloseTo(2 * 0.9375 * face, 12);
    expect(out.tailFirstM2 - stowed.tailFirstM2).toBeCloseTo(2 * 1.25 * face, 12);
    expect(out.sideM2).toBe(stowed.sideM2);
  });

  it('a save taken while the legs swing loads and flies on bit-for-bit', () => {
    let world = stepWorld(overLumen(lander(), STOWED, { gapM: 5000, descentMS: 0 }), [{ type: 'toggleLegs' }], sim).world;
    world = stepWorld(world, [], sim).world;
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, catalog))), catalog, 'test').world;
    expect(loaded).toEqual(world);
    let copy = loaded;
    for (let step = 0; step < 240; step += 1) {
      world = stepWorld(world, [], sim).world;
      copy = stepWorld(copy, [], sim).world;
    }
    expect(worldSnapshot(copy)).toEqual(worldSnapshot(world));
    expect(activeVessel(copy)!.legs).toEqual(activeVessel(world)!.legs);
  });

  it('lifts off from its legs', () => {
    let { world } = untilDown(overLumen(lander(), OUT));
    const first = stepWorld(world, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], sim);
    world = first.world;
    const events: string[] = first.events.map((event) => event.type);
    for (let step = 0; step < 60; step += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      events.push(...result.events.map((event) => event.type));
    }
    expect(events).toContain('liftoff');
    expect(activeVessel(world)!.motion.kind).toBe('physics');
  });
});
