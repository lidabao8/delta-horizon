import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { testSim } from '../testing/sim';
import type { Blueprint } from '../data/blueprintSchema';
import { leadingParts } from '../flight/heat';
import { jointLoads, radialJointLoads } from '../flight/structure';
import { assemble } from './assemble';
import { blueprintFromStack } from './blueprint';
import { dragProfile } from './drag';
import { enclosedParts } from './fairing';
import { massProps } from './massProps';
import { withStoredPlaces } from './placement';
import { boosterRocket } from '../testing/designs';
import { findScenario } from '../world/scenarios';
import { tickWorld } from '../world/warp';

const catalog = testCatalog();
const sim = testSim();
const face = (d: number): number => (Math.PI / 4) * d * d;

const plain = withStoredPlaces(
  blueprintFromStack('Covered', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
    { id: 'engine', partId: 'engine-a' },
  ]),
  catalog,
);
const capsule = plain.parts.find((part) => part.id === 'capsule')!;
const covered: Blueprint = {
  ...plain,
  parts: [
    ...plain.parts,
    { id: 'fairing', partId: 'fairing', params: { diameterM: 1.5, lengthM: 1.4 }, stage: 0, attachedTo: { instanceId: 'capsule', node: 'overlay' }, place: { x: capsule.place!.x, y: capsule.place!.y, rot: 0, flip: false } },
  ],
};

describe('fairings (Milestone 10)', () => {
  const assembly = assemble(covered, catalog);

  it('cover the parts wholly inside them, and only those', () => {
    expect([...enclosedParts(assembly).keys()]).toEqual(['capsule']);
    expect(enclosedParts(assemble(plain, catalog)).size).toBe(0);
  });

  it('show the air the fairing, not what it covers: its face and its own drag coefficient', () => {
    const profile = dragProfile(assembly);
    // The fairing's own coefficient (0.3125) on its 1.5 m face; the 1.25 m tank behind it is narrower and adds nothing.
    expect(profile.noseFirstM2).toBeCloseTo(0.3125 * face(1.5), 9);
    // Uncovered: the 1 m capsule (0.3906) and the shoulder of the 1.25 m tank (0.9375).
    expect(dragProfile(assemble(plain, catalog)).noseFirstM2).toBeCloseTo(0.3906 * face(1) + 0.9375 * (face(1.25) - face(1)), 9);
  });

  it('take the heat in place of what they cover', () => {
    expect(leadingParts(assembly, true).map((part) => part.instanceId)).toEqual(['fairing']);
    expect(leadingParts(assemble(plain, catalog), true).map((part) => part.instanceId)).toEqual(['capsule']);
  });

  it('load the joints with their mass: a fairing rides on its host', () => {
    const tuning = catalog.tuning.structure!;
    const thrust = [{ partId: 'engine', thrustN: 400_000 }];
    const full = { tank: assembly.allParts.find((part) => part.instanceId === 'tank')!.propellantCapacityKg };
    const bare = jointLoads(assemble(plain, catalog), full, thrust, 0, 1, tuning);
    const fitted = jointLoads(assembly, full, thrust, 0, 1, tuning);
    // The joint under the capsule carries the capsule and its fairing.
    expect(fitted[0]!.loadN).toBeGreaterThan(bare[0]!.loadN);
  });

  it('keep the mass of what they cover and add their own', () => {
    const [a, b] = [massProps(assemble(plain, catalog), {}), massProps(assembly, {})];
    expect(b.massKg).toBeGreaterThan(a.massKg);
  });

  it('are jettisoned by the stage key, and then the covered part meets the air', () => {
    let world = findScenario('pad').build(sim, covered);
    expect(world.vessels[0]!.blueprint.parts.some((part) => part.id === 'fairing')).toBe(true);
    // The engine's stage fires first (the stages are numbered when the vessel is made), then the fairing's.
    world = tickWorld(world, [{ type: 'stage' }], sim).world;
    world = tickWorld(world, [{ type: 'stage' }], sim).world;
    expect(world.vessels[0]!.blueprint.parts.some((part) => part.id === 'fairing')).toBe(false);
    expect(leadingParts(assemble(world.vessels[0]!.blueprint, catalog), true).map((part) => part.instanceId)).toEqual(['capsule']);
  });
});

describe('struts (Milestone 10)', () => {
  const rocket = withStoredPlaces(boosterRocket({}), catalog);
  const assembly = assemble(rocket, catalog);
  const tuning = catalog.tuning.structure!;
  const thrusts = assembly.allParts.filter((part) => part.def.engine).map((part) => ({ partId: part.instanceId, thrustN: 400_000 }));

  it('a side booster is held by its radial decoupler against its own thrust and inertia', () => {
    const loads = radialJointLoads(assembly, {}, thrusts, 5, tuning);
    expect(loads.length).toBeGreaterThan(0);
    for (const load of loads) expect(load.limitN).toBe(tuning.radialJointN);
  });

  it('a strut touching the core and the booster adds its strength to that joint', () => {
    const decoupler = assembly.sideParts.find((part) => part.def.radialDecoupler)!;
    const core = assembly.core.find((part) => part.instanceId === decoupler.parentId)!;
    const side = assembly.allParts.find((part) => part.parentId === decoupler.instanceId)!;
    // Laid across the gap between the core's side and the booster's, overlapping each by 5 cm.
    const coreEdgeM = core.acrossM + core.diameterM / 2;
    const sideEdgeM = side.acrossM - side.diameterM / 2;
    const strut = { ...core, instanceId: 'strut', def: catalog.parts['strut']!, bottomM: Math.max(core.bottomM, side.bottomM), acrossM: (coreEdgeM + sideEdgeM) / 2, diameterM: 0.12, heightM: sideEdgeM - coreEdgeM + 0.1, turns: 1 as const, parentId: core.instanceId, column: -1 };
    const strutted = { ...assembly, allParts: [...assembly.allParts, strut] };
    const withStrut = radialJointLoads(strutted, {}, thrusts, 5, tuning);
    const without = radialJointLoads(assembly, {}, thrusts, 5, tuning);
    const touched = withStrut.filter((load, i) => load.limitN > without[i]!.limitN);
    expect(touched.length).toBeGreaterThan(0);
    expect(touched[0]!.limitN).toBe(tuning.radialJointN! + catalog.parts['strut']!.strut!.strengthN);
  });
});
