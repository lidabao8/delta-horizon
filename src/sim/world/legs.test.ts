import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { parseBlueprint } from '../data/blueprintSchema';
import { lowestCorner } from '../flight/contact';
import { deserializeSave, serializeSave } from '../save/game';
import { testCatalog } from '../testing/catalog';
import { worldSnapshot } from '../testing/golden';
import { testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { contactShape, legTipAngleRad, massProps, standingHeightM } from '../vessel/massProps';
import { vesselDragAreas } from './advanceVessel';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { flightReadouts } from './readouts';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type LegsState, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpLevels } from './warp';

/** Milestone 3, step 5: ground contact with landing legs, which deploy and stow. */

const catalog = testCatalog();
const sim = testSim();
const lumen = getBody(sim.bodies, 'lumen');
const tuning = sim.catalog.tuning;

/** A lander: capsule, 1.25 m × 2 m tank and Engine A at 10%, with a leg on each side of the tank's foot. */
function lander(withLegs = true): Blueprint {
  const legs = withLegs
    ? [
        { id: 'leg-l', partId: 'landing-leg', mirror: 'leg-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: 2 } },
        { id: 'leg-r', partId: 'landing-leg', mirror: 'leg-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: 2 } },
      ]
    : [];
  return parseBlueprint(
    {
      formatVersion: 2,
      name: withLegs ? 'Legged lander' : 'Lander',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'engine', partId: 'engine-a', params: { thrustLimit: 0.1 }, attachedTo: { instanceId: 'tank', node: 'bottom' } },
        ...legs,
      ],
    },
    'lander',
  );
}

/**
 * The lander over Lumen with its lowest point `gapM` above the ground, coming
 * down at `descentMS`, nose `tiltRad` off vertical, legs as given, SAS off.
 */
function overLumen(blueprint: Blueprint, legs: LegsState, { gapM = 0.05, descentMS = 5, tiltRad = 0 } = {}): WorldState {
  const assembly = assemble(blueprint, catalog);
  const props = massProps(assembly, Object.fromEntries(assembly.allParts.filter((p) => p.propellantCapacityKg > 0).map((p) => [p.instanceId, p.propellantCapacityKg])));
  const longitudeRad = 0.3;
  // Tilted, a corner sits lower than the base: start a little higher so the gap is to that corner.
  const standM = standingHeightM(assembly, props, legs.deployed) + gapM + 2 * Math.sin(Math.abs(tiltRad));
  const state = surfaceStateAt(lumen, longitudeRad, 0, standM);
  const radiusM = Math.hypot(state.r.x, state.r.y);
  const up = { x: state.r.x / radiusM, y: state.r.y / radiusM };
  const world = spawnInFlight(
    emptyWorld(),
    blueprint,
    'lumen',
    { r: state.r, v: { x: state.v.x - descentMS * up.x, y: state.v.y - descentMS * up.y } },
    Math.atan2(state.r.y, state.r.x) + tiltRad,
    sim,
  ).world;
  return { ...world, vessels: [{ ...activeVessel(world)!, legs, sasMode: 'off' }] };
}

const OUT: LegsState = { deployed: true, changedAtS: null };
const STOWED: LegsState = { deployed: false, changedAtS: null };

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
    // Mounted at the tank's foot, the feet reach 2.6 m below it: 1.1 m below Engine A.
    expect(standingHeightM(assembly, props, true) - standingHeightM(assembly, props, false)).toBeCloseTo(1.1, 12);
  });

  it('survives a 12 m/s touchdown on legs that destroys a lander on its engine', () => {
    const fast = { descentMS: 11.5 };
    expect(outcome(untilDown(overLumen(lander(), OUT, fast)).events)).toMatchObject({ type: 'landed' });
    const without = outcome(untilDown(overLumen(lander(false), STOWED, fast)).events);
    expect(without).toMatchObject({ type: 'destroyed', cause: 'vertical speed' });
    // Legs stowed: the engine takes the blow, and it is lost too.
    expect(outcome(untilDown(overLumen(lander(), STOWED, fast)).events)).toMatchObject({ type: 'destroyed' });
  });

  it('survives a 25° touchdown on a wide stance, which is lost without legs', () => {
    const assembly = assemble(lander(), catalog);
    const tipRad = legTipAngleRad(assembly, massProps(assembly, { tank: Math.PI * 0.625 ** 2 * 2 * 1000 }))!;
    expect(tipRad).toBeGreaterThan((25 * Math.PI) / 180);
    expect(tipRad).toBeLessThan(tuning.legs.maxTiltRad);
    const tilted = { descentMS: 2, tiltRad: (25 * Math.PI) / 180 };
    expect(outcome(untilDown(overLumen(lander(), OUT, tilted)).events)).toMatchObject({ type: 'landed' });
    expect(outcome(untilDown(overLumen(lander(false), STOWED, tilted)).events)).toMatchObject({ type: 'destroyed', cause: 'tilt' });
  });

  it('reports a too-fast landing at 25° on legs as too fast, not as tilt', () => {
    const tooFast = { descentMS: 16, tiltRad: (25 * Math.PI) / 180 };
    expect(outcome(untilDown(overLumen(lander(), OUT, tooFast)).events)).toMatchObject({ type: 'destroyed', cause: 'vertical speed' });
  });

  it('a lander deploys its legs on the way down and lands where it would be lost without them', () => {
    const start = (blueprint: Blueprint) => overLumen(blueprint, STOWED, { gapM: 30, descentMS: 3, tiltRad: 0.4 });
    const pressG = (step: number) => (step === 0 ? [{ type: 'toggleLegs' as const }] : []);
    const withLegs = untilDown(start(lander()), pressG);
    expect(withLegs.events.map((event) => event.type)).toContain('legsMoving');
    expect(outcome(withLegs.events)).toMatchObject({ type: 'landed' });
    expect(outcome(untilDown(start(lander(false))).events)).toMatchObject({ type: 'destroyed' });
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

  it('settles legs caught mid-swing at touchdown: stowed, and they never move under the landed vessel', () => {
    // Pressed half a second before touchdown: they cannot be out in time.
    const start = overLumen(lander(), STOWED, { gapM: 2.4, descentMS: 5 });
    const { world: landedWorld, events } = untilDown(start, (step) => (step === 0 ? [{ type: 'toggleLegs' }] : []));
    expect(outcome(events)).toMatchObject({ type: 'landed' });
    let world = landedWorld;
    expect(activeVessel(world)!.legs).toEqual(STOWED);
    const lowest = () => {
      const vessel = activeVessel(world)!;
      const assembly = assemble(vessel.blueprint, catalog);
      const { r, angleRad } = vesselKinematics(vessel, world.timeS, sim);
      return lowestCorner(lumen, r, angleRad, contactShape(assembly, massProps(assembly, vessel.propellant), false)).altitudeM;
    };
    const longitude = (activeVessel(world)!.motion as { longitudeRad: number }).longitudeRad;
    // Within a few micrometres: Lumen's curve lifts the engine's corner, 0.6 m off the axis, by about 1 µm.
    expect(Math.abs(lowest())).toBeLessThan(5e-6);
    for (let step = 0; step < 300; step += 1) world = tickWorld(world, [], sim).world;
    world = tickWorld(world, [{ type: 'setWarp', index: warpLevels(tuning).length - 1 }], sim).world;
    for (let step = 0; step < 30; step += 1) world = tickWorld(world, [], sim).world;
    expect(Math.abs(lowest())).toBeLessThan(5e-6);
    expect(activeVessel(world)!.motion).toEqual({ kind: 'landed', longitudeRad: longitude });
  });

  it('adds the legs’ faces to the end-on drag only while they are out', () => {
    const assembly = assemble(lander(), catalog);
    const out = vesselDragAreas(assembly, 1, { status: 'stowed' }, 0, 2, true);
    const stowed = vesselDragAreas(assembly, 1, { status: 'stowed' }, 0, 2, false);
    const face = (Math.PI / 4) * 0.4 ** 2;
    expect(out.noseFirstM2 - stowed.noseFirstM2).toBeCloseTo(2 * 0.6 * face, 12);
    expect(out.tailFirstM2 - stowed.tailFirstM2).toBeCloseTo(2 * 0.8 * face, 12);
    expect(out.sideM2).toBe(stowed.sideM2);
  });

  it('a save taken while the legs swing loads and flies on bit-for-bit', () => {
    let world = stepWorld(overLumen(lander(), STOWED, { gapM: 5000, descentMS: 0 }), [{ type: 'toggleLegs' }], sim).world;
    world = stepWorld(world, [], sim).world;
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }))), catalog, 'test').world;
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
