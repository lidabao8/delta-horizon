import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { deserializeSave, serializeSave } from '../save/game';
import { starterRocket } from '../testing/catalog';
import { boosterRocket, comparisonBoosted, orbiter, sounder, spaceHopper } from '../testing/designs';
import { tanker, tug } from '../testing/docking';
import { golden, normalise, record, type Script } from '../testing/golden';
import { legLander } from '../testing/landers';
import { rcsCraft } from '../testing/rcs';
import { testSim } from '../testing/sim';
import { assemble, fullPropellant } from '../vessel/assemble';
import { staged, vesselStats } from '../vessel/deltaV';
import { dragProfile } from '../vessel/drag';
import { feedPlan, fireableEngines, rcsThrusters } from '../vessel/feed';
import { contactShape, massProps } from '../vessel/massProps';
import { findScenario } from './scenarios';
import { applyCommand } from './commands';
import { vesselAssembly } from '../vessel/merged';

/**
 * Golden regression for Milestone 7b, taken in step B0 before blueprint
 * format 3 and the assembly of docked vessels change anything: the assembly
 * figures of every kind of design the game has, and a version 8 save in the
 * middle of a rendezvous with where it goes. Derived results and chosen
 * fields only (not whole `assemble` or `feedPlan` objects), so B2 may add
 * what it needs to the parts without breaking these. Every number must match
 * bit for bit.
 *
 * To record these alone: `UPDATE_GOLDEN=1 npx vitest run src/sim/world/goldenDocking.test.ts`.
 * `npm run golden:update` does not include this file. The version 8 save
 * fixtures are written once and never again.
 */

const sim = testSim();

const designs: Record<string, () => Blueprint> = {
  starter: starterRocket,
  sounder: () => sounder,
  'space-hopper': () => spaceHopper,
  orbiter: () => orbiter,
  boosters: () => boosterRocket(),
  'boosters-upper-stage': () => boosterRocket({ upperStage: true, crossfeed: true }),
  asparagus: () => comparisonBoosted(true),
  lopsided: () => boosterRocket({ sides: ['left'] }),
  legged: () => legLander(),
  rcs: () => rcsCraft(),
  tug: () => tug({ sidePort: true }),
  tanker: () => tanker(),
};

/** The assembly figures B2 must leave unchanged for every design with nothing reversed or docked. */
function assemblyFigures(blueprint: Blueprint) {
  const assembly = assemble(blueprint, sim.catalog);
  const full = fullPropellant(assembly);
  const half = Object.fromEntries(Object.entries(full).map(([id, kg]) => [id, kg / 2]));
  const empty = Object.fromEntries(Object.keys(full).map((id) => [id, 0]));
  const fullProps = massProps(assembly, full);
  const tuning = sim.catalog.tuning;
  const control = { minRadS2: tuning.turnAcceleration.minRadS2, maxRadS2: tuning.turnAcceleration.maxRadS2, warnFraction: tuning.thrustOffsetWarnFraction };
  const pools = (propellant: Record<string, number>, withThrusters: boolean) => {
    const plan = feedPlan(assembly, propellant, withThrusters);
    return {
      pools: plan.pools.map((pool) => ({ tanks: pool.tanks.map((tank) => tank.instanceId), amountKg: pool.amountKg })),
      engines: plan.engines.map((engine) => ({ id: engine.part.instanceId, pool: engine.pool, tier: engine.tier.map((tank) => tank.instanceId) })),
      thrusters: plan.thrusters.map((thruster) => ({ id: thruster.part.instanceId, pool: thruster.pool })),
    };
  };
  return {
    parts: assembly.allParts.map((part) => ({
      id: part.instanceId,
      partId: part.def.id,
      parentId: part.parentId,
      column: part.column,
      diameterM: part.diameterM,
      heightM: part.heightM,
      bottomM: part.bottomM,
      centreM: part.centreM,
      acrossM: part.acrossM,
      dryMassKg: part.dryMassKg,
      propellantCapacityKg: part.propellantCapacityKg,
      stage: part.stage,
    })),
    columns: assembly.columns.map((column) => column.map((part) => part.instanceId)),
    sideParts: assembly.sideParts.map((part) => part.instanceId),
    heightM: assembly.heightM,
    lowestM: assembly.lowestM,
    massFull: fullProps,
    massHalf: massProps(assembly, half),
    massEmpty: massProps(assembly, empty),
    drag: dragProfile(assembly),
    contactStowed: contactShape(assembly, fullProps, false),
    contactOut: contactShape(assembly, fullProps, true),
    stats: vesselStats(staged(blueprint, sim.catalog), sim.catalog, { gravityMS2: 9.80665, control }),
    reach: fireableEngines(assembly).map((engine) => ({ id: engine.part.instanceId, reach: engine.reach.map((tank) => tank.instanceId) })),
    rcsReach: rcsThrusters(assembly).map((thruster) => ({ id: thruster.part.instanceId, reach: thruster.reach.map((tank) => tank.instanceId) })),
    feedFull: pools(full, false),
    feedHalf: pools(half, false),
    feedFullWithRcs: pools(full, true),
  };
}

describe('golden regression: assembly figures of every kind of design, before Milestone 7b', () => {
  it.each(Object.keys(designs))('%s', (name) => {
    const fresh = () => assemblyFigures(designs[name]!());
    expect(normalise(fresh())).toEqual(golden(`golden/docking/assembly-${name}.json`, fresh));
  });
});

describe('a version 8 save taken in the middle of a rendezvous, before Milestone 7b changed the format', () => {
  it('loads and goes on exactly as recorded, RCS firing and the target kept', () => {
    const save = golden(
      '../save/fixtures/save-v8-rendezvous.json',
      () => {
        // The RCS craft targets the vessel ahead and fires forward for a few seconds; saved while firing.
        const script: Script = (tick) =>
          tick === 0
            ? [{ type: 'setTarget', kind: 'vessel', id: 'vessel-1' }, { type: 'setSasMode', mode: 'target' }, { type: 'setTranslate', along: 1, across: 0 }]
            : [];
        const { final } = record(findScenario('rcs-pair').build(sim, starterRocket()), sim, script, 240, 240, 'warp');
        return serializeSave({ world: final, revertToLaunch: null, revertToBuilder: null }, sim.catalog);
      },
      { writeOnce: true },
    );
    expect(save).toMatchObject({ formatVersion: 8 });
    const loaded = deserializeSave(save, sim.catalog, 'save-v8-rendezvous.json').world;
    expect(loaded.target).toMatchObject({ kind: 'vessel', id: 'vessel-1' });
    expect(loaded.vessels.find((vessel) => vessel.id === loaded.activeVesselId)!.translate).toEqual({ along: 1, across: 0 });
    // Fires on for two seconds, then lets go, and coasts.
    const script: Script = (tick) => (tick === 120 ? [{ type: 'setTranslate', along: 0, across: 0 }] : []);
    const fly = () => record(deserializeSave(save, sim.catalog, 'save-v8-rendezvous.json').world, sim, script, 900, 150, 'warp');
    const after = golden('../save/fixtures/save-v8-rendezvous-after.json', () => normalise({ checkpoints: fly().checkpoints, events: fly().events }), {
      writeOnce: true,
    });
    const flown = fly();
    expect(normalise({ checkpoints: flown.checkpoints, events: flown.events })).toEqual(after);
    expect(flown.final.vessels).toHaveLength(2);
  });
});

describe('a docked pair, recorded once docking worked (Milestone 7b step B2b)', () => {
  it('flies as one: both engines lit and opposed, then the partner staged, coasting', () => {
    // The developer scenario's tugs, docked nose to nose: Space lights the host's engine, then the partner's (turned);
    // full throttle for ten seconds (they cancel), then cut, and a coast with SAS hold.
    const script: Script = (tick) =>
      tick === 0
        ? [{ type: 'stage' }, { type: 'stage' }, { type: 'setThrottle', value: 1 }]
        : tick === 600
          ? [{ type: 'setThrottle', value: 0 }]
          : [];
    const { checkpoints, events, final } = record(findScenario('docked-pair').build(sim, starterRocket()), sim, script, 1200, 150, 'warp');
    expect(normalise({ checkpoints, events })).toEqual(golden('golden/docking/flight-docked-pair.json', () => normalise({ checkpoints, events })));
    expect(final.vessels).toHaveLength(1);
    expect(final.vessels[0]!.docked).toHaveLength(1);
  });
});

describe('a docked pair undocking, recorded once undocking worked (Milestone 7b step B5)', () => {
  it("the pair's mass properties, drag and contact before, each half's after, and a minute of flight", () => {
    const docked = findScenario('docked-pair').build(sim, starterRocket());
    const figures = (world: typeof docked) =>
      world.vessels.map((vessel) => {
        const assembly = vesselAssembly(vessel, sim.catalog);
        const props = massProps(assembly, vessel.propellant);
        return { id: vessel.id, name: vessel.name, docked: vessel.docked.length, mass: props, drag: dragProfile(assembly), contact: contactShape(assembly, props, false) };
      });
    const result = applyCommand(docked, { type: 'undock', portId: 'port' }, sim);
    const script: Script = () => [];
    const { checkpoints, events } = record(result.world, sim, script, 3600, 600, 'warp');
    const fresh = () => normalise({ before: figures(docked), after: figures(result.world), undocked: result.events, checkpoints, events });
    expect(fresh()).toEqual(golden('golden/docking/undock-docked-pair.json', fresh));
  });
});

describe('a version 9 save with a docked pair, written once (Milestone 7b review)', () => {
  it('migrates to format 10 (each dock led by its partner, no engine switched off) and flies on as recorded', () => {
    const save = golden(
      '../save/fixtures/save-v9-docked.json',
      () => {
        // The docked pair as format 9 stored it: format 10's `lead` and `disabledEngines` taken out.
        const world = findScenario('docked-pair').build(sim, starterRocket());
        const file = JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog)));
        const strip = (vessel: any): any => {
          const { disabledEngines: _e, ...rest } = vessel;
          return { ...rest, docked: rest.docked.map(({ lead: _l, ...dock }: any) => ({ ...dock, partner: strip(dock.partner) })) };
        };
        return { ...file, formatVersion: 9, world: { ...file.world, vessels: file.world.vessels.map(strip) } };
      },
      { writeOnce: true },
    );
    expect(save).toMatchObject({ formatVersion: 9 });
    const loaded = deserializeSave(save, sim.catalog, 'save-v9-docked.json').world;
    expect(loaded.vessels[0]!.docked[0]!.lead).toBe(loaded.vessels[0]!.docked[0]!.partner.id);
    expect(loaded.vessels[0]!.disabledEngines).toEqual([]);
    expect(loaded.vessels[0]!.docked[0]!.partner.disabledEngines).toEqual([]);
    const fly = () => record(deserializeSave(save, sim.catalog, 'save-v9-docked.json').world, sim, () => [], 600, 150, 'warp');
    const after = golden('../save/fixtures/save-v9-docked-after.json', () => normalise({ checkpoints: fly().checkpoints, events: fly().events }), { writeOnce: true });
    const flown = fly();
    expect(normalise({ checkpoints: flown.checkpoints, events: flown.events })).toEqual(after);
  });
});
