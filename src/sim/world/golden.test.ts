import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { serializeDesign } from '../save/design';
import { deserializeSave, serializeSave } from '../save/game';
import { starterRocket } from '../testing/catalog';
import { lumenRocket, orbiter, sounder, spaceHopper } from '../testing/designs';
import { golden, normalise, record, worldSnapshot, type Script } from '../testing/golden';
import { singleStageRocket, testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { assemble, fullPropellant } from '../vessel/assemble';
import { staged, vesselStats, type VesselStats } from '../vessel/deltaV';
import { dragProfile, type DragProfile } from '../vessel/drag';
import { massProps, standingHeightM, type MassProps } from '../vessel/massProps';
import { splitAtDecoupler, stageList } from '../vessel/staging';
import type { Command } from './commands';
import { flightReadouts } from './readouts';
import { findScenario } from './scenarios';
import { spawnInFlight } from './spawn';
import { firstNode, activeVessel, emptyWorld, type WorldState } from './state';

/**
 * Golden regression: what stack-only rockets did before Milestone 3 changed
 * the vessel model (side attachment, several engines, stored staging). Every
 * number must match bit-for-bit. If one of these fails, a change has altered
 * how existing rockets fly: that is a balance change and needs the user's
 * agreement, not a new recording.
 */

const sim = testSim();
const EVERY = 120;

const stagePropellant = (world: WorldState): number => {
  const vessel = activeVessel(world);
  return vessel ? flightReadouts(vessel, world.timeS, sim).stagePropellantKg : 0;
};

const altitude = (world: WorldState): number => {
  const vessel = activeVessel(world);
  return vessel ? flightReadouts(vessel, world.timeS, sim).altitudeM : 0;
};

/**
 * The scripted pilot's ascent: lift off, push east for 100 ticks once 1 km
 * up, SAS prograde 240 ticks later, staging whenever the stage runs dry, with
 * 4× warp for a while. Made fresh for each run, as it remembers when it turned.
 */
const ascent = (): Script => {
  let kickAt = -1;
  return (tick, world) => {
    const commands: Command[] = [];
    if (tick === 0) commands.push({ type: 'stage' }, { type: 'setThrottle', value: 1 });
    if (kickAt < 0 && tick > 0 && altitude(world) > 1000) {
      kickAt = tick;
      commands.push({ type: 'setSteer', value: -1 });
    }
    if (kickAt > 0 && tick === kickAt + 100) commands.push({ type: 'setSteer', value: 0 });
    if (kickAt > 0 && tick === kickAt + 340) commands.push({ type: 'setSasMode', mode: 'prograde' });
    if (tick === 2400) commands.push({ type: 'setWarp', index: 3 });
    if (tick === 4800) commands.push({ type: 'setWarp', index: 0 });
    if (tick > 0 && stagePropellant(world) <= 0) commands.push({ type: 'stage' });
    return commands;
  };
};

/** Drops each stage early, still full of propellant, then arms the parachute with the lander engine burning. */
const earlyDrops: Script = (tick) => {
  if (tick === 0) return [{ type: 'stage' }, { type: 'setThrottle', value: 1 }];
  if (tick === 300 || tick === 600) return [{ type: 'stage' }];
  if (tick === 700) return [{ type: 'stage' }, { type: 'setSteer', value: 1 }];
  if (tick === 760) return [{ type: 'setSteer', value: 0 }];
  if (tick === 900) return [{ type: 'setThrottle', value: 0 }];
  return [];
};

/** The career's first hop: straight up, then the parachute once the engine is out. */
const hop: Script = (tick, world) => {
  if (tick === 0) return [{ type: 'stage' }, { type: 'setThrottle', value: 1 }];
  if (tick === 400) return [{ type: 'setSteer', value: 1 }];
  if (tick === 430) return [{ type: 'setSteer', value: 0 }];
  if (tick === 1200) return [{ type: 'setWarp', index: 3 }];
  if (tick > 0 && tick % 60 === 0 && stagePropellant(world) <= 0) return [{ type: 'stage' }];
  return [];
};

/** The lander alone, over Lumen's surface, coming down at `descentMS` with its nose `tiltRad` off vertical. */
function lumenTouchdown(descentMS: number, tiltRad: number): WorldState {
  let rocket: Blueprint = starterRocket();
  for (const action of stageList(assemble(rocket, sim.catalog))) {
    if (action.kind === 'decouple') rocket = splitAtDecoupler(rocket, action.decouplerId).upper;
  }
  const lumen = getBody(sim.bodies, 'lumen');
  const longitudeRad = 0.3;
  const state = surfaceStateAt(lumen, longitudeRad, 0, 8);
  const radiusM = Math.hypot(state.r.x, state.r.y);
  const up = { x: state.r.x / radiusM, y: state.r.y / radiusM };
  const angle = Math.atan2(state.r.y, state.r.x) + tiltRad;
  return spawnInFlight(
    emptyWorld(),
    rocket,
    'lumen',
    { r: state.r, v: { x: state.v.x - descentMS * up.x, y: state.v.y - descentMS * up.y } },
    angle,
    sim,
  ).world;
}

const coast: Script = () => [];

/** Lights the engine on the pad and leaves it burning: too weak to lift off, it drains its tank where it stands. */
const staticFire: Script = (tick) => (tick === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 1 }] : []);

/** From low orbit: plans a 100 m/s prograde burn half a minute ahead and flies it with SAS on Maneuver. */
const nodeBurn: Script = (tick, world) => {
  const vessel = activeVessel(world);
  if (!vessel) return [];
  if (tick === 0) {
    return [
      { type: 'setNode', timeS: world.timeS + 30, progradeMS: 100, radialMS: 0 },
      { type: 'setSasMode', mode: 'maneuver' },
    ];
  }
  const info = flightReadouts(vessel, world.timeS, sim).node;
  if (firstNode(vessel) && vessel.throttle === 0 && info && (info.startInS ?? 0) <= 0) return [{ type: 'setThrottle', value: 1 }];
  if (!firstNode(vessel) && vessel.throttle > 0) return [{ type: 'setThrottle', value: 0 }];
  return [];
};

/** Stages right through on the pad with the throttle at zero: every separation starts from a landed vessel. */
const padDrops: Script = (tick) => (tick % 60 === 0 && tick <= 180 ? [{ type: 'stage' }] : []);

/** A capsule held down by an engine at its lowest thrust limit, over a small tank. */
const staticFireRocket = (): Blueprint =>
  blueprintFromStack('Static fire', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: { diameterM: 0.6, lengthM: 0.5 } },
    { id: 'engine', partId: 'engine-a', params: { thrustLimit: 0.01 } },
  ]);

/** One stage drawing on three tanks of different sizes, then a lander. */
const threeTanks = (): Blueprint =>
  blueprintFromStack('Three tanks', [
    { id: 'chute', partId: 'parachute' },
    { id: 'capsule', partId: 'capsule' },
    { id: 'lander-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
    { id: 'lander-engine', partId: 'engine-a', params: { thrustLimit: 0.3 } },
    { id: 'decoupler', partId: 'decoupler' },
    { id: 'tank-a', partId: 'tank', params: { diameterM: 1.25, lengthM: 1.1 } },
    { id: 'tank-b', partId: 'tank', params: { diameterM: 1, lengthM: 2.3 } },
    { id: 'tank-c', partId: 'tank', params: { diameterM: 1.25, lengthM: 1.7 } },
    { id: 'engine', partId: 'engine-a' },
  ]);

/** After loading mid-ascent: stage whenever the stage runs dry, at 4× warp from tick 600. */
const stageWhenDry: Script = (tick, world) => {
  const commands: Command[] = [];
  if (tick === 600) commands.push({ type: 'setWarp', index: 3 });
  if (stagePropellant(world) <= 0) commands.push({ type: 'stage' });
  return commands;
};

const flights: Record<string, () => { world: WorldState; script: () => Script; ticks: number }> = {
  'starter-ascent': () => ({ world: findScenario('pad').build(sim, starterRocket()), script: ascent, ticks: 9000 }),
  'starter-early-drops': () => ({ world: findScenario('pad').build(sim, starterRocket()), script: () => earlyDrops, ticks: 2400 }),
  'career-hop': () => ({ world: findScenario('career-pad').build(sim, starterRocket()), script: () => hop, ticks: 7200 }),
  'lumen-tilted-touchdown': () => ({ world: lumenTouchdown(5, 0.2), script: () => coast, ticks: 900 }),
  'lumen-crash': () => ({ world: lumenTouchdown(12, 0), script: () => coast, ticks: 600 }),
  'static-fire': () => ({ world: findScenario('pad').build(sim, staticFireRocket()), script: () => staticFire, ticks: 7200 }),
  'node-burn': () => ({ world: findScenario('low-orbit').build(sim, starterRocket()), script: () => nodeBurn, ticks: 3000 }),
  'three-tanks': () => ({ world: findScenario('pad').build(sim, threeTanks()), script: ascent, ticks: 6000 }),
  'pad-drops': () => ({ world: findScenario('pad').build(sim, starterRocket()), script: () => padDrops, ticks: 1200 }),
};

describe('golden regression: stack-only flights fly exactly as before Milestone 3', () => {
  it.each(Object.keys(flights))('%s', (name) => {
    const { world, script, ticks } = flights[name]!();
    const fresh = () => {
      const { checkpoints, events } = record(world, sim, script(), ticks, EVERY);
      return { checkpoints, events };
    };
    const stored = golden(`golden/flight-${name}.json`, fresh);
    expect(normalise(fresh())).toEqual(stored);
  }, 60_000);
});

const designs: Record<string, () => Blueprint> = {
  starter: starterRocket,
  single: () => singleStageRocket(),
  'single-limited': () => singleStageRocket(0.1),
  sounder: () => sounder,
  'space-hopper': () => spaceHopper,
  orbiter: () => orbiter,
  'lumen-rocket': () => lumenRocket('Lumen rocket', 0.1),
  'three-tanks': threeTanks,
};

/** The figures a single stack had before Milestone 3; later fields (all zero for a stack) are checked separately. */
const stackMass = ({ massKg, propellantKg, comM, inertiaKgM2 }: MassProps) => ({ massKg, propellantKg, comM, inertiaKgM2 });
const stackDrag = ({ noseFirstM2, tailFirstM2, sideAreaM2 }: DragProfile) => ({ noseFirstM2, tailFirstM2, sideAreaM2 });
const stackStats = ({ stages, totalMassKg, totalVacuumDeltaVMS, totalSeaLevelDeltaVMS }: VesselStats) => ({
  stages: stages.map(({ stageNumber, engineId, thrustLimit, startMassKg, endMassKg, propellantKg, burnTimeS, vacuum, seaLevel }) => ({
    stageNumber,
    engineId,
    thrustLimit,
    startMassKg,
    endMassKg,
    propellantKg,
    burnTimeS,
    vacuum,
    seaLevel,
  })),
  totalMassKg,
  totalVacuumDeltaVMS,
  totalSeaLevelDeltaVMS,
});

/** Everything the readouts and the sim derive from a design before it flies. */
function designFigures(blueprint: Blueprint) {
  const assembly = assemble(blueprint, sim.catalog);
  const empty = Object.fromEntries(Object.keys(fullPropellant(assembly)).map((id) => [id, 0]));
  return {
    parts: assembly.core.map((part) => ({
      id: part.instanceId,
      diameterM: part.diameterM,
      heightM: part.heightM,
      dryMassKg: part.dryMassKg,
      propellantCapacityKg: part.propellantCapacityKg,
      thrustLimit: part.thrustLimit,
      bottomM: part.bottomM,
      centreM: part.centreM,
    })),
    heightM: assembly.heightM,
    maxDiameterM: assembly.maxDiameterM,
    massFull: stackMass(massProps(assembly, fullPropellant(assembly))),
    massEmpty: stackMass(massProps(assembly, empty)),
    drag: stackDrag(dragProfile(assembly)),
    stages: stageList(assembly),
    statsCradle: stackStats(vesselStats(staged(blueprint, sim.catalog), sim.catalog, { gravityMS2: 9.80665 })),
    statsLumen: stackStats(vesselStats(staged(blueprint, sim.catalog), sim.catalog, { gravityMS2: 1.6, seaLevelPressurePa: 0 })),
  };
}

describe('golden regression: design figures are exactly as before Milestone 3', () => {
  it.each(Object.keys(designs))('%s', (name) => {
    const fresh = () => designFigures(designs[name]!());
    expect(normalise(fresh())).toEqual(golden(`golden/design-${name}.json`, fresh));
    // What Milestone 3 added is exactly nothing for a single stack.
    const assembly = assemble(designs[name]!(), sim.catalog);
    const props = massProps(assembly, fullPropellant(assembly));
    expect(assembly.allParts).toEqual(assembly.core);
    expect(props.comAcrossM).toBe(0);
    expect(assembly.lowestM).toBe(0);
    expect(standingHeightM(assembly, props)).toBe(props.comM);
    expect(dragProfile(assembly).legsNoseFirstM2).toBe(0);
    expect(dragProfile(assembly).legsTailFirstM2).toBe(0);
  });
});

/**
 * Old-format records that cannot be made again once the formats change:
 * a version 5 save mid-flight (engine lit, parachute armed, debris about,
 * both revert points) with where it goes over the next ticks, and a version 1
 * design file. They are written once and never replaced.
 */
describe('golden regression: old formats', () => {
  const continueTicks = 1200;

  it('a version 5 save, loaded, flies on exactly as recorded', () => {
    const save = golden(
      '../save/fixtures/save-v5.json',
      () => {
        const builder = emptyWorld();
        const pad = findScenario('pad').build(sim, starterRocket());
        const { final } = record(pad, sim, earlyDrops, 800, 800);
        return serializeSave({ world: final, revertToLaunch: pad, revertToBuilder: builder }, sim.catalog);
      },
      { writeOnce: true },
    );
    const after = golden(
      '../save/fixtures/save-v5-after.json',
      () => {
        const loaded = deserializeSave(save, sim.catalog, 'save-v5.json');
        return record(loaded.world, sim, coast, continueTicks, 300).checkpoints;
      },
      { writeOnce: true },
    );
    const loaded = deserializeSave(save, sim.catalog, 'save-v5.json');
    expect(normalise(record(loaded.world, sim, coast, continueTicks, 300).checkpoints)).toEqual(after);
    expect(loaded.revertToLaunch && worldSnapshot(loaded.revertToLaunch).vessels.length).toBe(1);
  }, 60_000);

  it('a version 5 save taken mid-ascent, every stage still to fire, stages on exactly as recorded', () => {
    const save = golden(
      '../save/fixtures/save-v5-ascent.json',
      () => {
        const pad = findScenario('pad').build(sim, starterRocket());
        const { final } = record(pad, sim, ascent(), 1200, 1200);
        return serializeSave({ world: final, revertToLaunch: pad, revertToBuilder: emptyWorld() }, sim.catalog);
      },
      { writeOnce: true },
    );
    const fly = () => record(deserializeSave(save, sim.catalog, 'save-v5-ascent.json').world, sim, stageWhenDry, 6000, 300);
    const after = golden('../save/fixtures/save-v5-ascent-after.json', () => normalise({ checkpoints: fly().checkpoints, events: fly().events }), {
      writeOnce: true,
    });
    const flown = fly();
    expect(normalise({ checkpoints: flown.checkpoints, events: flown.events })).toEqual(after);
  }, 60_000);

  it('the revert point of a version 5 save, loaded, flies the early drops exactly as recorded', () => {
    const save = golden('../save/fixtures/save-v5.json', () => {
      throw new Error('save-v5.json must already exist');
    }, { writeOnce: true });
    const pad = deserializeSave(save, sim.catalog, 'save-v5.json').revertToLaunch!;
    const { checkpoints, events } = record(pad, sim, earlyDrops, 2400, EVERY);
    expect(normalise({ checkpoints, events })).toEqual(golden('golden/flight-starter-early-drops.json', () => ({ checkpoints, events })));
  }, 60_000);

  it('a version 1 design file is kept', () => {
    const file = golden('../save/fixtures/design-v1.json', () => serializeDesign(starterRocket()), { writeOnce: true });
    expect(file).toMatchObject({ kind: 'delta-horizon-design', formatVersion: 1 });
  });
});
