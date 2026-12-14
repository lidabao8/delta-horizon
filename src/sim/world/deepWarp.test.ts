import { describe, expect, it } from 'vitest';
import { buildBodySystem, getBody } from '../bodies/system';
import type { BodyDef } from '../data/bodySchema';
import { elementsFromState } from '../orbit/elements';
import { lineSphereEntryS } from '../orbit/spaceEvents';
import { capsuleOnly, testSim } from '../testing/sim';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { toRails } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { topRailsIndex } from './deepWarp';
import { findScenario } from './scenarios';
import { tickWorld, warpFactor, warpLevels } from './warp';

/** Milestone N step N4: the deep warp levels (10⁷×, 10⁸×), offered only between the stars. */
const base = testSim();
const beaconDef: BodyDef = { ...base.catalog.bodies['halcyon']!, id: 'beacon', name: 'Beacon', position: { xM: 4e15, yM: 0 }, soiRadiusM: 5e11, gravParamM3S2: 1.6e17, radiusM: 1.05e7 };
// A tiny moon of Rust whose sphere is a few metres wide: an orbit crossing its band is searched (with a search horizon every few
// orbits) but practically never meets it.
const speckDef: BodyDef = {
  ...base.catalog.bodies['flint']!,
  id: 'speck',
  name: 'Speck',
  radiusM: 5,
  gravParamM3S2: 1,
  orbit: { semiMajorAxisM: 8.0e5, eccentricity: 0, argPeriapsisRad: 0, meanAnomalyAtEpochRad: 0, direction: 'ccw' },
};
const sim: SimContext = { catalog: base.catalog, bodies: buildBodySystem([...base.catalog.bodyList, beaconDef, speckDef]) };
const tuning = sim.catalog.tuning;
const TOP = warpLevels(tuning).length - 1;

const spawn = (world: WorldState, bodyId: string, r: { x: number; y: number }, v: { x: number; y: number }): WorldState =>
  spawnInFlight(world, capsuleOnly(), bodyId, { r, v }, world.timeS, sim).world;
const railsAll = (world: WorldState): WorldState => ({ ...world, vessels: world.vessels.map((vessel) => toRails(vessel, world.timeS)) });

describe('deep warp', () => {
  it('is offered between the stars and refused at home, where the top level stays 1,000,000×', () => {
    const rust = getBody(sim.bodies, 'rust');
    const radius = rust.radiusM + 200_000;
    const home = railsAll(spawn(emptyWorld(), 'rust', { x: radius, y: 0 }, { x: 0, y: Math.sqrt(rust.mu / radius) }));
    const atHome = tickWorld(home, [{ type: 'setWarp', index: TOP }], sim).world;
    expect(atHome.warpIndex).toBe(topRailsIndex(tuning));
    expect(warpFactor(atHome, tuning)).toBe(1e6);

    const away = railsAll(spawn(emptyWorld(), 'neighborhood', { x: 3e12, y: 0 }, { x: 2e6, y: 0 }));
    const between = tickWorld(away, [{ type: 'setWarp', index: TOP }], sim).world;
    expect(warpFactor(between, tuning)).toBe(1e8);
  });

  it('a coast to another star at 10⁸× stops exactly on its sphere and drops to the top rails level', () => {
    const start = { r: { x: 2.1e12, y: 3e10 }, v: { x: 2e6, y: 0 } };
    const entryS = lineSphereEntryS(start, { x: 4e15, y: 0 }, 5e11)!;
    let world = railsAll(spawn(emptyWorld(), 'neighborhood', start.r, start.v));
    const events: SimEvent[] = [];
    for (let tick = 0; tick < 5000 && activeVessel(world)!.bodyId === 'neighborhood'; tick += 1) {
      const result = tickWorld(world, tick === 0 ? [{ type: 'setWarp', index: TOP }] : [], sim);
      world = result.world;
      events.push(...result.events);
    }
    const change = events.find((event) => event.type === 'soiChanged');
    expect(change).toMatchObject({ fromBodyId: 'neighborhood', toBodyId: 'beacon' });
    expect(change!.timeS).toBeCloseTo(entryS, 3);
    expect(events).toContainEqual(expect.objectContaining({ type: 'warpStopped', reason: 'starSystem', bodyId: 'beacon', toFactor: 1e6 }));
    expect(world.warpIndex).toBe(topRailsIndex(tuning));
    const at = vesselKinematics(activeVessel(world)!, world.timeS, sim);
    expect(Math.abs(Math.hypot(at.r.x, at.r.y) - 5e11)).toBeLessThan(1);
  });

  it('background vessels in orbit at Rust stay on their orbits through full 10⁸× ticks, search horizons and all', () => {
    const rust = getBody(sim.bodies, 'rust');
    const radius = rust.radiusM + 200_000;
    let world = spawn(emptyWorld(), 'rust', { x: radius, y: 0 }, { x: 0, y: Math.sqrt(rust.mu / radius) });
    const probeId = world.vessels[0]!.id;
    // A second probe on a Rust orbit that crosses Speck's band: its encounter search has a horizon every few orbits.
    const rp = rust.radiusM + 200_000;
    const a = (rp + 8.5e5) / 2;
    world = spawn(world, 'rust', { x: -rp, y: 0 }, { x: 0, y: -Math.sqrt(rust.mu * (2 / rp - 1 / a)) });
    world = railsAll(spawn(world, 'neighborhood', { x: 3e12, y: 0 }, { x: 2e5, y: 1e5 }));
    world = { ...world, activeVesselId: world.vessels[2]!.id };
    world = tickWorld(world, [{ type: 'setWarp', index: TOP }], sim).world;
    expect(warpFactor(world, tuning)).toBe(1e8);
    const events: SimEvent[] = [];
    for (let tick = 0; tick < 10; tick += 1) {
      const before = world.timeS;
      const result = tickWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
      // A tick ends short only at a real event (the Cradle probe may meet Lumen), never at a search horizon.
      if (world.timeS - before < 1e8 / 60 - 1e-3) expect(result.events.length).toBeGreaterThan(0);
    }
    const probe = world.vessels.find((vessel) => vessel.id === probeId)!;
    expect(probe.bodyId).toBe('rust');
    expect(probe.motion.kind).toBe('rails');
    const el = elementsFromState(vesselKinematics(probe, world.timeS, sim), rust.mu);
    expect(el.semiMajorAxisM).toBeCloseTo(radius, -1);
    expect(events.filter((event) => event.type === 'lostUnattended' && event.vesselId === probeId)).toEqual([]);
  });

  it('a probe left at home keeps a sensible charge through 10⁸× ticks (solar cells, a battery, Cradle’s shadow)', () => {
    const home = findScenario('probe-sun').build(sim, capsuleOnly());
    const probeId = home.vessels[0]!.id;
    let world = railsAll(spawn(home, 'neighborhood', { x: 3e12, y: 0 }, { x: 2e5, y: 1e5 }));
    world = { ...world, activeVesselId: world.vessels[1]!.id };
    world = tickWorld(world, [{ type: 'setWarp', index: TOP }], sim).world;
    for (let tick = 0; tick < 10; tick += 1) {
      world = tickWorld(world, [], sim).world;
      const probe = world.vessels.find((vessel) => vessel.id === probeId)!;
      expect(probe.bodyId).toBe('cradle');
      if (probe.chargeJ !== undefined) {
        expect(Number.isFinite(probe.chargeJ)).toBe(true);
        expect(probe.chargeJ).toBeGreaterThanOrEqual(0);
      }
    }
    expect(warpFactor(world, tuning)).toBe(1e8);
  });
});
