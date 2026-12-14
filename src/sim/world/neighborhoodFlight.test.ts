import { describe, expect, it } from 'vitest';
import { bodyRootStateAt, buildBodySystem, getBody } from '../bodies/system';
import type { BodyDef } from '../data/bodySchema';
import { findNextEvent } from '../orbit/events';
import { propagateKepler } from '../orbit/kepler';
import { predictPatches } from '../orbit/patches';
import { lineSphereEntryS } from '../orbit/spaceEvents';
import { capsuleOnly, testSim } from '../testing/sim';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { groundClearanceM, toRails } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpLevels } from './warp';

/**
 * Milestone N step N2: straight lines between the stars, leaving Halcyon's sphere into the Neighborhood and entering another
 * star's. Cinder arrives in step N6; these tests use a star of their own ("Beacon"), close by so the coasts stay short.
 */
const base = testSim();
const beaconDef: BodyDef = {
  ...base.catalog.bodies['halcyon']!,
  id: 'beacon',
  name: 'Beacon',
  position: { xM: 5e12, yM: 1e11 },
  soiRadiusM: 5e11,
  gravParamM3S2: 1.6e17,
  radiusM: 1.05e7,
};
const sim: SimContext = { catalog: base.catalog, bodies: buildBodySystem([...base.catalog.bodyList, beaconDef]) };
const HALCYON_EDGE = 2e12;
const TOP_RAILS = warpLevels(sim.catalog.tuning).length - 1;

const spawn = (bodyId: string, r: { x: number; y: number }, v: { x: number; y: number }, s: SimContext = sim): WorldState =>
  spawnInFlight(emptyWorld(), capsuleOnly(), bodyId, { r, v }, 0, s).world;

/** Position and velocity relative to the Neighborhood's origin. */
function inRoot(vessel: VesselState, timeS: number) {
  const body = bodyRootStateAt(sim.bodies, vessel.bodyId, timeS);
  const { r, v } = vesselKinematics(vessel, timeS, sim);
  return { r: { x: body.r.x + r.x, y: body.r.y + r.y }, v: { x: body.v.x + v.x, y: body.v.y + v.y } };
}

function run(world: WorldState, ticks: number, step: (w: WorldState) => { world: WorldState; events: readonly SimEvent[] }) {
  const events: SimEvent[] = [];
  let current = world;
  for (let i = 0; i < ticks && activeVessel(current); i += 1) {
    const result = step(current);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

describe('straight lines', () => {
  it('with no gravity a coast is r + v·t, exactly', () => {
    const state = { r: { x: 3.2e15, y: -1.1e14 }, v: { x: -2e6, y: 37.5 } };
    expect(propagateKepler(state, 0, 1.7e6)).toEqual({ r: { x: 3.2e15 + -2e6 * 1.7e6, y: -1.1e14 + 37.5 * 1.7e6 }, v: state.v });
    expect(propagateKepler(state, 0, 0)).toBe(state);
  });

  it('a line enters a sphere when the hand calculation says', () => {
    // From (−10, 4) going +x at 1 m/s, a sphere of radius 5 at the origin is met where x² + 16 = 25: x = −3, after 7 s.
    expect(lineSphereEntryS({ r: { x: -10, y: 4 }, v: { x: 1, y: 0 } }, { x: 0, y: 0 }, 5)).toBe(7);
    // The same at Cinder's scale: 4×10¹⁵ m out at 2,000 km/s toward a 5×10¹¹ m sphere.
    const t = lineSphereEntryS({ r: { x: -4e15, y: 0 }, v: { x: 2e6, y: 0 } }, { x: 0, y: 0 }, 5e11)!;
    expect(t).toBeCloseTo((4e15 - 5e11) / 2e6, 3);
    // Missing it, moving away from it, or already inside going in.
    expect(lineSphereEntryS({ r: { x: -10, y: 6 }, v: { x: 1, y: 0 } }, { x: 0, y: 0 }, 5)).toBeNull();
    expect(lineSphereEntryS({ r: { x: -10, y: 0 }, v: { x: -1, y: 0 } }, { x: 0, y: 0 }, 5)).toBeNull();
    expect(lineSphereEntryS({ r: { x: -1, y: 0 }, v: { x: 1, y: 0 } }, { x: 0, y: 0 }, 5)).toBe(0);
  });

  it('in the Neighborhood with no star ahead there is no event, and rails warp coasts on', () => {
    const space = getBody(sim.bodies, 'neighborhood');
    const away = { r: { x: -3e12, y: 0 }, v: { x: -2e6, y: 0 } };
    expect(findNextEvent(away, space, 0, sim.bodies, { clearanceM: 1, searchOrbits: 3 })).toEqual({ event: null, closest: null });
    const start = spawn('neighborhood', away.r, away.v);
    let world: WorldState = { ...start, vessels: [toRails(activeVessel(start)!, 0)] };
    world = tickWorld(world, [{ type: 'setWarp', index: TOP_RAILS }], sim).world;
    const { world: after, events } = run(world, 200, (w) => tickWorld(w, [], sim));
    expect(events.filter((event) => event.type !== 'warpStopped' && event.type !== 'warpRefused')).toEqual([]);
    const vessel = activeVessel(after)!;
    expect(vessel.bodyId).toBe('neighborhood');
    const at = vesselKinematics(vessel, after.timeS, sim);
    expect(at.r.x).toBeCloseTo(-3e12 - 2e6 * after.timeS, -2);
    expect(at.r.y).toBe(0);
  });

  it('a vessel in the Neighborhood in physics flies straight, with finite numbers', () => {
    const { world, events } = run(spawn('neighborhood', { x: -3e12, y: 2e11 }, { x: -1000, y: 50 }), 600, (w) => stepWorld(w, [], sim));
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
    const { r, v } = vesselKinematics(activeVessel(world)!, world.timeS, sim);
    expect(v).toEqual({ x: -1000, y: 50 });
    expect(r.x).toBeCloseTo(-3e12 - 1000 * world.timeS, -1);
    expect(Number.isFinite(r.y)).toBe(true);
  });
});

describe('leaving Halcyon and arriving at another star', () => {
  it('in physics: out of Halcyon’s sphere into the Neighborhood, once, with no jump', () => {
    const start = spawn('halcyon', { x: HALCYON_EDGE - 50_000, y: 0 }, { x: 2e6, y: 1e4 });
    const before = inRoot(activeVessel(start)!, 0);
    const { world, events } = run(start, 30, (w) => stepWorld(w, [], sim));
    const changes = events.filter((event) => event.type === 'soiChanged');
    expect(changes).toEqual([expect.objectContaining({ fromBodyId: 'halcyon', toBodyId: 'neighborhood' })]);
    const after = inRoot(activeVessel(world)!, world.timeS);
    const expectedX = before.r.x + 2e6 * world.timeS;
    expect(Math.abs(after.r.x - expectedX)).toBeLessThan(1);
    expect(Math.hypot(after.v.x - before.v.x, after.v.y - before.v.y)).toBeLessThan(1e-3);
  });

  it('in physics: into Beacon’s sphere, with no jump', () => {
    const beacon = getBody(sim.bodies, 'beacon');
    const start = spawn('neighborhood', { x: 5e12 - beacon.soiRadiusM - 50_000, y: 1e11 }, { x: 2e6, y: 0 });
    const before = inRoot(activeVessel(start)!, 0);
    const { world, events } = run(start, 30, (w) => stepWorld(w, [], sim));
    expect(events.filter((event) => event.type === 'soiChanged')).toEqual([expect.objectContaining({ fromBodyId: 'neighborhood', toBodyId: 'beacon' })]);
    const vessel = activeVessel(world)!;
    expect(vessel.bodyId).toBe('beacon');
    const after = inRoot(vessel, world.timeS);
    // Beacon's pull over half a second (about 0.6 m/s² there) moves it by well under a metre.
    expect(Math.abs(after.r.x - (before.r.x + 2e6 * world.timeS))).toBeLessThan(1);
    expect(Math.abs(after.r.y - before.r.y)).toBeLessThan(1);
  });

  it('on rails, the predicted patches match the flight across both hand-offs', () => {
    const start = spawn('halcyon', { x: HALCYON_EDGE - 5e9, y: 0 }, { x: 2e6, y: 4e4 });
    const vessel = activeVessel(start)!;
    const options = {
      clearanceM: groundClearanceM(vessel, sim),
      searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
      maxPatches: sim.catalog.tuning.maxPredictedPatches,
    };
    const patches = predictPatches(vesselKinematics(vessel, 0, sim), 'halcyon', 0, sim.bodies, options);
    expect(patches.slice(0, 3).map((patch) => [patch.bodyId, patch.end])).toEqual([
      ['halcyon', 'soiExit'],
      ['neighborhood', 'soiEntry'],
      ['beacon', expect.any(String)],
    ]);

    let world: WorldState = { ...start, vessels: [toRails(vessel, 0)] };
    const changes: SimEvent[] = [];
    let states: { r: { x: number; y: number }; v: { x: number; y: number } }[] = [];
    for (let tick = 0; tick < 5000 && changes.length < 2; tick += 1) {
      const result = tickWorld(world, tick === 0 ? [{ type: 'setWarp', index: TOP_RAILS }] : [], sim);
      world = result.world;
      for (const event of result.events) {
        if (event.type !== 'soiChanged') continue;
        changes.push(event);
        states = [...states, vesselKinematics(activeVessel(world)!, event.timeS, sim)];
      }
    }
    expect(changes.map((event) => event.type === 'soiChanged' && event.toBodyId)).toEqual(['neighborhood', 'beacon']);
    for (const index of [0, 1]) {
      const patch = patches[index + 1]!;
      expect(changes[index]!.timeS).toBeCloseTo(patch.startS, 3);
      expect(Math.hypot(states[index]!.r.x - patch.state.r.x, states[index]!.r.y - patch.state.r.y)).toBeLessThan(1);
      expect(Math.hypot(states[index]!.v.x - patch.state.v.x, states[index]!.v.y - patch.state.v.y)).toBeLessThan(1e-3);
    }
    // Rails positions are continuous across the hand-off: the vessel sits on Beacon's sphere edge.
    expect(Math.abs(Math.hypot(states[1]!.r.x, states[1]!.r.y) - 5e11)).toBeLessThan(1);
  });
});

describe('an old save with a vessel beyond Halcyon’s new sphere', () => {
  const FAR = 2.5e12;
  it.each([
    ['outward', 1],
    ['inward', -1],
  ])('moving %s, in physics and on rails, is carried on, never lost', (_name, sign) => {
    for (const rails of [false, true]) {
      const start = spawn('halcyon', { x: FAR, y: 0 }, { x: sign * 4e4, y: 2e3 }, base);
      let world: WorldState = rails ? { ...start, vessels: [toRails(activeVessel(start)!, 0)] } : start;
      if (rails) world = tickWorld(world, [{ type: 'setWarp', index: TOP_RAILS }], base).world;
      const { world: after, events } = run(world, 300, (w) => tickWorld(w, [], base));
      expect(activeVessel(after)).toBeDefined();
      expect(events.filter((event) => event.type === 'destroyed' || event.type === 'lostUnattended')).toEqual([]);
      const body = activeVessel(after)!.bodyId;
      if (sign === 1) expect(body).toBe('neighborhood');
      else expect(['halcyon', 'neighborhood']).toContain(body);
    }
  });
});
