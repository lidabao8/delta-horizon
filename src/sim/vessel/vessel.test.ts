import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../constants';
import type { Blueprint } from '../data/blueprintSchema';
import { DataError } from '../data/errors';
import { readRawStarterRocket, starterRocket, testCatalog } from '../testing/catalog';
import { relativeError } from '../testing/orbits';
import { assemble, fullPropellant } from './assemble';
import { blueprintFromStack, designIssues, parseDesign, stackIssues } from './blueprint';
import { coreColumn } from './tree';
import { burnTimeFor, rocketEquation, staged, vesselStats } from './deltaV';
import { fullMassFlowKgS, ispAt, thrustAt } from './engine';
import { contactShape, massProps, standingHeightM } from './massProps';
import { activeEngine, feedingTanks, nextStageAction, splitAtDecoupler, stageList } from './staging';

const catalog = testCatalog();
const CRADLE_GRAVITY = 9.81;
/** Read from the data file, so these tests follow a rebalance of tank and engine masses. */
const TANK_DRY = catalog.parts['tank']!.tank!.dryMassFraction;
const ENGINE_A_KG = catalog.parts['engine-a']!.dryMassKg;

const tank = (id: string, diameterM: number, lengthM: number) => ({
  id,
  partId: 'tank',
  params: { diameterM, lengthM },
});

/** Capsule, one tank, one engine: the simplest rocket. */
const singleStage = (): Blueprint =>
  blueprintFromStack('Single', [
    { id: 'capsule', partId: 'capsule' },
    tank('tank', 1.25, 2),
    { id: 'engine', partId: 'engine-a' },
  ]);

const twoStage = (): Blueprint =>
  blueprintFromStack('Two', [
    { id: 'capsule', partId: 'capsule' },
    tank('upper-tank', 1.25, 2),
    { id: 'upper-engine', partId: 'engine-a' },
    { id: 'decoupler', partId: 'decoupler' },
    tank('lower-tank', 1.25, 4),
    { id: 'lower-engine', partId: 'engine-a' },
  ]);

describe('blueprints', () => {
  it('lists the starter rocket top first, whatever part is the root', () => {
    expect(coreColumn(starterRocket()).map((part) => part.id)).toEqual([
      'parachute',
      'capsule',
      'lander-tank',
      'lander-engine',
      'decoupler-2',
      'stage-2-tank',
      'stage-2-engine',
      'decoupler-1',
      'stage-1-tank',
      'stage-1-engine',
    ]);
  });

  it('builds a blueprint from a stack and reads it back in the same order', () => {
    const blueprint = twoStage();
    expect(blueprint.parts[0]!.attachedTo).toBeNull();
    expect(blueprint.parts[3]!.attachedTo).toEqual({ instanceId: 'upper-engine', node: 'bottom' });
    expect(coreColumn(blueprint).map((part) => part.id)).toEqual(blueprint.parts.map((part) => part.id));
    expect(designIssues(blueprint, catalog)).toEqual([]);
  });

  it('rejects a blueprint without a capsule, and one with two', () => {
    const none = blueprintFromStack('Tube', [tank('tank', 1.25, 2), { id: 'engine', partId: 'engine-a' }]);
    expect(designIssues(none, catalog)).toEqual(['a rocket needs exactly one capsule, and this one has none']);
    // Debris has no capsule and is still a sound stack.
    expect(stackIssues(none, catalog)).toEqual([]);

    const two = blueprintFromStack('Twin', [
      { id: 'a', partId: 'capsule' },
      { id: 'b', partId: 'capsule' },
    ]);
    expect(designIssues(two, catalog)).toEqual(['a rocket needs exactly one capsule, and this one has 2']);

    expect(() => parseDesign(none, catalog, 'design "Tube"')).toThrow(DataError);
    expect(() => parseDesign(none, catalog, 'design "Tube"')).toThrow(/design "Tube" is not valid:\n.*exactly one capsule/);
  });

  it('rejects unknown parts, tank sizes out of range and misplaced parameters', () => {
    const raw = readRawStarterRocket();
    raw.parts[2].partId = 'tnak';
    expect(() => parseDesign(raw, catalog, 'test')).toThrow(/parts\[2\] \(lander-tank\)\.partId: unknown part "tnak"/);

    const wide = readRawStarterRocket();
    wide.parts[8].params.diameterM = 6;
    expect(() => parseDesign(wide, catalog, 'test')).toThrow(
      /parts\[8\] \(stage-1-tank\)\.params\.diameterM: must be between 0\.5 and 4 m \(got 6\)/,
    );

    const long = readRawStarterRocket();
    long.parts[8].params.lengthM = 0.1;
    expect(() => parseDesign(long, catalog, 'test')).toThrow(/lengthM: must be between 0\.375 and 9\.5 m/);

    const resizedCapsule = readRawStarterRocket();
    resizedCapsule.parts[0].params = { diameterM: 2 };
    expect(() => parseDesign(resizedCapsule, catalog, 'test')).toThrow(/only tanks, nose cones, adapters and stack decouplers can be resized/);

    const limitedTank = readRawStarterRocket();
    limitedTank.parts[2].params.thrustLimit = 0.5;
    expect(() => parseDesign(limitedTank, catalog, 'test')).toThrow(/only engines have a thrust limit/);
  });

  it('rejects a part attached to the node its parent is joined by', () => {
    const raw = readRawStarterRocket();
    // The lander tank hangs from the capsule by its top; nothing else can go there.
    raw.parts[3].attachedTo = { instanceId: 'lander-tank', node: 'top' };
    expect(() => parseDesign(raw, catalog, 'test')).toThrow(
      /parts\[3\] \(lander-engine\)\.attachedTo: the top node of "lander-tank" is where it joins "capsule"/,
    );
  });
});

describe('assemble', () => {
  it('sizes a procedural tank from its diameter and length', () => {
    const assembly = assemble(singleStage(), catalog);
    const part = assembly.core[1]!;
    const volume = Math.PI * 0.625 ** 2 * 2;
    expect(part.propellantCapacityKg).toBeCloseTo(volume * 1000, 9);
    expect(part.dryMassKg).toBeCloseTo(volume * 1000 * TANK_DRY, 9);
    expect(part.diameterM).toBe(1.25);
    expect(part.heightM).toBe(2);
  });

  it('tank mass scales with volume', () => {
    const capacity = (diameterM: number, lengthM: number): { prop: number; dry: number } => {
      const part = assemble(blueprintFromStack('T', [tank('t', diameterM, lengthM)]), catalog).core[0]!;
      return { prop: part.propellantCapacityKg, dry: part.dryMassKg };
    };
    const base = capacity(1, 2);
    expect(capacity(1, 4).prop).toBeCloseTo(2 * base.prop, 9);
    expect(capacity(2, 2).prop).toBeCloseTo(4 * base.prop, 9);
    expect(capacity(2, 4).dry).toBeCloseTo(8 * base.dry, 9);
    expect(base.dry / base.prop).toBeCloseTo(TANK_DRY, 12);
  });

  it('uses the part’s default size when a tank has no parameters', () => {
    const assembly = assemble(blueprintFromStack('T', [{ id: 't', partId: 'tank' }]), catalog);
    // The tank's catalog size: 1 × 1.5 m since the 2026-11-30 0.8 scale.
    expect(assembly.core[0]!.diameterM).toBe(1);
    expect(assembly.core[0]!.heightM).toBe(1.5);
  });

  it('places parts along the axis from the bottom up', () => {
    const assembly = assemble(singleStage(), catalog);
    // Capsule 1 m, tank 2 m, Engine A 1.25 m tall.
    expect(assembly.heightM).toBeCloseTo(1 + 2 + 1.25, 12);
    expect(assembly.core.map((part) => part.bottomM)[0]).toBeCloseTo(3.25, 12);
    expect(assembly.core.map((part) => part.bottomM).slice(1)).toEqual([1.25, 0]);
    expect(assembly.core[2]!.centreM).toBe(0.625);
    expect(assembly.maxDiameterM).toBe(1.25);
    expect(assemble(starterRocket(), catalog).maxDiameterM).toBe(1.75);
  });

  it('applies the thrust limit to engines only, defaulting to 1', () => {
    const blueprint = blueprintFromStack('Limited', [
      { id: 'capsule', partId: 'capsule' },
      tank('upper-tank', 1.25, 2),
      { id: 'upper-engine', partId: 'engine-a', params: { thrustLimit: 0.1 } },
      { id: 'decoupler', partId: 'decoupler' },
      tank('lower-tank', 1.25, 2),
      { id: 'lower-engine', partId: 'engine-a' },
    ]);
    const assembly = assemble(blueprint, catalog);
    const limit = (id: string): number => assembly.core.find((part) => part.instanceId === id)!.thrustLimit;
    expect(limit('upper-engine')).toBe(0.1);
    expect(limit('lower-engine')).toBe(1);
    expect(limit('capsule')).toBe(1);
  });

  it('caches the assembly for a blueprint', () => {
    const blueprint = singleStage();
    expect(assemble(blueprint, catalog)).toBe(assemble(blueprint, catalog));
  });

  it('fills every tank', () => {
    const assembly = assemble(twoStage(), catalog);
    const propellant = fullPropellant(assembly);
    expect(Object.keys(propellant)).toEqual(['upper-tank', 'lower-tank']);
    expect(propellant['lower-tank']).toBeCloseTo(2 * propellant['upper-tank']!, 9);
  });
});

describe('massProps', () => {
  it('gives a single cylinder its textbook values', () => {
    const assembly = assemble(blueprintFromStack('T', [tank('t', 2, 4)]), catalog);
    const props = massProps(assembly, fullPropellant(assembly));
    const mass = Math.PI * 1 ** 2 * 4 * 1000 * (1 + TANK_DRY);
    expect(props.massKg).toBeCloseTo(mass, 6);
    expect(props.comM).toBeCloseTo(2, 12);
    expect(props.inertiaKgM2).toBeCloseTo((mass * (3 * 1 ** 2 + 4 ** 2)) / 12, 6);
  });

  it('puts the centre of mass at the mass-weighted mean and uses the parallel-axis term', () => {
    // Two identical tanks stacked: by symmetry the centre is at the join.
    const assembly = assemble(blueprintFromStack('T', [tank('a', 1, 2), tank('b', 1, 2)]), catalog);
    const props = massProps(assembly, fullPropellant(assembly));
    const each = props.massKg / 2;
    expect(props.comM).toBeCloseTo(2, 12);
    const own = (each * (3 * 0.5 ** 2 + 2 ** 2)) / 12;
    expect(props.inertiaKgM2).toBeCloseTo(2 * (own + each * 1 ** 2), 6);
    // The same as one tank of twice the length.
    const single = assemble(blueprintFromStack('T', [tank('t', 1, 4)]), catalog);
    expect(props.inertiaKgM2).toBeCloseTo(massProps(single, fullPropellant(single)).inertiaKgM2, 6);
  });

  it('moves the centre of mass as propellant drains', () => {
    const assembly = assemble(singleStage(), catalog);
    const full = massProps(assembly, fullPropellant(assembly));
    const empty = massProps(assembly, { tank: 0 });
    expect(full.propellantKg).toBeCloseTo(Math.PI * 0.625 ** 2 * 2 * 1000, 6);
    expect(empty.propellantKg).toBe(0);
    expect(full.massKg - empty.massKg).toBeCloseTo(full.propellantKg, 6);
    // Empty, the heavy capsule (top) and engine (bottom) dominate.
    expect(empty.massKg).toBeCloseTo(800 + ENGINE_A_KG + full.propellantKg * TANK_DRY, 6);
    expect(empty.comM).not.toBeCloseTo(full.comM, 3);
    expect(empty.inertiaKgM2).toBeLessThan(full.inertiaKgM2 + 1e-9);
  });

  it('measures the bounding rectangle from the centre of mass', () => {
    const assembly = assemble(starterRocket(), catalog);
    const props = massProps(assembly, fullPropellant(assembly));
    const shape = contactShape(assembly, props);
    // A single stack is one rectangle: its bounding rectangle, as it always was.
    expect(shape).toHaveLength(1);
    const [bounds] = shape;
    expect(bounds!.alongMaxM - bounds!.alongMinM).toBeCloseTo(assembly.heightM, 12);
    expect(bounds!.alongMinM).toBe(-props.comM);
    // Half the 1.75 m first stage.
    expect(bounds!.acrossMinM).toBe(-0.875);
    expect(bounds!.acrossMaxM).toBe(0.875);
    expect(bounds!.bottomPartId).toBe('stage-1-engine');
    expect(standingHeightM(assembly, props)).toBe(props.comM);
  });
});

describe('engine', () => {
  const engine = catalog.parts['engine-a']!.engine!;

  it('has the vacuum thrust from the data file at full output', () => {
    expect(thrustAt(engine, 0, 1)).toBeCloseTo(400_000, 6);
    expect(fullMassFlowKgS(engine)).toBeCloseTo(400_000 / (320 * G0_MS2), 9);
  });

  it('loses thrust at sea level in proportion to Isp, and scales with output', () => {
    expect(ispAt(engine, 0)).toBe(320);
    expect(ispAt(engine, 101_325)).toBe(280);
    expect(ispAt(engine, 101_325 / 2)).toBeCloseTo(300, 12);
    expect(ispAt(engine, 500_000)).toBe(280);
    expect(thrustAt(engine, 101_325, 1)).toBeCloseTo((400_000 * 280) / 320, 6);
    expect(thrustAt(engine, 0, 0.1)).toBeCloseTo(40_000, 6);
  });
});

describe('vesselStats', () => {
  it('matches the rocket equation for a known stage', () => {
    const stats = vesselStats(staged(singleStage(), catalog), catalog, { gravityMS2: CRADLE_GRAVITY });
    const propellant = Math.PI * 0.625 ** 2 * 2 * 1000;
    const dry = 800 + ENGINE_A_KG + propellant * TANK_DRY;

    expect(stats.stages).toHaveLength(1);
    const stage = stats.stages[0]!;
    expect(stage.startMassKg).toBeCloseTo(dry + propellant, 6);
    expect(stage.endMassKg).toBeCloseTo(dry, 6);
    expect(stage.vacuum.deltaVMS).toBeCloseTo(320 * G0_MS2 * Math.log((dry + propellant) / dry), 9);
    expect(stage.seaLevel.deltaVMS).toBeCloseTo(280 * G0_MS2 * Math.log((dry + propellant) / dry), 9);
    expect(stage.vacuum.deltaVMS).toBe(rocketEquation(320, stage.startMassKg, stage.endMassKg));
    expect(stats.totalMassKg).toBeCloseTo(dry + propellant, 6);
  });

  it('gives thrust-to-weight at ignition and burnout, and the burn time', () => {
    const stage = vesselStats(staged(singleStage(), catalog), catalog, { gravityMS2: CRADLE_GRAVITY }).stages[0]!;
    expect(stage.vacuum.twrAtIgnition).toBeCloseTo(400_000 / (stage.startMassKg * CRADLE_GRAVITY), 9);
    expect(stage.vacuum.twrAtBurnout).toBeCloseTo(400_000 / (stage.endMassKg * CRADLE_GRAVITY), 9);
    expect(stage.seaLevel.twrAtIgnition).toBeCloseTo(350_000 / (stage.startMassKg * CRADLE_GRAVITY), 9);
    expect(stage.burnTimeS).toBeCloseTo(stage.propellantKg / (400_000 / (320 * G0_MS2)), 9);
    // The burn-time formula for the stage's whole Δv gives the same answer.
    expect(
      burnTimeFor(stage.vacuum.deltaVMS, stage.startMassKg, 320, 400_000 / (320 * G0_MS2)),
    ).toBeCloseTo(stage.burnTimeS, 6);
  });

  it('adds up a two-stage rocket, carrying the upper stage as dead weight', () => {
    const stats = vesselStats(staged(twoStage(), catalog), catalog, { gravityMS2: CRADLE_GRAVITY });
    const upperProp = Math.PI * 0.625 ** 2 * 2 * 1000;
    const lowerProp = 2 * upperProp;
    const upperWet = 800 + ENGINE_A_KG + upperProp * (1 + TANK_DRY);
    const lowerDry = 50 + ENGINE_A_KG + lowerProp * TANK_DRY;

    expect(stats.stages.map((stage) => stage.engineId)).toEqual(['lower-engine', 'upper-engine']);
    const first = 320 * G0_MS2 * Math.log((upperWet + lowerDry + lowerProp) / (upperWet + lowerDry));
    const second = 320 * G0_MS2 * Math.log(upperWet / (upperWet - upperProp));
    expect(stats.stages[0]!.vacuum.deltaVMS).toBeCloseTo(first, 9);
    expect(stats.stages[1]!.vacuum.deltaVMS).toBeCloseTo(second, 9);
    expect(stats.totalVacuumDeltaVMS).toBeCloseTo(first + second, 9);
    expect(stats.stages[1]!.startMassKg).toBeCloseTo(upperWet, 6);
    expect(stats.stages.map((stage) => stage.stageNumber)).toEqual([1, 2]);
  });

  it('applies the thrust limit to thrust and burn time but not to Δv', () => {
    const limited = blueprintFromStack('Limited', [
      { id: 'capsule', partId: 'capsule' },
      tank('tank', 1.25, 2),
      { id: 'engine', partId: 'engine-a', params: { thrustLimit: 0.25 } },
    ]);
    const full = vesselStats(staged(singleStage(), catalog), catalog, { gravityMS2: CRADLE_GRAVITY }).stages[0]!;
    const quarter = vesselStats(staged(limited, catalog), catalog, { gravityMS2: CRADLE_GRAVITY }).stages[0]!;
    expect(quarter.vacuum.deltaVMS).toBeCloseTo(full.vacuum.deltaVMS, 9);
    expect(quarter.vacuum.thrustN).toBeCloseTo(full.vacuum.thrustN / 4, 6);
    expect(quarter.vacuum.twrAtIgnition).toBeCloseTo(full.vacuum.twrAtIgnition / 4, 9);
    expect(quarter.burnTimeS).toBeCloseTo(full.burnTimeS * 4, 6);
    expect(quarter.thrustLimit).toBe(0.25);
  });

  it('uses the propellant actually on board when given', () => {
    const half = vesselStats(staged(singleStage(), catalog), catalog, { gravityMS2: CRADLE_GRAVITY, propellant: { tank: 1000 } }).stages[0]!;
    expect(half.propellantKg).toBe(1000);
    expect(half.vacuum.deltaVMS).toBeCloseTo(rocketEquation(320, half.endMassKg + 1000, half.endMassKg), 9);
  });

  it('reports no stages for a stack that cannot burn', () => {
    const glider = blueprintFromStack('Pod', [{ id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }]);
    const stats = vesselStats(staged(glider, catalog), catalog, { gravityMS2: CRADLE_GRAVITY });
    expect(stats.stages).toEqual([]);
    expect(stats.totalVacuumDeltaVMS).toBe(0);
    expect(stats.totalMassKg).toBe(900);
  });

  it('gives the starter rocket the figures of the 2026-12-19 rebalance', () => {
    const stats = vesselStats(staged(starterRocket(), catalog), catalog, { gravityMS2: CRADLE_GRAVITY });
    expect(stats.stages.map((stage) => stage.engineId)).toEqual([
      'stage-1-engine',
      'stage-2-engine',
      'lander-engine',
    ]);
    const within = 0.03;
    // docs/decisions.md, 2026-12-19: 23.4 t, liftoff TWR 1.52; stages 2,260, 1,750 and 2,990 m/s in vacuum.
    expect(relativeError(stats.stages[0]!.vacuum.deltaVMS, 2260)).toBeLessThan(within);
    expect(relativeError(stats.stages[1]!.vacuum.deltaVMS, 1750)).toBeLessThan(within);
    expect(relativeError(stats.stages[2]!.vacuum.deltaVMS, 2990)).toBeLessThan(within);
    expect(relativeError(stats.totalMassKg, 23_400)).toBeLessThan(within);
    expect(relativeError(stats.stages[0]!.seaLevel.twrAtIgnition, 1.52)).toBeLessThan(within);
    // More than the 5.2 km/s the mission is estimated to need.
    expect(stats.totalVacuumDeltaVMS).toBeGreaterThan(5200 * 1.2);
  });
});

describe('staging', () => {
  it('lists the presses for a three-stage stack', () => {
    expect(stageList(assemble(starterRocket(), catalog))).toEqual([
      { kind: 'ignite', engineId: 'stage-1-engine' },
      { kind: 'decouple', decouplerId: 'decoupler-1', igniteEngineId: 'stage-2-engine' },
      { kind: 'decouple', decouplerId: 'decoupler-2', igniteEngineId: 'lander-engine' },
      { kind: 'parachute', parachuteIds: ['parachute'] },
    ]);
  });

  it('only lets the lowest part fire, fed by the tanks up to the next decoupler', () => {
    const assembly = assemble(starterRocket(), catalog);
    expect(activeEngine(assembly)?.instanceId).toBe('stage-1-engine');
    expect(feedingTanks(assembly).map((part) => part.instanceId)).toEqual(['stage-1-tank']);

    const twoTanks = blueprintFromStack('T', [
      { id: 'capsule', partId: 'capsule' },
      tank('a', 1.25, 1),
      tank('b', 1.25, 1),
      { id: 'engine', partId: 'engine-a' },
    ]);
    expect(feedingTanks(assemble(twoTanks, catalog)).map((part) => part.instanceId)).toEqual(['b', 'a']);

    // A decoupler under the engine means the engine cannot fire yet.
    const blocked = blueprintFromStack('B', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'engine', partId: 'engine-a' },
      { id: 'decoupler', partId: 'decoupler' },
    ]);
    expect(activeEngine(assemble(blocked, catalog))).toBeNull();
    expect(stageList(assemble(blocked, catalog))).toEqual([
      { kind: 'decouple', decouplerId: 'decoupler', igniteEngineId: 'engine' },
    ]);
  });

  it('works out the next press from the vessel’s state', () => {
    const assembly = assemble(singleStage(), catalog);
    expect(nextStageAction(assembly, { engineIgnited: false, parachuteStowed: true })).toEqual({
      kind: 'ignite',
      engineId: 'engine',
    });
    // No decoupler and no parachute: nothing more to stage.
    expect(nextStageAction(assembly, { engineIgnited: true, parachuteStowed: true })).toBeNull();

    const pod = assemble(
      blueprintFromStack('Pod', [{ id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }]),
      catalog,
    );
    expect(nextStageAction(pod, { engineIgnited: false, parachuteStowed: true })).toEqual({
      kind: 'parachute',
      parachuteIds: ['chute'],
    });
    expect(nextStageAction(pod, { engineIgnited: false, parachuteStowed: false })).toBeNull();
  });

  it('splits a blueprint at a decoupler, which goes with the lower half', () => {
    const { upper, lower } = splitAtDecoupler(starterRocket(), 'decoupler-1');
    expect(coreColumn(upper).map((part) => part.id)).toEqual([
      'parachute',
      'capsule',
      'lander-tank',
      'lander-engine',
      'decoupler-2',
      'stage-2-tank',
      'stage-2-engine',
    ]);
    expect(coreColumn(lower).map((part) => part.id)).toEqual(['decoupler-1', 'stage-1-tank', 'stage-1-engine']);
    expect(upper.name).toBe('Lumen Starter');
    expect(lower.name).toBe('Lumen Starter debris');
    expect(designIssues(upper, catalog)).toEqual([]);
    expect(stackIssues(lower, catalog)).toEqual([]);
    // Parameters survive the split.
    expect(assemble(lower, catalog).core[1]!.diameterM).toBe(1.75);
    expect(assemble(upper, catalog).core[2]!.heightM).toBe(3); // the 1 × 3 m lander tank

    // The two halves weigh what the whole did.
    const mass = (blueprint: Blueprint): number => {
      const assembly = assemble(blueprint, catalog);
      return massProps(assembly, fullPropellant(assembly)).massKg;
    };
    expect(mass(upper) + mass(lower)).toBeCloseTo(mass(starterRocket()), 6);
  });

  it('refuses to split where nothing would be left above', () => {
    const blueprint = blueprintFromStack('D', [{ id: 'd', partId: 'decoupler' }, { id: 'e', partId: 'engine-a' }]);
    expect(() => splitAtDecoupler(blueprint, 'd')).toThrow(/nothing would remain above/);
    expect(() => splitAtDecoupler(blueprint, 'missing')).toThrow(/nothing would remain above/);
  });
});
