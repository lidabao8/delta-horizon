import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { withStoredPlaces } from '../vessel/placement';
import { applyCommand } from '../world/commands';
import type { SimEvent } from '../world/events';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { payRecovery } from './update';
import { newCareer } from './state';
import { experimentParts, instrumentRows, placeOf, regionAt, scienceList, subjectKey, subjectPayout, subjectValues, transmitShare } from './experiments';
import { getBody } from '../bodies/system';
import { researchBlocker } from './tech';
import { payMilestones } from './update';

/**
 * Milestone KS: science the KSP way. Each experiment pays per subject (experiment × body × situation, × biome where it cares);
 * a result handed in pays (cap − collected) × base / cap, times the transmit share when sent. The capsule carries a crew report.
 */
const sim = testSim();
const catalog = sim.catalog;
const body = (id: string) => getBody(sim.bodies, id);

const fitted = (...instruments: string[]): Blueprint => {
  const base = withStoredPlaces(starterRocket(), catalog);
  const capsule = base.parts.find((part) => catalog.parts[part.partId]?.command)!;
  return {
    ...base,
    parts: [...base.parts, ...instruments.map((partId) => ({ id: `${partId}-1`, partId, attachedTo: { instanceId: capsule.id, node: 'overlay' as const }, place: { ...capsule.place! } }))],
  };
};

/** A vessel with the starter rocket's capsule and `instruments`, at `altitudeM` over `longitudeRad` of `bodyId`. */
const fly = (instruments: string[], bodyId: string, altitudeM: number, longitudeRad = 0, world: WorldState = { ...emptyWorld(), career: newCareer(catalog) }): WorldState => {
  const radius = body(bodyId).radiusM + altitudeM + 3;
  const r = { x: radius * Math.cos(longitudeRad), y: radius * Math.sin(longitudeRad) };
  return spawnInFlight(world, fitted(...instruments), bodyId, { r, v: { x: 0, y: 0 } }, 0, sim).world;
};

const crewReportId = (world: WorldState): string => experimentParts(activeVessel(world)!, sim).find((part) => part.def.instrument!.id === 'crewReport')!.instanceId;
const run = (world: WorldState, partId: string): { world: WorldState; events: readonly SimEvent[] } => applyCommand(world, { type: 'runExperiment', partId }, sim);
const doneKey = (result: { events: readonly SimEvent[] }): string => {
  const done = result.events.find((event) => event.type === 'experimentDone');
  if (done?.type !== 'experimentDone') throw new Error(JSON.stringify(result.events));
  return done.key;
};

describe('subjects and the payout formula', () => {
  it('a subject is worth the experiment times the body’s situation multiplier', () => {
    expect(subjectValues('crewReport@lumen:landed#craters', catalog)).toEqual({ cap: 8 * 4, base: 8 * 4 });
    expect(subjectValues('seismometer@rust:landed#dust', catalog)).toEqual({ cap: 30 * 7, base: 24 * 7 });
    // No such situation at that body: nothing.
    expect(subjectValues('crewReport@lumen:lowAir', catalog).cap).toBe(0);
  });

  it('pays (cap − collected) × base / cap: a crew report all at once, a seismometer less each time', () => {
    expect(subjectPayout('crewReport@cradle:highAir', 0, catalog)).toBeCloseTo(8 * 1.0, 9);
    expect(subjectPayout('crewReport@cradle:highAir', 8 * 1.0, catalog)).toBe(0);
    const key = 'seismometer@lumen:landed#maria';
    let collected = 0;
    const paid: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const raw = subjectPayout(key, collected, catalog);
      paid.push(raw);
      collected += raw;
    }
    expect(paid[0]).toBeCloseTo(96, 9);
    expect(paid[1]).toBeCloseTo((120 - 96) * (24 / 30), 9);
    expect(paid[2]!).toBeLessThan(paid[1]!);
    expect(collected).toBeLessThan(120);
  });

  it('sending pays the transmit share; what is left can still come home, never past the cap', () => {
    const key = 'thermometer@lumen:lowSpace#rilles';
    const sent = subjectPayout(key, 0, catalog, transmitShare(key, catalog));
    expect(sent).toBeCloseTo(8 * 3 * 0.5, 9);
    const home = subjectPayout(key, sent, catalog);
    expect(sent + home).toBeLessThanOrEqual(subjectValues(key, catalog).cap + 1e-9);
    expect(transmitShare('crewReport@cradle:lowAir', catalog)).toBe(1);
  });
});

describe('situations and biomes', () => {
  it('a crew report is biome-dependent flying low, not flying high; a thermometer flying low is not', () => {
    const low = fly([], 'cradle', 5000, Math.PI / 2);
    expect(doneKey(run(low, crewReportId(low)))).toBe(subjectKey('crewReport', 'cradle:lowAir', 'plains'));
    const high = fly([], 'cradle', 30_000, Math.PI / 2);
    expect(doneKey(run(high, crewReportId(high)))).toBe('crewReport@cradle:highAir');
    expect(doneKey(run(fly(['thermometer'], 'cradle', 5000, Math.PI / 2), 'thermometer-1'))).toBe('thermometer@cradle:lowAir');
  });

  it('gas giants pay for flying low and high, split at a third of the air’s top, and for space low and high', () => {
    const splits = { tempest: 120_000, titanus: 200_000, aster: 150_000 } as const;
    const spaceSplits: Record<string, number> = { tempest: 3_000_000, titanus: 2_500_000, aster: 1_500_000 };
    for (const [id, splitM] of Object.entries(splits)) {
      const top = body(id).atmosphere!.topAltitudeM;
      expect(splitM / top, id).toBeGreaterThan(0.25);
      expect(splitM / top, id).toBeLessThan(0.4);
      const low = fly(['barometer'], id, splitM - 10_000);
      expect(placeOf(activeVessel(low)!, low, sim)?.band, id).toBe('lowAir');
      expect(doneKey(run(low, crewReportId(low)))).toBe(`crewReport@${id}:lowAir`);
      expect(doneKey(run(low, 'barometer-1'))).toBe(`barometer@${id}:lowAir`);
      // Below the cloud tops (the body's radius) is still flying low.
      const deep = fly([], id, -20_000);
      expect(placeOf(activeVessel(deep)!, deep, sim)?.band, id).toBe('lowAir');
      const high = fly([], id, splitM + 10_000);
      expect(placeOf(activeVessel(high)!, high, sim)?.band, id).toBe('highAir');
      expect(subjectValues(`crewReport@${id}:highAir`, catalog).cap).toBeGreaterThan(0);
      // Space above the air: low, then high (measured from the cloud tops too).
      const lowOrbit = fly(['thermometer'], id, top + 100_000);
      expect(placeOf(activeVessel(lowOrbit)!, lowOrbit, sim)?.band, id).toBe('lowSpace');
      expect(doneKey(run(lowOrbit, 'thermometer-1'))).toBe(`thermometer@${id}:lowSpace`);
      const highOrbit = fly([], id, spaceSplits[id]! + 100_000);
      expect(placeOf(activeVessel(highOrbit)!, highOrbit, sim)?.band, id).toBe('highSpace');
      expect(doneKey(run(highOrbit, crewReportId(highOrbit)))).toBe(`crewReport@${id}:highSpace`);
    }
    const rows = scienceList({ scienceCollected: {} }, catalog);
    expect(rows.filter((row) => row.bodyId === 'tempest').map((row) => row.where)).toContain('Flying low');
    expect(rows.filter((row) => row.bodyId === 'tempest').map((row) => row.where)).toContain('Flying high');
    expect(rows.filter((row) => row.bodyId === 'tempest').map((row) => row.where)).toContain('In space low');
    expect(rows.filter((row) => row.bodyId === 'tempest').map((row) => row.where)).toContain('In space high');
  });

  it('landed on the home world counts (as at KSP’s space center)', () => {
    const world = fly([], 'cradle', 5000);
    const vessel = activeVessel(world)!;
    const landed = { ...world, vessels: world.vessels.map((v) => (v.id === vessel.id ? { ...v, motion: { kind: 'landed' as const, longitudeRad: 0 } } : v)) };
    expect(placeOf(activeVessel(landed)!, landed, sim)?.band).toBe('landed');
    expect(doneKey(run(landed, crewReportId(landed)))).toMatch(/^crewReport@cradle:landed#/);
  });

  it('the barometer needs air; the seismometer needs ground', () => {
    const lumenOrbit = fly(['barometer', 'seismometer'], 'lumen', 20_000);
    const rows = instrumentRows(activeVessel(lumenOrbit)!, lumenOrbit, sim, false);
    expect(rows.find((row) => row.partId === 'barometer-1')!.status).toBe('wrongPlace');
    expect(rows.find((row) => row.partId === 'seismometer-1')!.status).toBe('wrongPlace');
    expect(rows.find((row) => row.name === 'Crew report')!.status).toBe('ready');
  });

  it('every body’s regions cover the whole surface, and Pip, Flint and Ash now have biomes', () => {
    for (const id of ['cradle', 'lumen', 'pip', 'ember', 'vesper', 'rust', 'flint', 'ash']) {
      for (let deg = 0; deg < 360; deg += 7) expect(regionAt(body(id), (deg * Math.PI) / 180, catalog), `${id} ${deg}`).not.toBeNull();
    }
  });
});

describe('running, holding and recovery', () => {
  it('running stores the result and pays nothing; running it again while held is refused', () => {
    const world = fly(['thermometer'], 'cradle', 5000);
    const first = run(world, 'thermometer-1');
    expect(first.world.career!.science).toBe(0);
    expect(activeVessel(first.world)!.science).toHaveLength(1);
    expect(run(first.world, 'thermometer-1').events[0]).toMatchObject({ type: 'experimentRefused', reason: 'alreadyHeld' });
  });

  it('recovery pays every result on board by the formula, and a second identical flight pays what is left', () => {
    const world = fly(['thermometer'], 'cradle', 5000);
    const ran = run(run(world, 'thermometer-1').world, crewReportId(world)).world;
    const keys = activeVessel(ran)!.science.map((result) => result.key);
    const first = payRecovery(ran, activeVessel(ran)!, sim).world;
    const expected = keys.reduce((sum, key) => sum + subjectPayout(key, 0, catalog), 0);
    expect(first.career!.science).toBeCloseTo(expected, 9);
    // The same results again: the crew report is spent, the thermometer (base = cap) too.
    const again = payRecovery({ ...ran, career: first.career }, activeVessel(ran)!, sim).world;
    expect(again.career!.science).toBeCloseTo(first.career!.science, 9);
  });

  it('a Sandbox game runs experiments but pays nothing', () => {
    const world = fly(['thermometer'], 'cradle', 5000, 0, emptyWorld());
    const ran = run(world, 'thermometer-1');
    expect(ran.events[0]?.type).toBe('experimentDone');
    expect(ran.world.career).toBeNull();
  });
});

describe('Science games (KSP’s Science mode)', () => {
  it('milestones pay no science, and research needs no milestones', () => {
    const career = newCareer(catalog);
    const science = { ...emptyWorld().rules, scienceMode: true };
    const paid = payMilestones(career, ['orbit'], 'v', 0, sim, science);
    expect(paid.career.science).toBe(0);
    expect(paid.career.milestones).toContain('orbit');
    const rich = { ...career, science: 1000, researched: ['basics', 'sas'] };
    expect(researchBlocker(rich, 'navigation', catalog)).not.toBeNull();
    expect(researchBlocker(rich, 'navigation', catalog, true)).toBeNull();
  });

  it('the science on offer: Cradle buys the early tree, the whole game far more than the tree', () => {
    const rows = scienceList({ scienceCollected: {} }, catalog);
    const at = (bodyId: string) => rows.filter((row) => row.bodyId === bodyId).reduce((sum, row) => sum + row.cap, 0);
    const tree = catalog.tech.reduce((sum, node) => sum + node.costScience, 0);
    const crewAtCradle = rows.filter((row) => row.bodyId === 'cradle' && row.experimentId === 'crewReport').reduce((sum, row) => sum + row.cap, 0);
    // Staging, Solid motors, Basic instruments and Stability system cost 5 + 5 + 5 + 18 (KSP's first tiers).
    expect(crewAtCradle).toBeGreaterThan(30);
    expect(at('cradle')).toBeGreaterThan(250);
    // KSP-priced tree with the launchpad branch (2026-12-01): the whole game holds about twice the tree, so all of it can be bought.
    // Milestone A (the user, 2026-12-15) adds the antimatter branch at 20,000 science, tuned to what is on offer before the first
    // star trip: the whole game still holds well over the tree (about 1.3 times), so all of it can still be bought.
    expect(rows.reduce((sum, row) => sum + row.cap, 0)).toBeGreaterThan(tree * 1.25);
  });
});
