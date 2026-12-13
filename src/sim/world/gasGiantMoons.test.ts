import { describe, expect, it } from 'vitest';
import { placeOf } from '../career/experiments';
import { bodyStateAt, getBody } from '../bodies/system';
import { predictPatches } from '../orbit/patches';
import { starterRocket } from '../testing/catalog';
import { capsuleOnly, testSim } from '../testing/sim';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import { flightReadouts } from './readouts';
import { findScenario } from './scenarios';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { stepWorld } from './step';

/** The gas giants' moons (2026-12-13): Squall and Gale round Tempest, Rime and Veil round Titanus, Glint round Aster. */
const sim = testSim();
const MOONS = [
  ['squall', 'tempest'],
  ['gale', 'tempest'],
  ['rime', 'titanus'],
  ['veil', 'titanus'],
  ['glint', 'aster'],
] as const;
/** Titanus's rings reach 2.32 radii (`render/mapView/gasGiantMap.ts`); its moons orbit outside them. */
const TITANUS_RING_OUTER_RATIO = 2.32;

function run(world: WorldState, steps: number): { world: WorldState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  let current = world;
  for (let i = 0; i < steps; i += 1) {
    const result = stepWorld(current, [], sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

/**
 * A half-ellipse from a low orbit round `parentId` (200 km above its air) out to where `moonId` will be when the vessel gets
 * there, flying the way the moon orbits.
 */
function transferTo(moonId: string, parentId: string) {
  const parent = getBody(sim.bodies, parentId);
  const moon = getBody(sim.bodies, moonId);
  const start = bodyStateAt(moon, 0);
  const sense = Math.sign(start.r.x * start.v.y - start.r.y * start.v.x);
  const r1 = parent.radiusM + (parent.atmosphere?.topAltitudeM ?? 0) + 200_000;
  const r2 = Math.hypot(start.r.x, start.r.y);
  const a = (r1 + r2) / 2;
  const halfS = Math.PI * Math.sqrt(a ** 3 / parent.mu);
  const there = bodyStateAt(moon, halfS).r;
  const departure = Math.atan2(there.y, there.x) + Math.PI;
  const speedMS = Math.sqrt(parent.mu * (2 / r1 - 1 / a));
  return {
    r: { x: r1 * Math.cos(departure), y: r1 * Math.sin(departure) },
    v: { x: -sense * speedMS * Math.sin(departure), y: sense * speedMS * Math.cos(departure) },
  };
}

describe('the gas giants have moons', () => {
  it('Tempest has Squall and Gale, Titanus has Rime and Veil, Aster has Glint', () => {
    expect(getBody(sim.bodies, 'tempest').childIds).toEqual(['squall', 'gale']);
    expect(getBody(sim.bodies, 'titanus').childIds).toEqual(['rime', 'veil']);
    expect(getBody(sim.bodies, 'aster').childIds).toEqual(['glint']);
  });

  it.each(MOONS)('%s orbits clear of its planet’s air and rings, with a sphere of influence inside the planet’s', (id, parentId) => {
    const moon = getBody(sim.bodies, id);
    const parent = getBody(sim.bodies, parentId);
    const def = sim.catalog.bodies[id]!;
    const periapsisM = def.orbit!.semiMajorAxisM * (1 - def.orbit!.eccentricity);
    const keepOutM = Math.max(parent.radiusM + (parent.atmosphere?.topAltitudeM ?? 0), parentId === 'titanus' ? TITANUS_RING_OUTER_RATIO * parent.radiusM : 0);
    expect(periapsisM - moon.soiRadiusM).toBeGreaterThan(keepOutM);
    expect(def.orbit!.semiMajorAxisM * (1 + def.orbit!.eccentricity) + moon.soiRadiusM).toBeLessThan(parent.soiRadiusM / 10);
    expect(moon.soiRadiusM).toBeGreaterThan(2 * moon.radiusM);
    expect(def.tidallyLocked).toBe(true);
  });

  it('the two moons of each planet stay well apart', () => {
    const gap = (inner: string, outer: string) => {
      const a = getBody(sim.bodies, inner);
      const b = getBody(sim.bodies, outer);
      const aDef = sim.catalog.bodies[inner]!.orbit!;
      const bDef = sim.catalog.bodies[outer]!.orbit!;
      return bDef.semiMajorAxisM * (1 - bDef.eccentricity) - b.soiRadiusM - (aDef.semiMajorAxisM * (1 + aDef.eccentricity) + a.soiRadiusM);
    };
    expect(gap('squall', 'gale')).toBeGreaterThan(10_000_000);
    expect(gap('rime', 'veil')).toBeGreaterThan(10_000_000);
  });

  it('Glint orbits Aster backwards, like Triton', () => {
    const glint = bodyStateAt(getBody(sim.bodies, 'glint'), 0);
    const tempest = bodyStateAt(getBody(sim.bodies, 'tempest'), 0);
    const spin = (s: typeof glint) => Math.sign(s.r.x * s.v.y - s.r.y * s.v.x);
    expect(spin(glint)).toBe(-spin(tempest));
  });

  it('Veil has air thick enough for parachutes; the others have none', () => {
    expect(getBody(sim.bodies, 'veil').atmosphere?.seaLevelPressurePa).toBeGreaterThan(101_325);
    for (const id of ['squall', 'gale', 'rime', 'glint']) expect(getBody(sim.bodies, id).atmosphere).toBeNull();
  });
});

describe.each(MOONS)('%s', (id, parentId) => {
  const moon = getBody(sim.bodies, id);

  it('a transfer from a low orbit round its planet is predicted to enter its sphere of influence', () => {
    const state = transferTo(id, parentId);
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), parentId, state, 0, sim).world;
    const patches = predictPatches(state, parentId, 0, sim.bodies, {
      clearanceM: groundClearanceM(activeVessel(world)!, sim),
      searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
      maxPatches: sim.catalog.tuning.maxPredictedPatches,
    });
    expect(patches[0]!.end).toBe('soiEntry');
    expect(patches[1]!.bodyId).toBe(id);
  });

  it('a rocket standing on its ground stays standing and can do science there', () => {
    const { world, events } = run(findScenario(`landed-${id}`).build(sim, starterRocket()), 600);
    const vessel = activeVessel(world)!;
    expect(vessel.motion.kind).toBe('landed');
    expect(vessel.bodyId).toBe(id);
    expect(events.filter((event) => event.type === 'destroyed' || event.type === 'soiChanged')).toEqual([]);
    expect(flightReadouts(vessel, world.timeS, sim).landed).toBe(true);
    const place = placeOf(vessel, world, sim);
    expect(place?.situation).toBe(`${id}:landed`);
    expect(place?.regionId).not.toBeNull();
  });

  it('a low circular orbit stays round it for ten minutes of physics', () => {
    const start = findScenario(`orbit-${id}`).build(sim, starterRocket());
    const radius0 = Math.hypot(...(Object.values(vesselKinematics(activeVessel(start)!, 0, sim).r) as [number, number]));
    const { world, events } = run(start, 600);
    const vessel = activeVessel(world)!;
    const r = vesselKinematics(vessel, world.timeS, sim).r;
    expect(vessel.bodyId).toBe(id);
    expect(events.filter((event) => event.type === 'destroyed' || event.type === 'soiChanged')).toEqual([]);
    expect(Math.abs(Math.hypot(r.x, r.y) - radius0) / radius0).toBeLessThan(1e-6);
    expect(radius0).toBeLessThan(moon.soiRadiusM);
  });
});
