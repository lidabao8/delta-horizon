import { describe, expect, it } from 'vitest';
import { airAt } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { FIXED_DT_S } from '../constants';
import { findNextEvent } from '../orbit/events';
import { starterRocket } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { Pilot } from '../testing/flights';
import { LEGS_STOWED, legLander, overLumen } from '../testing/landers';
import { simWithRootBody, testSim } from '../testing/sim';
import { assemble, fullPropellant } from '../vessel/assemble';
import { staged, vesselStats } from '../vessel/deltaV';
import {
  DELTA_V_CACHE_TOLERANCE_MS,
  brakingStart,
  brakingStartFor,
  cachedDeltaVLeft,
  deltaVLeft,
  fallIsNearlyVertical,
  planningReadouts,
  timeToImpact,
} from './flightPlanning';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import { flightReadouts } from './readouts';
import { spawnInFlight, spawnOnPad } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { setWarp, tickWorld } from './warp';

/** Milestone 4 step A4: Δv left, time to impact and the latest braking start. */

const sim = testSim();
const noGravity = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const cradle = getBody(sim.bodies, 'cradle');
const seaLevelPa = cradle.atmosphere!.seaLevelPressurePa;

const speedOf = (world: WorldState, context = sim): number => {
  const { v } = vesselKinematics(activeVessel(world)!, world.timeS, context);
  return Math.hypot(v.x, v.y);
};

describe('Δv left', () => {
  for (const [name, design] of [
    ['the starter rocket', starterRocket()],
    ['a booster rocket with an upper stage', boosterRocket({ upperStage: true, crossfeed: true })],
  ] as const) {
    it(`equals the builder's figures exactly on the pad: ${name}`, () => {
      const world = spawnOnPad(emptyWorld(), design, 'cradle', sim).world;
      const vessel = activeVessel(world)!;
      const builder = vesselStats(staged(design, sim.catalog), sim.catalog, {
        gravityMS2: cradle.mu / cradle.radiusM ** 2,
        seaLevelPressurePa: seaLevelPa,
      });
      const left = deltaVLeft(vessel, seaLevelPa, sim);
      expect(left.totalVacuumMS).toBe(builder.totalVacuumDeltaVMS);
      expect(left.totalHereMS).toBe(builder.totalSeaLevelDeltaVMS);
      expect(left.stageVacuumMS).toBe(builder.stages[0]!.vacuum.deltaVMS);
      expect(left.stageHereMS).toBe(builder.stages[0]!.seaLevel.deltaVMS);
    });
  }

  it('after each press of a boosted flight, matches the engineer’s remaining stages, and burning the stage gives its Δv', () => {
    const design = boosterRocket({ upperStage: true, crossfeed: true });
    const engineer = vesselStats(staged(design, sim.catalog), sim.catalog, { gravityMS2: 9.81, seaLevelPressurePa: 0 });
    const pilot = new Pilot(
      spawnInFlight(emptyWorld(), design, 'cradle', { r: { x: 0, y: 7e6 }, v: { x: 0, y: 0 } }, Math.PI / 2, noGravity).world,
      noGravity,
    );
    pilot.tick([{ type: 'setThrottle', value: 1 }]);
    const checked: number[] = [];
    let stageIndex = 0;
    for (let tick = 0; tick < 60 * 600 && pilot.flying && stageIndex < engineer.stages.length; tick += 1) {
      if (!pilot.stageDue()) {
        pilot.tick();
        continue;
      }
      pilot.tick([{ type: 'stage' }]);
      // Dropped pieces are left behind: with no gravity, the rails code (which needs some) must not pick them up.
      pilot.world = { ...pilot.world, vessels: [activeVessel(pilot.world)!] };
      if (activeVessel(pilot.world)!.nextStage > engineer.stages[engineer.stages.length - 1]!.stage + 1) break;
      const left = deltaVLeft(pilot.vessel(), 0, noGravity);
      const rows = engineer.stages.slice(stageIndex);
      const expectedTotal = rows.reduce((sum, row) => sum + row.vacuum.deltaVMS, 0);
      expect(left.totalVacuumMS).toBeCloseTo(expectedTotal, -1);
      expect(Math.abs(left.totalVacuumMS - expectedTotal) / expectedTotal).toBeLessThan(0.005);
      expect(Math.abs(left.stageVacuumMS - rows[0]!.vacuum.deltaVMS) / rows[0]!.vacuum.deltaVMS).toBeLessThan(0.005);

      // Burn the stage through in zero gravity: the speed gained is the stage's reported Δv.
      const startSpeed = speedOf(pilot.world, noGravity);
      for (let i = 0; i < 60 * 600 && !pilot.stageDue(); i += 1) pilot.tick();
      const gained = speedOf(pilot.world, noGravity) - startSpeed;
      expect(Math.abs(gained - left.stageVacuumMS) / left.stageVacuumMS).toBeLessThan(0.005);
      checked.push(left.stageVacuumMS);
      stageIndex += 1;
    }
    expect(checked.length).toBe(engineer.stages.length);
  });

  it('is none for debris', () => {
    const world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    const debris = { ...activeVessel(world)!, isDebris: true };
    expect(deltaVLeft(debris, seaLevelPa, sim)).toEqual({ stageVacuumMS: 0, stageHereMS: 0, totalVacuumMS: 0, totalHereMS: 0 });
  });

  it('from the cache never differs from a fresh computation by more than the tolerance, through an ascent', () => {
    const pilot = new Pilot(spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world, sim);
    pilot.tick([{ type: 'stage' }, { type: 'setThrottle', value: 1 }]);
    let worst = 0;
    let recomputed = 0;
    let last: unknown = null;
    for (let tick = 0; tick < 60 * 240 && pilot.flying; tick += 1) {
      pilot.tick(pilot.stageDue() ? [{ type: 'stage' }] : []);
      const vessel = pilot.vessel();
      const r = flightReadouts(vessel, pilot.world.timeS, sim);
      const here = planningReadouts(vessel, pilot.world.timeS, r, sim).deltaV;
      if (here !== last) recomputed += 1;
      last = here;
      if (tick % 20 !== 0) continue;
      // At the same pressure the readout used.
      const { r: position } = vesselKinematics(vessel, pilot.world.timeS, sim);
      const fresh = deltaVLeft(vessel, airAt(cradle, Math.hypot(position.x, position.y) - cradle.radiusM).pressurePa, sim);
      for (const key of ['stageVacuumMS', 'stageHereMS', 'totalVacuumMS', 'totalHereMS'] as const) {
        worst = Math.max(worst, Math.abs(here![key] - fresh[key]));
      }
    }
    expect(worst).toBeLessThanOrEqual(DELTA_V_CACHE_TOLERANCE_MS);
    // And it does save work: far fewer computations than frames.
    expect(recomputed).toBeLessThan(60 * 240 * 0.25);
  });

  it('cached for an unchanged vessel gives the very same answer', () => {
    const vessel = activeVessel(spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world)!;
    expect(cachedDeltaVLeft(vessel, seaLevelPa, 25_000, sim)).toBe(cachedDeltaVLeft(vessel, seaLevelPa, 25_000, sim));
  });
});

describe('time to impact', () => {
  it('over Lumen, is the time rails warp’s impact stop uses', () => {
    const lumen = getBody(sim.bodies, 'lumen');
    const radiusM = lumen.radiusM + 20_000;
    // Much too slow for an orbit: the path meets the ground about half way round.
    let world = spawnInFlight(emptyWorld(), legLander(false), 'lumen', { r: { x: radiusM, y: 0 }, v: { x: 0, y: 380 } }, 0, sim).world;
    const vessel = activeVessel(world)!;
    const impact = timeToImpact(vessel, world.timeS, sim)!;
    expect(impact.exact).toBe(true);
    const { r, v } = vesselKinematics(vessel, world.timeS, sim);
    const finder = findNextEvent({ r, v }, lumen, world.timeS, sim.bodies, {
      clearanceM: groundClearanceM(vessel, sim),
      searchOrbits: sim.catalog.tuning.encounterSearchOrbits,
    });
    expect(finder.event?.kind).toBe('impact');
    expect(impact.inS).toBe(finder.event!.inS);

    // Warp on rails and see where it stops.
    const startS = world.timeS;
    world = setWarp(world, sim.catalog.tuning.physicsWarpLevels.length + sim.catalog.tuning.railsWarpLevels.indexOf(1000), sim).world;
    let stoppedAtS: number | null = null;
    for (let i = 0; i < 10_000 && stoppedAtS === null; i += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      const stop = result.events.find((event) => event.type === 'warpStopped');
      if (stop) stoppedAtS = stop.timeS;
    }
    expect(stoppedAtS).not.toBeNull();
    expect(stoppedAtS! - startS).toBeCloseTo(impact.inS - sim.catalog.tuning.warpStopBeforeImpactS, 6);
  });

  it('in air, ignores drag and says so; none in a closed orbit above the ground or once landed', () => {
    // Falling with the turning ground, as a rocket over the pad does.
    const falling = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: { x: 0, y: cradle.radiusM + 3000 }, v: { x: -186, y: -50 } }, Math.PI / 2, sim).world;
    const impact = timeToImpact(activeVessel(falling)!, falling.timeS, sim)!;
    expect(impact.exact).toBe(false);
    expect(impact.inS).toBeGreaterThan(20);
    expect(impact.inS).toBeLessThan(40);
    // Straight down with no sideways motion at all, the conic is a line: still answered.
    const straight = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: { x: 0, y: cradle.radiusM + 3000 }, v: { x: 0, y: -50 } }, Math.PI / 2, sim).world;
    const down = timeToImpact(activeVessel(straight)!, straight.timeS, sim)!;
    const g = cradle.mu / cradle.radiusM ** 2;
    const clearanceM = groundClearanceM(activeVessel(straight)!, sim);
    // Constant gravity gives nearly the same (h = u t + g t² / 2); gravity weakening with height makes the fall a little slower.
    const h = 3000 - clearanceM;
    const flatS = (-50 + Math.sqrt(2500 + 2 * g * h)) / g;
    expect(down.inS).toBeGreaterThan(flatS);
    expect(down.inS - flatS).toBeLessThan(0.01 * flatS);

    const radiusM = cradle.radiusM + 80_000;
    const orbit = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: -Math.sqrt(cradle.mu / radiusM) } }, 0, sim).world;
    expect(timeToImpact(activeVessel(orbit)!, orbit.timeS, sim)).toBeNull();

    const pad = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    expect(timeToImpact(activeVessel(pad)!, pad.timeS, sim)).toBeNull();
  });
});

describe('latest braking start', () => {
  it('solves the simple case by hand: no gravity, 10 m/s² of braking from 100 m/s over 1,000 m', () => {
    // Braking takes 500 m; the rest, 500 m at 100 m/s, is 5 s of waiting.
    const start = brakingStartFor(1000, 100, 10_000, 1000, 0)!;
    expect(start.inS).toBeCloseTo(5, 9);
    expect(start.altitudeM).toBeCloseTo(500, 9);
    expect(start.late).toBe(false);
    // Too low to stop: late, start now.
    expect(brakingStartFor(100, 100, 10_000, 1000, 0)).toEqual({ inS: 0, altitudeM: 100, late: true });
    // Not enough thrust to beat gravity.
    expect(brakingStartFor(10_000, 10, 1000, 1000, 1.62)!.late).toBe(true);
  });

  for (const fill of [1, 0.5, 0.2]) {
    it(`followed by a full-thrust burn, stops above the ground in a vertical fall on Lumen (tank ${fill * 100}% full)`, () => {
      const lander = legLander(false);
      const assembly = assemble(lander, sim.catalog);
      const full = fullPropellant(assembly);
      const propellant = Object.fromEntries(Object.entries(full).map(([id, kg]) => [id, kg * fill]));
      let world = overLumen(lander, LEGS_STOWED, { gapM: 4000, descentMS: 60 });
      world = { ...world, vessels: [{ ...activeVessel(world)!, propellant, sasMode: 'hold' }] };
      const pilot = new Pilot(world, sim);
      pilot.tick([{ type: 'stage' }, { type: 'setThrottle', value: 0 }]);

      // Wait for the readout to say "now".
      let start = null;
      for (let i = 0; i < 60 * 600; i += 1) {
        const r = pilot.read();
        start = brakingStart(pilot.vessel(), r.altitudeM, r.verticalSpeedMS, r.surfaceSpeedMS, r.massKg, pilot.world.timeS, sim);
        expect(start).not.toBeNull();
        if (start!.inS <= FIXED_DT_S) break;
        pilot.tick();
      }
      expect(start!.late).toBe(false);
      const startAltitudeM = pilot.read().altitudeM;
      pilot.tick([{ type: 'setThrottle', value: 1 }]);
      let stoppedAtM: number | null = null;
      for (let i = 0; i < 60 * 600 && pilot.flying && stoppedAtM === null; i += 1) {
        pilot.tick();
        const r = pilot.read();
        if (r.landed) break;
        if (r.verticalSpeedMS >= 0) stoppedAtM = r.altitudeM;
      }
      expect(pilot.events.some((event) => event.type === 'destroyed')).toBe(false);
      expect(stoppedAtM).not.toBeNull();
      expect(stoppedAtM!).toBeGreaterThan(0);
      // Conservative, but not wildly so: it stops in the lowest fifth of the burn.
      expect(stoppedAtM!).toBeLessThan(startAltitudeM * 0.2);
    });
  }

  it('is none when climbing, with no engine lit, or landed', () => {
    const lander = legLander(false);
    const world = overLumen(lander, LEGS_STOWED, { gapM: 4000, descentMS: 60 });
    const vessel = activeVessel(world)!;
    const r = flightReadouts(vessel, world.timeS, sim);
    // Not staged: no engine is lit.
    expect(brakingStart(vessel, r.altitudeM, r.verticalSpeedMS, r.surfaceSpeedMS, r.massKg, world.timeS, sim)).toBeNull();
    const lit = { ...vessel, nextStage: 99 };
    expect(brakingStart(lit, r.altitudeM, r.verticalSpeedMS, r.surfaceSpeedMS, r.massKg, world.timeS, sim)).not.toBeNull();
    expect(brakingStart(lit, r.altitudeM, 5, r.surfaceSpeedMS, r.massKg, world.timeS, sim)).toBeNull();
    const pad = activeVessel(spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world)!;
    expect(brakingStart({ ...pad, nextStage: 99 }, 0, -1, 1, 1000, 0, sim)).toBeNull();
  });
});

describe('the braking start on a shallow descent', () => {
  it('is not given while the vessel moves sideways faster than half its fall, where a vertical model would cry "too late"', () => {
    // Coming down from a low Lumen orbit: 10 km up, 460 m/s sideways, 60 m/s down.
    const lumen = getBody(sim.bodies, 'lumen');
    const radiusM = lumen.radiusM + 10_000;
    const lander = legLander(false);
    let world = spawnInFlight(emptyWorld(), lander, 'lumen', { r: { x: radiusM, y: 0 }, v: { x: -60, y: -460 } }, 0, sim).world;
    world = { ...world, vessels: [{ ...activeVessel(world)!, nextStage: 99 }] };
    const vessel = activeVessel(world)!;
    const r = flightReadouts(vessel, world.timeS, sim);
    // The vertical-fall figure alone would say too late, though a retrograde burn spends most of its effort sideways.
    expect(brakingStart(vessel, r.altitudeM, r.verticalSpeedMS, r.surfaceSpeedMS, r.massKg, world.timeS, sim)!.late).toBe(true);
    const planning = planningReadouts(vessel, world.timeS, r, sim);
    expect(planning.sideways).toBe(true);
    expect(planning.braking).toBeNull();
  });

  it('applies within about 27° of straight down', () => {
    expect(fallIsNearlyVertical(5, -10)).toBe(true);
    expect(fallIsNearlyVertical(5.1, -10)).toBe(false);
    expect(fallIsNearlyVertical(0, 3)).toBe(false);
  });
});

describe('the planning readouts', () => {
  it('change nothing in the world', () => {
    const world = overLumen(legLander(true), LEGS_STOWED, { gapM: 4000, descentMS: 60 });
    const before = JSON.stringify(world);
    const vessel = activeVessel(world)!;
    planningReadouts(vessel, world.timeS, flightReadouts(vessel, world.timeS, sim), sim);
    expect(JSON.stringify(world)).toBe(before);
  });
});
