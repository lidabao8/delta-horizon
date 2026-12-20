import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scaleBlueprintMetres } from '../data/blueprintSchema';
import { DataError } from '../data/errors';
import { starterRocket, testCatalog } from '../testing/catalog';
import { testSim } from '../testing/sim';
import type { Command } from '../world/commands';
import { findScenario } from '../world/scenarios';
import { spawnOnPad } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';
import { tickWorld } from '../world/warp';
import { SAVE_FORMAT_VERSION, deserializeSave, serializeSave } from './game';
import { newCareer } from '../career/state';

const sim = testSim();
const catalog = testCatalog();

/** A flight with some of everything in it: staging, debris, a node, SAS, warp, and a second vessel. */
function busyWorld(): WorldState {
  let world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
  const script = (tick: number): Command[] => {
    if (tick === 0) return [{ type: 'stage' }, { type: 'setThrottle', value: 1 }];
    if (tick === 200) return [{ type: 'setSteer', value: -1 }];
    // A short kick: the heavier 2026-12-19 starter turns further for the same steer, and the old 80-tick kick crashed it.
    if (tick === 235) return [{ type: 'setSteer', value: 0 }, { type: 'setSasMode', mode: 'prograde' }];
    if (tick === 2400) return [{ type: 'stage' }];
    if (tick === 2500) return [{ type: 'setThrottle', value: 0.4 }, { type: 'setNode', timeS: 400, progradeMS: 120, radialMS: -15 }];
    return [];
  };
  for (let tick = 0; tick < 2600; tick += 1) world = tickWorld(world, script(tick), sim).world;
  return world;
}

const throughJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const load = (raw: unknown) => deserializeSave(raw, catalog, 'test save');

function messageOf(raw: unknown): string {
  try {
    load(raw);
  } catch (error) {
    if (error instanceof DataError) return error.message;
    throw error;
  }
  throw new Error('expected a DataError, but the save loaded');
}

describe('saving and loading', () => {
  it('gives back an identical world', () => {
    const world = busyWorld();
    expect(world.vessels.length).toBeGreaterThan(1);
    const loaded = load(throughJson(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, catalog)));
    expect(loaded.world).toEqual(world);
    expect(loaded.revertToLaunch).toBeNull();
  });

  it('keeps the revert points', () => {
    const before = emptyWorld();
    const launch = spawnOnPad(before, starterRocket(), 'cradle', sim).world;
    const loaded = load(throughJson(serializeSave({ world: busyWorld(), revertToLaunch: launch, revertToBuilder: before }, catalog)));
    expect(loaded.revertToLaunch).toEqual(launch);
    expect(loaded.revertToBuilder).toEqual(before);
  });

  it('a loaded world continues bit for bit the same as the original over 10,000 steps', () => {
    const original = busyWorld();
    let restored = load(throughJson(serializeSave({ world: original, revertToLaunch: null, revertToBuilder: null }, catalog))).world;
    let continued = original;
    const script = (tick: number): Command[] => {
      if (tick === 300) return [{ type: 'setThrottle', value: 1 }];
      if (tick === 2000) return [{ type: 'stage' }];
      if (tick === 4000) return [{ type: 'setThrottle', value: 0 }, { type: 'setSasMode', mode: 'retrograde' }];
      if (tick === 6000) return [{ type: 'setWarp', index: 2 }];
      return [];
    };
    for (let tick = 0; tick < 10_000; tick += 1) {
      continued = tickWorld(continued, script(tick), sim).world;
      restored = tickWorld(restored, script(tick), sim).world;
    }
    expect(JSON.stringify(restored)).toBe(JSON.stringify(continued));
    expect(restored).toEqual(continued);
  }, 60_000);

  it('saves every scenario and loads it back unchanged', () => {
    for (const id of ['pad', 'low-orbit', 'falling', 'transfer']) {
      const world = findScenario(id).build(sim, starterRocket());
      expect(load(throughJson(serializeSave({ world, revertToLaunch: world, revertToBuilder: null }, catalog))).world, id).toEqual(world);
    }
  });
});

describe('old save versions', () => {
  const fixture = (): unknown =>
    JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/save-v1.json', import.meta.url)), 'utf8'));

  it('the version 1 fixture migrates to the current format', () => {
    const raw = fixture() as { formatVersion: number; world: { vessels: unknown[]; landedOn?: unknown } };
    expect(raw.formatVersion).toBe(1);
    expect(raw.world.landedOn).toBeUndefined();
    expect(SAVE_FORMAT_VERSION).toBeGreaterThan(1);

    const loaded = load(raw);
    // What version 1 did not have is filled in.
    expect(loaded.world.landedOn).toEqual([]);
    expect(loaded.world.vessels.length).toBe(raw.world.vessels.length);
    expect(loaded.world.vessels.every((vessel) => vessel.nodes.length === 0)).toBe(true);
    expect(loaded.revertToLaunch).toBeNull();
    expect(loaded.revertToBuilder).toBeNull();
    // And everything it did have is kept.
    expect(loaded.world.vessels.map((vessel) => vessel.motion.kind)).toEqual(['rails', 'rails', 'landed']);
    expect(loaded.world.activeVesselId).toBe('vessel-3');
  });

  it('a migrated world can be flown', () => {
    let world = load(fixture()).world;
    for (let tick = 0; tick < 300; tick += 1) world = tickWorld(world, [], sim).world;
    expect(world.vessels.length).toBe(3);
  });

  /**
   * What versions before 4 lacked: no career (a Sandbox game) and no science
   * records on vessels. Version 6's own changes (stage numbers, `nextStage`
   * and legs in place of `engineIgnited`) are checked by `asBefore6` below.
   */
  const withCareerDefaults = (world: any): any =>
    world && {
      ...world,
      career: null,
      // Format 5 (2026-11-30) scaled every old blueprint's sizes by 0.8; version 19 then clamped propellant to the new tanks,
      // checked on its own below.
      vessels: world.vessels.map(({ engineIgnited: _gone, propellant: _p, ...vessel }: any) => ({
        ...vessel,
        blueprint: { ...scaleBlueprintMetres(vessel.blueprint, 0.8), formatVersion: vessel.blueprint.formatVersion },
        records: [],
        fundedShare: 1,
      })),
    };
  /**
   * A loaded world with the additions of versions 6, 7 and 8 taken out again: no
   * stage numbers, `nextStage` or legs, format 1 blueprints (6); no warp target (7);
   * no target or RCS input, and the one node in its old shape in place of the list (8).
   */
  const asBefore6 = (world: any): any =>
    world && {
      ...Object.fromEntries(Object.entries(world).filter(([key]) => key !== 'warpTarget' && key !== 'target' && key !== 'rules')),
      vessels: world.vessels.map(({ nextStage: _n, legs: _l, translate: _t, nodes, docked: _d, controlPartId: _c, disabledEngines: _e, science: _sc, propellant: _p, ...vessel }: any) => ({
        ...vessel,
        node: nodes[0] ? { timeS: nodes[0].timeS, progradeMS: nodes[0].progradeMS, radialMS: nodes[0].radialMS, remaining: nodes[0].remaining } : null,
        blueprint: { ...vessel.blueprint, formatVersion: 1, parts: vessel.blueprint.parts.map(({ stage: _s, place: _p, ...part }: any) => part) },
      })),
    };

  it.each([2, 3])('the version %i fixture migrates to the current format as a Sandbox game', (version) => {
    const raw = JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/save-v${version}.json`, import.meta.url)), 'utf8'));
    expect(raw.formatVersion).toBe(version);
    expect(raw.world.career).toBeUndefined();
    const loaded = load(raw);
    // Later versions only added things, so everything else is kept as it was.
    expect(asBefore6(loaded.world)).toEqual(withCareerDefaults(raw.world));
    expect(asBefore6(loaded.revertToLaunch)).toEqual(withCareerDefaults(raw.revertToLaunch));
    expect(asBefore6(loaded.revertToBuilder)).toEqual(withCareerDefaults(raw.revertToBuilder));
    // A vessel whose engine was lit is past that engine's stage; debris is at 0.
    raw.world.vessels.forEach((vessel: any, index: number) => {
      const migrated = loaded.world.vessels[index]!;
      // Each tank keeps what it held, up to its capacity at today's density (version 19).
      expect(Object.keys(migrated.propellant).sort()).toEqual(Object.keys(vessel.propellant).sort());
      for (const [id, kg] of Object.entries(migrated.propellant)) expect(kg).toBeLessThanOrEqual(vessel.propellant[id]);
      if (vessel.isDebris) expect(migrated.nextStage).toBe(0);
      else if (vessel.engineIgnited) expect(migrated.nextStage).toBeGreaterThan(0);
      expect(migrated.legs).toEqual({ deployed: true, changedAtS: null });
    });
    expect(loaded.world.vessels.length).toBeGreaterThan(1);
    let world = loaded.world;
    for (let tick = 0; tick < 300; tick += 1) world = tickWorld(world, [], sim).world;
    expect(world.vessels.length).toBeGreaterThan(0);
  });

  it('the version 4 fixture (a career hop) migrates, with every vessel fully paid for', () => {
    const raw = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/save-v4.json', import.meta.url)), 'utf8'));
    expect(raw.formatVersion).toBe(4);
    const loaded = load(raw);
    // Format 18 (Milestone KS) replaced the situation and experiment lists with science collected per subject.
    const { recorded: _r, returned: _t, ...kept } = raw.world.career;
    // Format 19 adds the solid-motor start and keeps the old start's long tanks (liquidBasics).
    expect(loaded.world.career).toEqual({ ...kept, researched: ['start', ...kept.researched, 'liquidBasics'], scienceCollected: {} });
    expect(loaded.world.vessels.map((vessel) => vessel.fundedShare)).toEqual(raw.world.vessels.map(() => 1));
    expect(loaded.world.vessels.map((vessel) => vessel.records)).toEqual(raw.world.vessels.map((vessel: any) => vessel.records));
  });

  it('keeps a career, and the science vessels carry, through saving and loading, and carries on bit for bit', () => {
    const base = busyWorld();
    const world: WorldState = {
      ...base,
      career: { ...newCareer(catalog), funds: 12_345.5, science: 17.25, milestones: ['reach10km'], scienceCollected: { 'crewReport@cradle:lowAir#dunes': 3.5 } },
      vessels: base.vessels.map((vessel, i) => (i === 0 ? { ...vessel, records: ['cradle:lowAir', 'cradle:highAir'] } : vessel)),
    };
    const loaded = load(throughJson(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, catalog))).world;
    expect(loaded).toEqual(world);
    let original = world;
    let restored = loaded;
    for (let tick = 0; tick < 600; tick += 1) {
      original = tickWorld(original, [], sim).world;
      restored = tickWorld(restored, [], sim).world;
    }
    expect(restored).toEqual(original);
  });

  it('refuses a career that names research, milestones or a launchpad the game does not have', () => {
    const world: WorldState = { ...emptyWorld(), career: { ...newCareer(catalog), researched: ['basics', 'warpDrive'], milestones: ['visitTheSun'], launchpadLevel: 99 } };
    const message = messageOf(throughJson(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, catalog)));
    expect(message).toMatch(/unknown research "warpDrive"/);
    expect(message).toMatch(/unknown milestone "visitTheSun"/);
    expect(message).toMatch(/there is no launchpad level 99/);
  });

  it('keeps an armed parachute through saving and loading', () => {
    const world = busyWorld();
    const armedWorld: WorldState = { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, parachute: { status: 'armed' } })) };
    const loaded = load(throughJson(serializeSave({ world: armedWorld, revertToLaunch: null, revertToBuilder: null }, catalog)));
    expect(loaded.world).toEqual(armedWorld);
  });

  it('refuses a save from a newer version of the game', () => {
    const save = { ...serializeSave({ world: emptyWorld(), revertToLaunch: null, revertToBuilder: null }, catalog), formatVersion: 99 };
    expect(messageOf(save)).toMatch(/saved by a newer version of the game/);
  });
});

describe('corrupt saves', () => {
  const good = (): any => throughJson(serializeSave({ world: busyWorld(), revertToLaunch: null, revertToBuilder: null }, catalog));

  it('are rejected with a readable message naming the save', () => {
    expect(messageOf('{not json')).toMatch(/^test save is not valid:/);
    expect(messageOf({ kind: 'something', formatVersion: 1 })).toMatch(/this is not a Delta Horizon save/);
    expect(messageOf(null)).toMatch(/^test save is not valid:/);
  });

  it('say what is wrong and where', () => {
    const missing = good();
    delete missing.world.vessels[0].throttle;
    expect(messageOf(missing)).toMatch(/world\.vessels\[0\] \(vessel-1\)\.throttle: is missing/);

    const wrongType = good();
    wrongType.world.timeS = 'later';
    expect(messageOf(wrongType)).toMatch(/world\.timeS: /);

    const badMotion = good();
    badMotion.world.vessels[0].motion = { kind: 'teleporting' };
    expect(messageOf(badMotion)).toMatch(/world\.vessels\[0\] \(vessel-1\)\.motion/);

    const extra = good();
    extra.world.cheats = true;
    expect(messageOf(extra)).toMatch(/cheats/);
  });

  it('are rejected when they name a body or part the game does not have', () => {
    const body = good();
    body.world.vessels[0].bodyId = 'zephyr';
    expect(messageOf(body)).toMatch(/unknown body "zephyr"/);

    const part = good();
    part.world.vessels[0].blueprint.parts[0].partId = 'warp-drive';
    expect(messageOf(part)).toMatch(/unknown part "warp-drive"/);
  });

  it('are rejected when the active vessel does not exist or ids repeat', () => {
    const active = good();
    active.world.activeVesselId = 'vessel-99';
    expect(messageOf(active)).toMatch(/no vessel has the id "vessel-99"/);

    const twins = good();
    twins.world.vessels[1].id = twins.world.vessels[0].id;
    expect(messageOf(twins)).toMatch(/duplicate vessel id/);
  });

  it('are rejected for numbers that are not finite', () => {
    const save = good();
    save.world.vessels[0].angleRad = null;
    expect(messageOf(save)).toMatch(/angleRad/);
  });
});
