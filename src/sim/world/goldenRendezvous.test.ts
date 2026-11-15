import { describe, expect, it } from 'vitest';
import { deserializeSave, serializeSave } from '../save/game';
import { starterRocket } from '../testing/catalog';
import { golden, normalise, record, warpIndexOf, type Script } from '../testing/golden';
import { TARGET_ID, pairInOrbit } from '../testing/pairs';
import { testSim } from '../testing/sim';
import { findScenario } from './scenarios';
import { activeVessel } from './state';
import { tickWorld } from './warp';

/**
 * Golden regression for Milestone 7: what two vessels flying close together
 * did before rendezvous and docking changed anything (step A0), recorded on
 * their own so that no older record was rewritten. Until this milestone
 * nothing recorded two vessels in physics at once. The two here never touch:
 * they start 150 m apart and drift a few tens of meters, so these records
 * also prove that vessels out of each other's reach fly exactly as before
 * once vessels collide (step B3). Every number must match bit for bit.
 *
 * To record these alone (only when a change to flight is meant):
 * `UPDATE_GOLDEN=1 npx vitest run src/sim/world/goldenRendezvous.test.ts`.
 * `npm run golden:update` does not include this file. The version 7 save
 * fixtures are written once and never again.
 */

const sim = testSim();
const tuning = sim.catalog.tuning;

const coast: Script = () => [];
const atFour: Script = (tick) => (tick === 0 ? [{ type: 'setWarp', index: warpIndexOf(tuning, 'physics', 4) }] : []);

describe('two vessels close together, as they flew before Milestone 7', () => {
  it('coast for three minutes at 1×, one on Hold and one turning with SAS off', () => {
    const { checkpoints, events, final } = record(pairInOrbit(sim), sim, coast, 10_800, 600, 'warp');
    const recorded = golden('golden/rendezvous-pair-coast.json', () => normalise({ checkpoints, events }));
    expect(normalise({ checkpoints, events })).toEqual(recorded);
    // Both stayed in physics, side by side, and nothing happened to either.
    expect(final.vessels.map((vessel) => vessel.motion.kind)).toEqual(['physics', 'physics']);
    expect(events).toEqual([]);
  });

  it('coast for the same three minutes at 4× physics warp', () => {
    const { checkpoints, events, final } = record(pairInOrbit(sim), sim, atFour, 2_700, 150, 'warp');
    const recorded = golden('golden/rendezvous-pair-coast-4x.json', () => normalise({ checkpoints, events }));
    expect(normalise({ checkpoints, events })).toEqual(recorded);
    expect(final.vessels.map((vessel) => vessel.motion.kind)).toEqual(['physics', 'physics']);
  });
});

describe('a vessel that is not flown, inside the physics range', () => {
  it('keeps its attitude on Hold, exactly', () => {
    let world = pairInOrbit(sim);
    const held = 1.234;
    world = {
      ...world,
      vessels: world.vessels.map((vessel) =>
        vessel.id === TARGET_ID ? { ...vessel, sasMode: 'hold' as const, angularRateRadS: 0, angleRad: held, sasHoldAngleRad: held } : vessel,
      ),
    };
    for (let tick = 0; tick < 600; tick += 1) world = tickWorld(world, [], sim).world;
    const target = world.vessels.find((vessel) => vessel.id === TARGET_ID)!;
    expect(target.motion.kind).toBe('physics');
    expect(target.angleRad).toBe(held);
    expect(target.angularRateRadS).toBe(0);
  });

  it('keeps turning with SAS off, and stops turning once it has been on rails', () => {
    let world = pairInOrbit(sim);
    for (let tick = 0; tick < 60; tick += 1) world = tickWorld(world, [], sim).world;
    const turning = world.vessels.find((vessel) => vessel.id === TARGET_ID)!;
    expect(turning.angularRateRadS).toBe(0.02);
    // Flying the other vessel puts both on rails for a moment: the one left stops turning and holds where it points.
    const flownId = activeVessel(world)!.id;
    world = tickWorld(world, [{ type: 'switchVessel', vesselId: TARGET_ID }], sim).world;
    world = tickWorld(world, [{ type: 'switchVessel', vesselId: flownId }], sim).world;
    const after = world.vessels.find((vessel) => vessel.id === TARGET_ID)!;
    expect(after.angularRateRadS).toBe(0);
    expect(after.motion.kind).toBe('physics');
  });
});

describe('version 7 saves taken before Milestone 7 changed the format', () => {
  it('two vessels near each other, one with a node: loads and goes on exactly as recorded', () => {
    const save = golden(
      '../save/fixtures/save-v7-pair.json',
      () => {
        const script: Script = (tick, world) =>
          tick === 0 ? [{ type: 'setNode', timeS: world.timeS + 900, progradeMS: 35, radialMS: -4 }] : [];
        const { final } = record(pairInOrbit(sim), sim, script, 300, 300, 'warp');
        return serializeSave({ world: final, revertToLaunch: null, revertToBuilder: null }, sim.catalog);
      },
      { writeOnce: true },
    );
    expect(save).toMatchObject({ formatVersion: 7 });
    const fly = () => record(deserializeSave(save, sim.catalog, 'save-v7-pair.json').world, sim, coast, 600, 100, 'warp');
    const after = golden('../save/fixtures/save-v7-pair-after.json', () => normalise({ checkpoints: fly().checkpoints, events: fly().events }), {
      writeOnce: true,
    });
    const flown = fly();
    expect(normalise({ checkpoints: flown.checkpoints, events: flown.events })).toEqual(after);
    expect(flown.final.vessels).toHaveLength(2);
  });

  it('a world at 10× rails warp loads', () => {
    const save = golden(
      '../save/fixtures/save-v7-rails10.json',
      () => {
        const start = findScenario('low-orbit').build(sim, starterRocket());
        const script: Script = (tick) => (tick === 0 ? [{ type: 'setWarp', index: warpIndexOf(tuning, 'rails', 10) }] : []);
        const { final } = record(start, sim, script, 5, 5, 'warp');
        return serializeSave({ world: final, revertToLaunch: null, revertToBuilder: null }, sim.catalog);
      },
      { writeOnce: true },
    );
    expect(save).toMatchObject({ formatVersion: 7, world: { warp: { kind: 'rails', factor: 10 } } });
    const loaded = deserializeSave(save, sim.catalog, 'save-v7-rails10.json').world;
    expect(tuning.railsWarpLevels[loaded.warpIndex - tuning.physicsWarpLevels.length]).toBe(10);
  });
});
