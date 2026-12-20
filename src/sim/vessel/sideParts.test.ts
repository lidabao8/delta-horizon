import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import { parseBlueprint } from '../data/blueprintSchema';
import { deserializeDesign } from '../save/design';
import { deserializeSave } from '../save/game';
import { starterRocket, testCatalog } from '../testing/catalog';
import { lumenRocket, orbiter, sounder, spaceHopper } from '../testing/designs';
import { capsuleOnly, singleStageRocket, testSim } from '../testing/sim';
import { assemble } from './assemble';
import { blueprintFromStack, designIssues, stackIssues, stagingIssues } from './blueprint';
import { autoStage, nextStageToFire, splitAtDecoupler, stageList, type StageAction } from './staging';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld } from '../world/state';
import { engineLit } from '../world/advanceVessel';
import { stepWorld } from '../world/step';
import { BLUEPRINT_FORMAT_VERSION } from '../data/blueprintSchema';
import { expectScaledFromOld } from '../testing/migrated';

/**
 * Milestone 3, step 1: blueprint format 2 (side nodes, mirror twins, stored
 * stage numbers, crossfeed) and the rules that come with it.
 */

const catalog = testCatalog();
const sim = testSim();

const fixture = (name: string): any =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../save/fixtures/${name}`, import.meta.url)), 'utf8'));

/** The stage key's sequence as stored on the parts: for each stage, what fires, in `stageList`'s terms. */
function storedSequence(blueprint: Blueprint): StageAction[] {
  const staged = autoStage(blueprint, catalog);
  const actions: StageAction[] = [];
  let parts = assemble(staged, catalog).core;
  for (let stage = 0; ; stage += 1) {
    const firing = staged.parts.filter((part) => part.stage === stage);
    if (firing.length === 0) return actions;
    const decoupler = firing.find((part) => catalog.parts[part.partId]!.decoupler);
    const parachutes = firing.filter((part) => catalog.parts[part.partId]!.parachute).map((part) => part.id);
    if (decoupler) parts = parts.slice(0, parts.findIndex((part) => part.instanceId === decoupler.id));
    const bottom = parts.at(-1);
    const engine = bottom?.def.engine && firing.some((part) => part.id === bottom.instanceId) ? bottom.instanceId : null;
    if (decoupler) actions.push({ kind: 'decouple', decouplerId: decoupler.id, igniteEngineId: engine });
    else if (engine) actions.push({ kind: 'ignite', engineId: engine });
    else if (parachutes.length > 0) actions.push({ kind: 'parachute', parachuteIds: parachutes });
  }
}

describe('automatic staging', () => {
  const designs: Record<string, Blueprint> = {
    starter: starterRocket(),
    single: singleStageRocket(),
    capsule: capsuleOnly(),
    sounder,
    'space hopper': spaceHopper,
    orbiter,
    'lumen rocket': lumenRocket('L', 0.1),
    'engine above a decoupler': blueprintFromStack('B', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'engine', partId: 'engine-a' },
      { id: 'decoupler', partId: 'decoupler' },
    ]),
  };

  it.each(Object.keys(designs))('gives %s the sequence the stack rules give', (name) => {
    const design = designs[name]!;
    expect(storedSequence(design)).toEqual(stageList(assemble(design, catalog)));
    expect(stagingIssues(autoStage(design, catalog), catalog)).toEqual([]);
  });

  it('gives every vessel in the old save fixtures the sequence the stack rules give', () => {
    for (const version of [1, 2, 3, 4, 5]) {
      for (const vessel of fixture(`save-v${version}.json`).world.vessels) {
        const blueprint = parseBlueprint({ ...vessel.blueprint, formatVersion: 4 }, `v${version}`);
        expect(storedSequence(blueprint), `v${version} ${vessel.name}`).toEqual(stageList(assemble(blueprint, catalog)));
      }
    }
  });

  it('numbers the starter rocket one stage per press, parachute last', () => {
    const stages = Object.fromEntries(autoStage(starterRocket(), catalog).parts.map((part) => [part.id, part.stage]));
    expect(stages).toMatchObject({
      'stage-1-engine': 0,
      'decoupler-1': 1,
      'stage-2-engine': 1,
      'decoupler-2': 2,
      'lander-engine': 2,
      parachute: 3,
    });
    expect(stages['capsule']).toBeUndefined();
    expect(stages['lander-tank']).toBeUndefined();
  });

  it('replaces stage numbers a design already had', () => {
    const odd: Blueprint = { ...singleStageRocket(), parts: singleStageRocket().parts.map((part) => (part.id === 'engine' ? { ...part, stage: 7 } : part)) };
    expect(autoStage(odd, catalog).parts.find((part) => part.id === 'engine')!.stage).toBe(0);
  });

  it('keeps stage numbers when a vessel splits at a decoupler', () => {
    const { upper, lower } = splitAtDecoupler(autoStage(starterRocket(), catalog), 'decoupler-1');
    expect(upper.parts.find((part) => part.id === 'stage-2-engine')!.stage).toBe(1);
    expect(lower.parts.find((part) => part.id === 'stage-1-engine')!.stage).toBe(0);
  });

  it('finds the next stage to fire, skipping numbers no part has', () => {
    const staged = autoStage(starterRocket(), catalog);
    expect(nextStageToFire(staged, 0)).toBe(0);
    expect(nextStageToFire(staged, 3)).toBe(3);
    expect(nextStageToFire(staged, 4)).toBeNull();
    const gap: Blueprint = { ...staged, parts: staged.parts.map((part) => (part.stage === 3 ? { ...part, stage: 9 } : part)) };
    expect(nextStageToFire(gap, 3)).toBe(9);
  });
});

describe('spawning and the stage key', () => {
  it('a vessel spawned with its engine lit is past that engine’s stage; with no engine at the bottom, nothing is lit', () => {
    const lit = activeVessel(spawnInFlight(emptyWorld(), singleStageRocket(), 'cradle', { r: { x: 0, y: 7e6 }, v: { x: 0, y: 0 } }, 0, sim, true).world)!;
    expect(lit.nextStage).toBe(1);
    const pod = activeVessel(spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 0, y: 7e6 }, v: { x: 0, y: 0 } }, 0, sim, true).world)!;
    expect(pod.nextStage).toBe(0);
    expect(lit.legs).toEqual({ deployed: true, changedAtS: null });
  });

  it('every new vessel has its stage numbers, whatever the design said', () => {
    const vessel = activeVessel(spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: { x: 0, y: 7e6 }, v: { x: 0, y: 0 } }, 0, sim).world)!;
    expect(stagingIssues(vessel.blueprint, catalog)).toEqual([]);
  });

  it('debris never burns, even with its stage fired and propellant left', () => {
    let world = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: { x: 0, y: 7e6 }, v: { x: 0, y: 0 } }, 0, sim, true).world;
    world = stepWorld(world, [{ type: 'stage' }], sim).world;
    const debris = world.vessels.find((vessel) => vessel.isDebris)!;
    expect(debris.propellant['stage-1-tank']).toBeGreaterThan(1000);
    const engine = assemble(debris.blueprint, catalog).core.at(-1)!;
    expect(engineLit(debris, engine)).toBe(false);
    expect(engineLit({ ...debris, nextStage: 5 }, engine)).toBe(false);
  });

  it('a press with nothing left to fire changes nothing', () => {
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'cradle', { r: { x: 0, y: 7e6 }, v: { x: 0, y: 0 } }, 0, sim).world;
    const before = activeVessel(world)!;
    const result = stepWorld(world, [{ type: 'stage' }], sim);
    expect(result.events).toEqual([]);
    expect(activeVessel(result.world)!.nextStage).toBe(before.nextStage);
  });
});

describe('design files', () => {
  it('a version 1 design file migrates to the old starter rocket, scaled by format 5', () => {
    const raw = fixture('design-v1.json');
    const design = deserializeDesign(raw, catalog, 'design-v1.json');
    // The old Lumen Starter, scaled 0.8 by format 5 (the starter rocket has since changed, so it is not compared with it).
    expectScaledFromOld(raw.blueprint ?? raw, design, catalog);
  });

  it('a version 5 save loads with every vessel staged and its engine state kept', () => {
    const loaded = deserializeSave(fixture('save-v5-ascent.json'), catalog, 'save-v5-ascent.json');
    const vessel = activeVessel(loaded.world)!;
    expect(stagingIssues(vessel.blueprint, catalog)).toEqual([]);
    // The first-stage engine was lit; the next press drops the first stage.
    expect(vessel.nextStage).toBe(1);
    expect(vessel.blueprint.formatVersion).toBe(BLUEPRINT_FORMAT_VERSION);
  });
});

/** A core tank with side parts, for the attachment rules. */
function sided(extra: (PartInstance & Record<string, unknown>)[]): Blueprint {
  return {
    formatVersion: 5,
    name: 'Sided',
    parts: [
      { id: 'capsule', partId: 'capsule', attachedTo: null },
      { id: 'core', partId: 'tank', params: { diameterM: 1.25, lengthM: 4 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
      { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'core', node: 'bottom' } },
      ...extra,
    ],
  };
}
const issues = (blueprint: Blueprint): string => stackIssues(parseBlueprint(blueprint, 'test'), catalog).join('\n');

describe('side attachment rules', () => {
  const booster: (PartInstance & Record<string, unknown>)[] = [
    { id: 'rd-l', partId: 'radial-decoupler', mirror: 'rd-r', attachedTo: { instanceId: 'core', node: 'left', alongM: 2 } },
    { id: 'rd-r', partId: 'radial-decoupler', mirror: 'rd-l', attachedTo: { instanceId: 'core', node: 'right', alongM: 2 } },
    { id: 'bt-l', partId: 'tank', mirror: 'bt-r', params: { diameterM: 1, lengthM: 3 }, attachedTo: { instanceId: 'rd-l', node: 'left' } },
    { id: 'bt-r', partId: 'tank', mirror: 'bt-l', params: { diameterM: 1, lengthM: 3 }, attachedTo: { instanceId: 'rd-r', node: 'right' } },
    { id: 'be-l', partId: 'engine-a', mirror: 'be-r', attachedTo: { instanceId: 'bt-l', node: 'bottom' } },
    { id: 'be-r', partId: 'engine-a', mirror: 'be-l', attachedTo: { instanceId: 'bt-r', node: 'bottom' } },
    { id: 'nc-l', partId: 'nose-cone', mirror: 'nc-r', attachedTo: { instanceId: 'bt-l', node: 'top' } },
    { id: 'nc-r', partId: 'nose-cone', mirror: 'nc-l', attachedTo: { instanceId: 'bt-r', node: 'top' } },
  ];

  it('accepts a mirrored pair of boosters with nose cones, and a leg on the same side node', () => {
    const leg = { id: 'leg', partId: 'landing-leg', attachedTo: { instanceId: 'core', node: 'left' as const, alongM: 3.9 } };
    expect(issues(sided([...booster, leg]))).toBe('');
  });

  it('crossfeed is a radial decoupler setting only', () => {
    const on = booster.map((part) => (part.id === 'rd-l' ? { ...part, params: { crossfeed: true } } : part));
    expect(issues(sided(on))).toBe('');
    const wrong = booster.map((part) => (part.id === 'bt-l' ? { ...part, params: { ...part.params, crossfeed: true } } : part));
    expect(issues(sided(wrong))).toMatch(/only radial decouplers have crossfeed/);
  });

  it('refuses side parts stacked, side parts without a height, and heights outside the parent', () => {
    expect(issues(sided([{ id: 'rd', partId: 'radial-decoupler', attachedTo: { instanceId: 'engine', node: 'bottom' } }]))).toMatch(
      /a side part goes on the left or right of a tank or capsule/,
    );
    // Milestone 5 (parts attach to whatever they touch): any main part has sides, an engine too.
    expect(issues(sided([{ id: 'rd', partId: 'radial-decoupler', attachedTo: { instanceId: 'engine', node: 'left', alongM: 0.5 } }]))).toBe('');
    expect(issues(sided([{ id: 'rd', partId: 'radial-decoupler', attachedTo: { instanceId: 'core', node: 'left' } }]))).toMatch(
      /needs its height along "core"/,
    );
    expect(issues(sided([{ id: 'rd', partId: 'radial-decoupler', attachedTo: { instanceId: 'core', node: 'left', alongM: 4.5 } }]))).toMatch(
      /must be within "core" \(0 to 4 m, got 4.5\)/,
    );
  });

  it('refuses main parts on a side node unless it is a radial decoupler’s outer face, and nothing stacks on a side part', () => {
    // Format 3 (Milestone 5b): a main part may hang from the side of a tank, but then it needs its height.
    expect(issues(sided([{ id: 't', partId: 'tank', attachedTo: { instanceId: 'core', node: 'left' } }]))).toMatch(
      /a part on the side of "core" needs its height along it/,
    );
    const inward = booster.map((part) => (part.id === 'bt-l' ? { ...part, attachedTo: { instanceId: 'rd-l', node: 'right' as const } } : part));
    expect(issues(sided(inward))).toMatch(/"rd-l" faces left, so its outer node is left/);
    const onTop = [...booster, { id: 'x', partId: 'tank', attachedTo: { instanceId: 'rd-l', node: 'top' as const } }];
    expect(issues(sided(onTop))).toMatch(/nothing stacks on the top of side part "rd-l"/);
  });

  it('refuses a side part as the root, stage numbers on parts that do not stage, and heights on stacked parts', () => {
    const rootLeg: Blueprint = { formatVersion: 5, name: 'L', parts: [{ id: 'leg', partId: 'landing-leg', attachedTo: null }] };
    expect(designIssues(parseBlueprint(rootLeg, 'test'), catalog).join('\n')).toMatch(/a side part cannot be the root/);
    // A dropped booster is rooted at its radial decoupler: fine as a flying piece.
    expect(issues(rootLeg)).toBe('');
    const stagedTank = sided([]).parts.map((part) => (part.id === 'core' ? { ...part, stage: 1 } : part));
    expect(issues({ ...sided([]), parts: stagedTank })).toMatch(/"Propellant Tank" is not fired by the stage key/);
    const high = sided([]).parts.map((part) => (part.id === 'engine' ? { ...part, attachedTo: { instanceId: 'core', node: 'bottom' as const, alongM: 1 } } : part));
    expect(issues({ ...sided([]), parts: high })).toMatch(/only parts on the side of a tank or capsule have a height/);
  });

  it('mirror twins must name each other and be the same part', () => {
    const lonely = booster.map((part) => (part.id === 'rd-r' ? { ...part, mirror: undefined } : part));
    expect(() => parseBlueprint(sided(lonely), 'test')).toThrow(/mirror twin "rd-r" does not name "rd-l" back/);
    const mixed = booster.map((part) => (part.id === 'nc-r' ? { ...part, mirror: 'be-l' } : part));
    expect(() => parseBlueprint(sided(mixed), 'test')).toThrow(/mirror twin/);
    expect(() => parseBlueprint(sided([{ ...booster[0]!, mirror: 'nowhere' }]), 'test')).toThrow(/is not another part of this design/);
  });

  it('top and bottom still hold one part each', () => {
    const twice = [...booster, { id: 'x', partId: 'engine-a', attachedTo: { instanceId: 'core', node: 'bottom' as const } }];
    expect(() => parseBlueprint(sided(twice), 'test')).toThrow(/the bottom node of "core" already has a part attached/);
  });
});
