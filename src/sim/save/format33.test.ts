import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import type { PlanProgram } from '../world/burnPlan';
import type { BurnProgram } from '../world/burnProgram';
import { emptyRecords } from '../world/records';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 33 (2026-12-17): flight plans. A vessel's burn program can be a plan of steps (burn, coast, brake, program), with
 * the step it is on and what that step has done so far. The migration from 32 changes nothing: a format 32 save holds no plan.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixtureUrl = (name: string): URL => new URL(`./fixtures/${name}`, import.meta.url);
const V32 = 'save-v32-flip-burn.json';

/** A probe in orbit around Cradle running the given burn program. */
function probe(program: BurnProgram): WorldState {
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

/** A plan part way through its second step, with an embedded program waiting as its last step. */
const RUNNING: PlanProgram = {
  kind: 'plan',
  targetId: 'lumen',
  steps: [
    { kind: 'burn', aim: 'toTarget', throttle: 1, until: { kind: 'share', share: 0.25 } },
    { kind: 'coast', until: { kind: 'brakePoint' } },
    { kind: 'brake', throttle: 1, stopM: 2_000_000 },
    { kind: 'program', program: { kind: 'circularize' } },
  ],
  index: 2,
  stepStartS: 4_000,
  stepBurnedMS: 0,
  stepStartDistanceM: 3.5e10,
  resting: true,
};

describe('save format 33', () => {
  it('is the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(33);
  });

  it('loads a version 32 save (a probe running a flip and burn) and writes it back unchanged', () => {
    if (!existsSync(fixtureUrl(V32))) {
      // Made once from this code: format 32 could hold exactly this world (no plan in it).
      const world = probe({ kind: 'flipBurn', bodyId: 'lumen' } as BurnProgram);
      writeFileSync(fixtureUrl(V32), `${JSON.stringify({ ...saveOf(world), formatVersion: 32 }, null, 2)}\n`);
    }
    const raw = JSON.parse(readFileSync(fixtureUrl(V32), 'utf8')) as { formatVersion: number; world: unknown };
    expect(raw.formatVersion).toBe(32);
    const loaded = deserializeSave(raw, catalog, 'v32');
    expect(loaded.world.vessels[0]!.burnProgram?.kind).toBe('flipBurn');
    const saved = JSON.parse(JSON.stringify(serializeSave(loaded, catalog))) as { formatVersion: number; world: unknown };
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.world).toEqual(raw.world);
  });

  it('round-trips a running flight plan exactly', () => {
    const again = deserializeSave(saveOf(probe(RUNNING)), catalog, 'again');
    expect(again.world.vessels[0]!.burnProgram).toEqual(RUNNING);
  });

  it('refuses a plan whose target is not a body, or whose step index runs past its steps', () => {
    const noBody = saveOf(probe({ ...RUNNING, targetId: 'nowhere' }));
    expect(() => deserializeSave(noBody, catalog, 'bad')).toThrow();
    const pastEnd = saveOf(probe({ ...RUNNING, index: 9 }));
    expect(() => deserializeSave(pastEnd, catalog, 'bad')).toThrow();
  });

  it('refuses a share of the way that is not between 0 and 1', () => {
    const file = saveOf(probe(RUNNING)) as { world: { vessels: { burnProgram: { steps: { until?: { share?: number } }[] } }[] } };
    file.world.vessels[0]!.burnProgram.steps[0]!.until!.share = 1.5;
    expect(() => deserializeSave(file, catalog, 'bad')).toThrow();
  });
});
