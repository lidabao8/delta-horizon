import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket, comparisonBoosted, comparisonStack, lumenRocket, orbiter, sounder, spaceHopper } from '../testing/designs';
import { legLander } from '../testing/landers';
import { rcsCraft } from '../testing/rcs';
import { tanker, tug } from '../testing/docking';
import { assemble, fullPropellant, type Assembly } from './assemble';
import { dragProfile } from './drag';
import { feedPlan, fireableEngines } from './feed';
import { contactShape, massProps } from './massProps';
import { assembleStack } from './stackAssemble';
import { addPart, addSidePart } from './builder';

/**
 * The placed assembler (Milestone SFS) must reproduce the stack rules on
 * every existing design: the same parts in the same order, columns and
 * parents, and every figure the sim reads within 1e-9 relative. Only
 * summation order may differ.
 */
const catalog = testCatalog();

const designs: Record<string, () => Blueprint> = {
  sounder: () => sounder,
  spaceHopper: () => spaceHopper,
  orbiter: () => orbiter,
  lumen: () => lumenRocket('Lumen', 0.5),
  boosters: () => boosterRocket({}),
  'boosters-crossfeed-upper': () => boosterRocket({ crossfeed: true, upperStage: true }),
  'one-booster': () => boosterRocket({ sides: ['left'] }),
  boosted: () => comparisonBoosted(false),
  asparagus: () => comparisonBoosted(true),
  comparison: () => comparisonStack(6),
  rcs: () => rcsCraft(),
  legs: () => legLander(),
  tug: () => tug({ sidePort: true }),
  tanker: () => tanker(),
  starter: () => starterRocket(),
  nose: () => addPart(starterRocket(), catalog, 'nose-cone', 0).blueprint,
  sides: () => {
    let design = boosterRocket({});
    design = addSidePart(design, catalog, 'landing-leg', 'core', 'left', 3, true).blueprint;
    design = addSidePart(design, catalog, 'rcs-block', 'core', 'left', 1, true).blueprint;
    return addSidePart(design, catalog, 'side-docking-port', 'capsule', 'left', 0.5, false).blueprint;
  },
};

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
function expectClose(actual: unknown, expected: unknown, path = ''): void {
  if (typeof expected === 'number') {
    expect(typeof actual, path).toBe('number');
    expect(near(actual as number, expected), `${path}: ${actual} vs ${expected}`).toBe(true);
  } else if (Array.isArray(expected)) {
    expect((actual as unknown[]).length, path).toBe(expected.length);
    expected.forEach((item, index) => expectClose((actual as unknown[])[index], item, `${path}[${index}]`));
  } else if (expected && typeof expected === 'object' && !('def' in expected)) {
    for (const key of Object.keys(expected)) expectClose((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key], `${path}.${key}`);
  } else {
    expect(actual, path).toEqual(expected);
  }
}

const shape = (assembly: Assembly) => ({
  order: assembly.allParts.map((part) => part.instanceId),
  columns: assembly.columns.map((column) => column.map((part) => part.instanceId)),
  sideParts: assembly.sideParts.map((part) => part.instanceId),
  parts: assembly.allParts.map((part) => ({ column: part.column, parentId: part.parentId, bottomM: part.bottomM, centreM: part.centreM, acrossM: part.acrossM, heightM: part.heightM, diameterM: part.diameterM, stage: part.stage, reversed: part.reversed ?? false })),
  heightM: assembly.heightM,
  maxDiameterM: assembly.maxDiameterM,
  lowestM: assembly.lowestM,
});

describe('the placed assembler reproduces the stack rules', () => {
  it.each(Object.keys(designs))('%s', (name) => {
    const blueprint = designs[name]!();
    const old = assembleStack(blueprint, catalog);
    const now = assemble(blueprint, catalog);
    expectClose(shape(now), shape(old));
    // The core's lowest face is exactly zero, as it always was.
    expect(now.core.at(-1)!.bottomM).toBe(0);

    const full = fullPropellant(old);
    const half = Object.fromEntries(Object.entries(full).map(([id, kg]) => [id, kg / 2]));
    for (const propellant of [full, half]) {
      expectClose(massProps(now, propellant), massProps(old, propellant));
      expectClose(feedPlan(now, propellant, true).pools.map((pool) => ({ tanks: pool.tanks.map((t) => t.instanceId), amountKg: pool.amountKg })), feedPlan(old, propellant, true).pools.map((pool) => ({ tanks: pool.tanks.map((t) => t.instanceId), amountKg: pool.amountKg })));
    }
    expectClose(dragProfile(now), dragProfile(old));
    const props = massProps(old, full);
    expectClose(contactShape(now, props, true), contactShape(old, props, true));
    expectClose(contactShape(now, props, false), contactShape(old, props, false));
    expect(fireableEngines(now).map((engine) => engine.part.instanceId)).toEqual(fireableEngines(old).map((engine) => engine.part.instanceId));
  });
});
