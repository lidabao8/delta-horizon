import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import type { PlanProgram } from '../world/burnPlan';
import { emptyRecords } from '../world/records';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 34 (2026-12-17): flight plans made on the map. A plan step can be a node burn (Δv along prograde and radial out),
 * and a coast can last until a picked world time. The migration from 33 changes nothing: a format 33 plan has neither.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixtureUrl = (name: string): URL => new URL(`./fixtures/${name}`, import.meta.url);
const V33 = 'save-v33-plan.json';

/** A probe in orbit around Cradle running the given plan. */
function probe(program: PlanProgram): WorldState {
  const cradle = getBody(sim.bodies, 'cradle');
  const blueprint = blueprintFromStack('Planner', [
    { id: 'core', partId: 'probe-core' },
    { id: 'pack', partId: 'battery-pack' },
  ]);
  const radiusM = cradle.radiusM + 1_000_000;
  const spawned = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } }, 1.5, sim).world;
  return { ...spawned, timeS: 4_321.5, vessels: spawned.vessels.map((vessel) => ({ ...vessel, burnProgram: program })) };
}

const saveOf = (world: WorldState): Record<string, unknown> =>
  JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null, records: emptyRecords() }, catalog))) as Record<string, unknown>;

/** A format 33 plan (no node step, no picked time), part way through its coast. */
const OLD_PLAN: PlanProgram = {
  kind: 'plan',
  targetId: 'lumen',
  steps: [
    { kind: 'burn', aim: 'toTarget', throttle: 1, until: { kind: 'share', share: 0.25 } },
    { kind: 'coast', until: { kind: 'brakePoint' } },
    { kind: 'brake', throttle: 1, stopM: 2_000_000 },
  ],
  index: 1,
  stepStartS: 4_000,
  stepBurnedMS: 0,
  stepStartDistanceM: 3.5e10,
};

/** A plan made on the map: coast to a picked time, a node burn, then a second one later. */
const MAP_PLAN: PlanProgram = {
  kind: 'plan',
  steps: [
    { kind: 'coast', until: { kind: 'at', s: 5_000.25 } },
    { kind: 'node', progradeMS: 120.5, radialMS: -8, throttle: 1 },
    { kind: 'coast', until: { kind: 'at', s: 9_000 } },
    { kind: 'node', progradeMS: -40, radialMS: 0, throttle: 0.5 },
  ],
  index: 1,
  stepStartS: 5_000.25,
  stepBurnedMS: 33.25,
};

describe('save format 34', () => {
  it('is the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(34);
  });

  it('loads a version 33 save (a probe running a plan) and writes it back unchanged', () => {
    if (!existsSync(fixtureUrl(V33))) {
      // Made once from this code: format 33 could hold exactly this world (its plan has no node step or picked time).
      writeFileSync(fixtureUrl(V33), `${JSON.stringify({ ...saveOf(probe(OLD_PLAN)), formatVersion: 33 }, null, 2)}\n`);
    }
    const raw = JSON.parse(readFileSync(fixtureUrl(V33), 'utf8')) as { formatVersion: number; world: unknown };
    expect(raw.formatVersion).toBe(33);
    const loaded = deserializeSave(raw, catalog, 'v33');
    expect(loaded.world.vessels[0]!.burnProgram).toEqual(OLD_PLAN);
    const saved = JSON.parse(JSON.stringify(serializeSave(loaded, catalog))) as { formatVersion: number; world: unknown };
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.world).toEqual(raw.world);
  });

  it('round-trips a plan made on the map exactly', () => {
    const again = deserializeSave(saveOf(probe(MAP_PLAN)), catalog, 'again');
    expect(again.world.vessels[0]!.burnProgram).toEqual(MAP_PLAN);
  });

  it('refuses a node burn with no throttle or a picked time that is not a number', () => {
    const steps = MAP_PLAN.steps;
    const noThrottle = saveOf(probe({ ...MAP_PLAN, steps: [steps[0]!, { kind: 'node', progradeMS: 10, radialMS: 0, throttle: 0 }] }));
    expect(() => deserializeSave(noThrottle, catalog, 'bad')).toThrow();
    const badTime = saveOf(probe({ ...MAP_PLAN, index: 0, steps: [{ kind: 'coast', until: { kind: 'at', s: Number.NaN } }] }));
    expect(() => deserializeSave(badTime, catalog, 'bad')).toThrow();
  });
});
