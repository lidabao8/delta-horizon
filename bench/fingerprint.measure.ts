import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { starterRocket } from '../src/sim/testing/catalog';
import { testSim } from '../src/sim/testing/sim';
import type { Command } from '../src/sim/world/commands';
import { SCENARIOS } from '../src/sim/world/scenarios';
import type { WorldState } from '../src/sim/world/state';
import { tickWorld, warpLevels } from '../src/sim/world/warp';

/**
 * Milestone R: a fingerprint of every dev scenario, to show that a change leaves
 * existing flights exactly as they were. Each scenario is flown a few ways (engines
 * on at 1×, then each warp level) and the world is hashed. Run it on two commits
 * and compare the files: `FP_OUT=fp.json npx vitest run --config bench/vitest.config.ts bench/fingerprint.measure.ts`.
 */

const sim = testSim();

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v))).digest('hex').slice(0, 16);
}

function fly(world: WorldState, ticks: number, first: Command[]): WorldState {
  let current = world;
  for (let tick = 0; tick < ticks; tick += 1) current = tickWorld(current, tick === 0 ? first : [], sim).world;
  return current;
}

it('fingerprints every scenario', () => {
  const out: Record<string, string> = {};
  const levels = warpLevels(sim.catalog.tuning);
  for (const scenario of SCENARIOS) {
    const runs: [string, () => WorldState][] = [
      ['burn', () => fly(scenario.build(sim, starterRocket()), 240, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }])],
      ...levels.map((_, index): [string, () => WorldState] => [`warp${index}`, () => fly(scenario.build(sim, starterRocket()), 40, [{ type: 'setWarp', index }])]),
    ];
    for (const [name, run] of runs) {
      try {
        out[`${scenario.id}/${name}`] = hash(run());
      } catch (error) {
        out[`${scenario.id}/${name}`] = `error: ${String(error).slice(0, 80)}`;
      }
    }
  }
  writeFileSync(process.env.FP_OUT ?? 'fingerprint.json', `${JSON.stringify(out, null, 1)}\n`);
});
