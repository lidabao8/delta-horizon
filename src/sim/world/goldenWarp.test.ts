import { describe, expect, it } from 'vitest';
import { deserializeSave, serializeSave } from '../save/game';
import { starterRocket } from '../testing/catalog';
import { golden, normalise, record, warpIndexOf, type Script } from '../testing/golden';
import { testSim } from '../testing/sim';
import { findScenario } from './scenarios';

/**
 * Golden regression for Milestone 4b: what rails warp did before step B3
 * changed `railsTick` and the save format, recorded on their own so that no
 * older record was rewritten. The warp level is recorded and chosen by kind
 * and factor (`warpWorldSnapshot`, `warpIndexOf`), never by its index, so
 * B5's new physics levels, which move every rails index, leave these records
 * valid. Every number must match bit for bit.
 *
 * To record these alone (only when a change to warp is meant):
 * `UPDATE_GOLDEN=1 npx vitest run src/sim/world/goldenWarp.test.ts`.
 * `npm run golden:update` does not include this file.
 */

const sim = testSim();
const tuning = sim.catalog.tuning;
const rails = (factor: number) => warpIndexOf(tuning, 'rails', factor);

/** Top rails warp from the first tick, and nothing else. */
const warpAtTop: Script = (tick) => (tick === 0 ? [{ type: 'setWarp', index: rails(100_000) }] : []);

describe('rails warp, as it was before Milestone 4b', () => {
  it('on the way to the moon at the top level: into Lumen’s sphere, and stopped before the ground', () => {
    const start = findScenario('transfer').build(sim, starterRocket());
    const { checkpoints, events } = record(start, sim, warpAtTop, 60, 1, 'warp');
    const recorded = golden('golden/warp-transfer-to-lumen.json', () => normalise({ checkpoints, events }));
    expect(normalise({ checkpoints, events })).toEqual(recorded);
    // What the record holds, said in words: the change of sphere, then the stop before the ground.
    expect(events.map((event) => (event as { type: string }).type)).toEqual(['soiChanged', 'warpStopped']);
  });

  it('in low orbit with a node: warp stops before the burn', () => {
    const start = findScenario('low-orbit').build(sim, starterRocket());
    const script: Script = (tick, world) =>
      tick === 0
        ? [
            { type: 'setNode', timeS: world.timeS + 1500, progradeMS: 120, radialMS: -15 },
            { type: 'setWarp', index: rails(1000) },
          ]
        : [];
    const { checkpoints, events } = record(start, sim, script, 120, 2, 'warp');
    const recorded = golden('golden/warp-low-orbit-node.json', () => normalise({ checkpoints, events }));
    expect(normalise({ checkpoints, events })).toEqual(recorded);
    expect(events).toContainEqual(expect.objectContaining({ type: 'warpStopped', reason: 'maneuver' }));
  });
});

describe('a version 6 save taken mid-rails-warp', () => {
  it('loads and goes on exactly as recorded: into Lumen’s sphere and stopped before the ground', () => {
    const save = golden(
      '../save/fixtures/save-v6-warp.json',
      () => {
        const start = findScenario('transfer').build(sim, starterRocket());
        const script: Script = (tick) => (tick === 0 ? [{ type: 'setWarp', index: rails(10_000) }] : []);
        const { final } = record(start, sim, script, 5, 5, 'warp');
        return serializeSave({ world: final, revertToLaunch: null, revertToBuilder: null }, sim.catalog);
      },
      { writeOnce: true },
    );
    expect(save).toMatchObject({ formatVersion: 6 });
    const fly = () => record(deserializeSave(save, sim.catalog, 'save-v6-warp.json').world, sim, () => [], 150, 5, 'warp');
    const after = golden('../save/fixtures/save-v6-warp-after.json', () => normalise({ checkpoints: fly().checkpoints, events: fly().events }), {
      writeOnce: true,
    });
    const flown = fly();
    expect(normalise({ checkpoints: flown.checkpoints, events: flown.events })).toEqual(after);
    expect(flown.events.map((event) => (event as { type: string }).type)).toEqual(['soiChanged', 'warpStopped']);
  });
});

