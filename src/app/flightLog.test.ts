import { describe, expect, it } from 'vitest';
import { newCareer } from '../sim/career/state';
import { MILESTONE_LABELS } from '../sim/career/tech';
import { launchDesign } from '../sim/career/launch';
import type { MilestoneId } from '../sim/data/careerSchema';
import { sounder } from '../sim/testing/designs';
import { testSim } from '../sim/testing/sim';
import { applyCommand, type Command } from '../sim/world/commands';
import { flightReadouts } from '../sim/world/readouts';
import { activeVessel, emptyWorld, type WorldState } from '../sim/world/state';
import { tickWorld } from '../sim/world/warp';
import { FlightLog, MAX_SAMPLES, SAMPLE_EVERY_ON_RAILS_S, logFor, logForWorld, logTick, thinned, type FlightSample } from './flightLog';

const sim = testSim();

const sampleAt = (timeS: number): FlightSample => ({
  timeS,
  altitudeM: timeS * 10,
  surfaceSpeedMS: timeS,
  orbitalSpeedMS: timeS + 100,
  propellantKg: 1000 - timeS,
  bodyId: 'cradle',
});

describe('the flight log’s sampler', () => {
  it('thins to half, keeping the first and the last samples', () => {
    const samples = Array.from({ length: 11 }, (_, index) => sampleAt(index));
    const kept = thinned(samples);
    expect(kept[0]).toBe(samples[0]);
    expect(kept[kept.length - 1]).toBe(samples[10]);
    expect(kept.length).toBe(6);
    const even = Array.from({ length: 10 }, (_, index) => sampleAt(index));
    expect(thinned(even).at(-1)).toBe(even[9]);
  });

  it('stays under its cap on a long flight and keeps every mark', () => {
    const log = new FlightLog(0, 0, false);
    for (let t = 0; t < MAX_SAMPLES * 3; t += 1) {
      log.sample(sampleAt(t), false);
      if (t % 100 === 0) log.mark(t, `mark ${t}`);
    }
    expect(log.samples.length).toBeLessThanOrEqual(MAX_SAMPLES);
    expect(log.samples[0]!.timeS).toBe(0);
    expect(log.marks.length).toBe(Math.ceil((MAX_SAMPLES * 3) / 100));
    // The record still saw every sample, thinned or not.
    expect(log.record().highestAltitudeM).toBe((MAX_SAMPLES * 3 - 1) * 10);
  });

  it('samples every second in physics and every ten seconds on rails', () => {
    const log = new FlightLog(0, 0, false);
    for (let t = 0; t <= 10; t += 0.25) log.sample(sampleAt(t), false);
    expect(log.samples.map((sample) => sample.timeS)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (let t = 11; t <= 100; t += 1) log.sample(sampleAt(t), true);
    const onRails = log.samples.filter((sample) => sample.timeS > 10).map((sample) => sample.timeS);
    expect(onRails).toEqual([20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(SAMPLE_EVERY_ON_RAILS_S).toBe(10);
  });

  it('says when it began after the flight was under way', () => {
    expect(new FlightLog(100, 40, false).partial).toBe(true);
    expect(new FlightLog(100, 100, false).partial).toBe(false);
    expect(new FlightLog(100, null, false).partial).toBe(false);
  });
});

/** The sounder straight up, coasting to its peak, home under its parachute and recovered, logged tick by tick. */
function flySounder(start: WorldState): { world: WorldState; log: FlightLog } {
  let world = launchDesign(start, sounder, 'cradle', sim);
  const log = logFor(world);
  const tick = (commands: Command[] = []): void => {
    const result = tickWorld(world, commands, sim);
    logTick(log, world, result.world, result.events, sim);
    world = result.world;
  };
  const read = () => flightReadouts(activeVessel(world)!, world.timeS, sim);
  tick([{ type: 'setThrottle', value: 1 }, { type: 'stage' }]);
  for (let i = 0; i < 60 * 600 && activeVessel(world) && read().thrusting; i += 1) tick();
  for (let i = 0; i < 60 * 3000 && activeVessel(world) && read().verticalSpeedMS > 0; i += 1) tick();
  tick([{ type: 'setThrottle', value: 0 }]);
  for (let i = 0; i < 4 && activeVessel(world) && read().parachute === 'stowed'; i += 1) tick([{ type: 'stage' }]);
  for (let i = 0; i < 60 * 60 * 40 && activeVessel(world) && !read().landed; i += 1) tick();
  const vessel = activeVessel(world)!;
  const recovered = applyCommand(world, { type: 'removeVessel', vesselId: vessel.id }, sim);
  log.events(recovered.events, vessel.id);
  return { world: recovered.world, log };
}

describe('the flight record', () => {
  it('in a career, lists the milestones and science the career’s own ledger shows', () => {
    const start: WorldState = { ...emptyWorld(), career: newCareer(sim.catalog) };
    const { world, log } = flySounder(start);
    const record = log.record();
    const before = start.career!;
    const after = world.career!;
    const reached = after.milestones.filter((id) => !before.milestones.includes(id));
    expect(reached.length).toBeGreaterThan(0);
    expect(record.firsts.map((first) => first.name)).toEqual(reached.map((id) => MILESTONE_LABELS[id as MilestoneId]));
    // Every science point the career gained came from this flight's records and firsts.
    const fromFirsts = record.firsts.reduce((sum, first) => sum + (first.science ?? 0), 0);
    expect(record.science! + fromFirsts).toBeCloseTo(after.science - before.science, 9);
    // Milestone KS: flying earns no science by itself; with no experiment run, the record's own science is none.
    expect(record.science!).toBe(0);
    expect(record.landings).toEqual(['cradle']);
    expect(record.bodies).toEqual(['cradle']);
    expect(record.highestAltitudeM).toBeGreaterThan(10_000);
    expect(record.deltaVUsedMS).toBeGreaterThan(500);
  });

  it('in Sandbox, gives the same list without rewards', () => {
    const career = flySounder({ ...emptyWorld(), career: newCareer(sim.catalog) }).log.record();
    const sandbox = flySounder(emptyWorld()).log.record();
    // The return milestone is judged on recovery in a career, from what the capsule carried home; Sandbox judges flying only.
    const flown = career.firsts.filter((first) => !first.name.startsWith('Return'));
    expect(sandbox.firsts.map((first) => first.name)).toEqual(flown.map((first) => first.name));
    expect(sandbox.firsts.every((first) => first.funds === null && first.science === null)).toBe(true);
    expect(sandbox.science).toBeNull();
    expect(sandbox.highestAltitudeM).toBe(career.highestAltitudeM);
    expect(sandbox.deltaVUsedMS).toBe(career.deltaVUsedMS);
  });
});

describe('the flight log and the flown vessel', () => {
  it('starts afresh when another vessel is taken over, and stays after a loss or on leaving', () => {
    const world = launchDesign(emptyWorld(), sounder, 'cradle', sim);
    const log = logFor(world);
    log.mark(1, 'Lift-off');
    expect(logForWorld(log, world)).toBe(log);
    // Nothing flown (lost, or left for the tracking station): the report of the last flight stays.
    expect(logForWorld(log, { ...world, activeVesselId: null })).toBe(log);
    // Another vessel taken over: its own report, empty.
    const other = { ...world, activeVesselId: 'another', timeS: world.timeS + 50 };
    const fresh = logForWorld(log, other);
    expect(fresh).not.toBe(log);
    expect(fresh.vesselId).toBe('another');
    expect(fresh.marks).toEqual([]);
    expect(fresh.startedAtS).toBe(other.timeS);
  });
});
