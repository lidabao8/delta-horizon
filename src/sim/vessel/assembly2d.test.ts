import { describe, expect, it } from 'vitest';
import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import { parseBlueprint } from '../data/blueprintSchema';
import { lowestCornerAltitude } from '../flight/contact';
import { starterRocket, testCatalog } from '../testing/catalog';
import { lumenRocket, orbiter, sounder, spaceHopper } from '../testing/designs';
import { singleStageRocket, testSim } from '../testing/sim';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findScenario } from '../world/scenarios';
import { flightReadouts } from '../world/readouts';
import { activeVessel } from '../world/state';
import { tickWorld, warpLevels } from '../world/warp';
import { vesselKinematics } from '../world/kinematics';
import { assemble, fullPropellant, type Assembly } from './assemble';
import { blueprintFromStack, designIssues } from './blueprint';
import { dragProfile } from './drag';
import { contactShape, massProps, standingHeightM } from './massProps';
import { overlapIssues } from './overlap';

/** Milestone 3, step 2: parts placed in two dimensions, with mass, inertia, drag and contact from that. */

const catalog = testCatalog();
const sim = testSim();

type Instance = PartInstance & Record<string, unknown>;

const core = (tankLengthM = 4): Instance[] => [
  { id: 'capsule', partId: 'capsule', attachedTo: null },
  { id: 'core', partId: 'tank', params: { diameterM: 1.25, lengthM: tankLengthM }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
  { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'core', node: 'bottom' } },
];

/** A booster on `side` of the core tank, `alongM` below its top: radial decoupler, nose cone, tank and engine. */
const booster = (side: 'left' | 'right', alongM = 2, tankLengthM = 3, mirrored = true): Instance[] => {
  const s = side === 'left' ? 'l' : 'r';
  const o = side === 'left' ? 'r' : 'l';
  const twin = (id: string) => (mirrored ? { mirror: `${id}-${o}` } : {});
  return [
    { id: `rd-${s}`, partId: 'radial-decoupler', ...twin('rd'), attachedTo: { instanceId: 'core', node: side, alongM } },
    { id: `bt-${s}`, partId: 'tank', ...twin('bt'), params: { diameterM: 1, lengthM: tankLengthM }, attachedTo: { instanceId: `rd-${s}`, node: side } },
    { id: `be-${s}`, partId: 'engine-a', ...twin('be'), attachedTo: { instanceId: `bt-${s}`, node: 'bottom' } },
    { id: `nc-${s}`, partId: 'nose-cone', ...twin('nc'), attachedTo: { instanceId: `bt-${s}`, node: 'top' } },
  ];
};

const design = (parts: Instance[], name = 'Test'): Blueprint => parseBlueprint({ formatVersion: 5, name, parts }, name);
const mirrored = (): Blueprint => design([...core(), ...booster('left'), ...booster('right')]);
const part = (assembly: Assembly, id: string) => assembly.allParts.find((candidate) => candidate.instanceId === id)!;

describe('placing parts in two dimensions', () => {
  it('puts a side part flush against its parent, a side column flush against the decoupler, centred on it', () => {
    const assembly = assemble(mirrored(), catalog);
    // Core: engine 0–1.25, tank 1.25–5.25, capsule 5.25–6.25.
    expect(part(assembly, 'core').bottomM).toBe(1.25);
    // The decoupler's centre is 2 m below the tank's top, against its 1.25 m side.
    expect(part(assembly, 'rd-l').centreM).toBe(3.25);
    expect(part(assembly, 'rd-l').acrossM).toBeCloseTo(0.625 + 0.125, 12);
    expect(part(assembly, 'rd-r').acrossM).toBeCloseTo(-(0.625 + 0.125), 12);
    // The 1 m booster tank sits against the 0.25 m decoupler, centred on it, and its column stacks from there.
    expect(part(assembly, 'bt-l').acrossM).toBeCloseTo(0.75 + 0.125 + 0.5, 12);
    expect(part(assembly, 'bt-l').bottomM).toBeCloseTo(1.75, 12);
    expect(part(assembly, 'be-l').bottomM).toBeCloseTo(0.5, 12);
    expect(part(assembly, 'nc-l').bottomM).toBeCloseTo(4.75, 12);
    expect(part(assembly, 'be-l').acrossM).toBe(part(assembly, 'bt-l').acrossM);
    expect(assembly.columns).toHaveLength(3);
    expect(assembly.columns[1]!.map((p) => p.instanceId)).toEqual(['nc-l', 'bt-l', 'be-l']);
    expect(assembly.sideParts.map((p) => p.instanceId)).toEqual(['rd-l', 'rd-r']);
    // The core is placed exactly as a stack on its own.
    const alone = assemble(design(core()), catalog);
    expect(assembly.core).toEqual(alone.core);
    expect(assembly.heightM).toBe(alone.heightM);
  });

  it('keeps a mirrored design’s centre of mass exactly on the axis, whatever order the blueprint lists the twins in', () => {
    const forward = mirrored();
    const shuffled = design([...core(), ...booster('right').reverse(), ...booster('left')]);
    for (const blueprint of [forward, shuffled]) {
      const assembly = assemble(blueprint, catalog);
      expect(massProps(assembly, fullPropellant(assembly)).comAcrossM).toBe(0);
      // Also with the boosters half drained, evenly.
      const half = Object.fromEntries(Object.entries(fullPropellant(assembly)).map(([id, kg]) => [id, id.startsWith('bt') ? kg / 2 : kg]));
      expect(massProps(assembly, half).comAcrossM).toBe(0);
    }
  });

  it('moves the centre of mass sideways by the hand-worked amount for a one-sided booster', () => {
    const assembly = assemble(design([...core(), ...booster('left', 2, 3, false)]), catalog);
    const props = massProps(assembly, fullPropellant(assembly));
    const tankKg = Math.PI * 0.5 ** 2 * 3 * 1000 * 1.125; // propellant plus 12.5% structure
    const boosterKg = tankKg + 1500 + 40; // tank, engine, nose cone, all on the booster's axis
    const boosterAxisM = 0.625 + 0.25 + 0.5;
    const expected = (60 * (0.625 + 0.125) + boosterKg * boosterAxisM) / props.massKg;
    expect(props.comAcrossM).toBeCloseTo(expected, 9);
    expect(props.comAcrossM).toBeGreaterThan(0);
  });

  it('adds the across-axis distance to the parallel-axis inertia', () => {
    // A capsule with one leg on its left, at the capsule's mid-height.
    const assembly = assemble(
      design([
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'leg', partId: 'landing-leg', attachedTo: { instanceId: 'capsule', node: 'left', alongM: 0.5 } },
      ]),
      catalog,
    );
    const props = massProps(assembly, {});
    // Capsule 1 m wide and 1 m tall (800 kg); leg 0.375 m wide and 1.5 m tall (90 kg).
    const legAcrossM = 0.5 + 0.1875;
    const comAcrossM = (90 * legAcrossM) / 890;
    expect(props.comM).toBeCloseTo(0.5, 12);
    expect(props.comAcrossM).toBeCloseTo(comAcrossM, 12);
    const capsule = (800 * (3 * 0.5 ** 2 + 1 ** 2)) / 12 + 800 * comAcrossM ** 2;
    const leg = (90 * (3 * 0.1875 ** 2 + 1.5 ** 2)) / 12 + 90 * (legAcrossM - comAcrossM) ** 2;
    expect(props.inertiaKgM2).toBeCloseTo(capsule + leg, 9);
  });
});

describe('drag of side columns', () => {
  it('adds each column’s end-on drag as if it flew alone, plus each side part’s face', () => {
    const boosterAlone = blueprintFromStack('B', [
      { id: 'nc', partId: 'nose-cone' },
      { id: 'bt', partId: 'tank', params: { diameterM: 1, lengthM: 3 } },
      { id: 'be', partId: 'engine-a' },
    ]);
    const coreAlone = dragProfile(assemble(design(core()), catalog));
    const one = dragProfile(assemble(boosterAlone, catalog));
    const all = dragProfile(assemble(mirrored(), catalog));
    // The radial decoupler: 0.25 m wide, 0.75 m tall, drag coefficients 0.9375 nose-first and 1.25 tail-first.
    const decouplerFace = (Math.PI / 4) * 0.25 ** 2;
    expect(all.noseFirstM2).toBeCloseTo(coreAlone.noseFirstM2 + 2 * one.noseFirstM2 + 2 * 0.9375 * decouplerFace, 12);
    expect(all.tailFirstM2).toBeCloseTo(coreAlone.tailFirstM2 + 2 * one.tailFirstM2 + 2 * 1.25 * decouplerFace, 12);
    expect(all.sideAreaM2).toBeCloseTo(coreAlone.sideAreaM2 + 2 * one.sideAreaM2 + 2 * 0.25 * 0.75, 12);
    expect(all.legsNoseFirstM2).toBe(0);
  });

  it('keeps legs’ faces apart, to be counted only while they are deployed', () => {
    const legs = design([
      ...core(),
      { id: 'leg-l', partId: 'landing-leg', mirror: 'leg-r', attachedTo: { instanceId: 'core', node: 'left', alongM: 3.9 } },
      { id: 'leg-r', partId: 'landing-leg', mirror: 'leg-l', attachedTo: { instanceId: 'core', node: 'right', alongM: 3.9 } },
    ]);
    const profile = dragProfile(assemble(legs, catalog));
    // The leg: 0.375 m wide, drag coefficients 0.9375 nose-first and 1.25 tail-first.
    const face = (Math.PI / 4) * 0.375 ** 2;
    expect(profile.legsNoseFirstM2).toBeCloseTo(2 * 0.9375 * face, 12);
    expect(profile.legsTailFirstM2).toBeCloseTo(2 * 1.25 * face, 12);
    expect(profile.noseFirstM2).toBe(dragProfile(assemble(design(core()), catalog)).noseFirstM2);
  });
});

describe('contact with side parts', () => {
  /** Boosters long enough to hang 2 m below the core's base. */
  const low = (): Blueprint => design([...core(), ...booster('left', 3.5, 5), ...booster('right', 3.5, 5)], 'Low boosters');

  it('stands on the lowest part: the boosters hang below the core', () => {
    const assembly = assemble(low(), catalog);
    expect(assembly.lowestM).toBeCloseTo(-2, 12);
    const props = massProps(assembly, fullPropellant(assembly));
    expect(standingHeightM(assembly, props)).toBeCloseTo(props.comM + 2, 12);
    // Core, two side columns and two decouplers: five rectangles. The core's comes first, as a stack's always did.
    const shape = contactShape(assembly, props);
    expect(shape).toHaveLength(5);
    expect(shape[0]!.alongMinM).toBe(-props.comM);
    expect(shape[1]!.alongMinM).toBeCloseTo(-2 - props.comM, 12);
    expect(shape[1]!.bottomPartId).toBe('be-l');
  });

  it('stays standing on the pad with its lowest point on the ground, and stays put through a rails warp', () => {
    let world = findScenario('pad').build(sim, low());
    const longitude = (activeVessel(world)!.motion as { longitudeRad: number }).longitudeRad;
    const lowest = () => {
      const vessel = activeVessel(world)!;
      const assembly = assemble(vessel.blueprint, catalog);
      const { r, angleRad } = vesselKinematics(vessel, world.timeS, sim);
      return lowestCornerAltitude(sim.bodies.bodies['cradle']!, r, angleRad, contactShape(assembly, massProps(assembly, vessel.propellant)));
    };
    expect(Math.abs(lowest())).toBeLessThan(1e-6);
    for (let tick = 0; tick < 120; tick += 1) world = tickWorld(world, [], sim).world;
    expect(activeVessel(world)!.motion.kind).toBe('landed');
    expect(Math.abs(lowest())).toBeLessThan(1e-6);
    expect(flightReadouts(activeVessel(world)!, world.timeS, sim).altitudeM).toBe(0);

    world = tickWorld(world, [{ type: 'setWarp', index: warpLevels(sim.catalog.tuning).length - 1 }], sim).world;
    for (let tick = 0; tick < 60; tick += 1) world = tickWorld(world, [], sim).world;
    const vessel = activeVessel(world)!;
    expect(world.timeS).toBeGreaterThan(1000);
    expect(vessel.motion).toEqual({ kind: 'landed', longitudeRad: longitude });
    expect(Math.abs(lowest())).toBeLessThan(1e-6);
  });
});

describe('overlapping parts', () => {
  it('refuses parts that overlap, and accepts parts that only touch', () => {
    expect(designIssues(mirrored(), catalog)).toEqual([]);
    const twoLegs = design([
      ...core(),
      { id: 'leg-a', partId: 'landing-leg', attachedTo: { instanceId: 'core', node: 'left', alongM: 2 } },
      { id: 'leg-b', partId: 'landing-leg', attachedTo: { instanceId: 'core', node: 'left', alongM: 2.5 } },
    ]);
    expect(designIssues(twoLegs, catalog)).toEqual(['"leg-a" and "leg-b" overlap']);
    // Under a capsule wider than the tank, a decoupler at the tank's top runs into the capsule.
    const wide = design([
      { id: 'capsule', partId: 'capsule', attachedTo: null },
      { id: 'core', partId: 'tank', params: { diameterM: 0.8, lengthM: 4 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
      { id: 'rd', partId: 'radial-decoupler', attachedTo: { instanceId: 'core', node: 'left', alongM: 0.2 } },
    ]);
    expect(designIssues(wide, catalog)).toEqual(['"capsule" and "rd" overlap']);
  });

  it('finds nothing overlapping in any existing design or saved vessel', () => {
    for (const blueprint of [starterRocket(), singleStageRocket(), sounder, spaceHopper, orbiter, lumenRocket('L', 0.1)]) {
      expect(overlapIssues(assemble(blueprint, catalog)), blueprint.name).toEqual([]);
    }
    for (const version of [1, 2, 3, 4, 5]) {
      const file = JSON.parse(readFileSync(fileURLToPath(new URL(`../save/fixtures/save-v${version}.json`, import.meta.url)), 'utf8'));
      for (const vessel of file.world.vessels) {
        const blueprint = parseBlueprint({ ...vessel.blueprint, formatVersion: 4 }, `v${version}`);
        expect(overlapIssues(assemble(blueprint, catalog)), `v${version} ${vessel.name}`).toEqual([]);
      }
    }
  });
});
