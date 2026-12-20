import { describe, expect, it } from 'vitest';
import { deserializeSave, serializeSave } from '../save/game';
import { orbiter } from '../testing/designs';
import { golden } from '../testing/golden';
import { testSim } from '../testing/sim';
import { emptyWorld } from '../world/state';
import { launchDesign } from './launch';
import { newCareer } from './state';
import { allowed, researchBlocker } from './tech';
import { scaleBlueprintMetres } from '../data/blueprintSchema';

/**
 * Milestone 3b step 1 adds two tech nodes. A career saved before that (a
 * version 6 save, written once before `data/tech.json` changed) must load
 * with the new nodes unresearched and nothing else different: research is
 * stored as the list of nodes a career has, so no migration is needed.
 */

const sim = testSim();

/** A career just after its first orbit, with an orbiter on the pad, as saved before the new nodes existed. */
const careerSave = () =>
  golden(
    '../save/fixtures/save-v6-career-before-3b.json',
    () => {
      const career = {
        ...newCareer(sim.catalog),
        funds: 47_624,
        science: 55,
        researched: ['basics', 'staging', 'sas', 'tankage'],
        milestones: ['reach10km', 'reachSpace', 'returnFromSpace', 'orbit'] as const,
        launchpadLevel: 2,
      };
      const world = launchDesign({ ...emptyWorld(), career: { ...career, milestones: [...career.milestones] } }, orbiter, 'cradle', sim);
      return serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog);
    },
    { writeOnce: true },
  );

describe('a career saved before Milestone 3b', () => {
  it('loads with the new nodes unresearched and everything else as saved', () => {
    const raw = careerSave();
    const loaded = deserializeSave(raw, sim.catalog, 'save-v6-career-before-3b.json');
    // Nothing is added, dropped or changed on the way in: saved again, its career, vessels and clock are as they were.
    // (Compared field by field rather than as a whole file, so a later save format can still pass.)
    const again = serializeSave({ world: loaded.world, revertToLaunch: null, revertToBuilder: null }, sim.catalog) as unknown as { world: Record<string, unknown> };
    const before = raw as unknown as { world: Record<string, unknown> };
    for (const field of ['timeS', 'activeVesselId', 'landedOn']) expect(again.world[field], field).toEqual(before.world[field]);
    // Save format 13 (Milestone 8) added the experiment lists; format 18 (Milestone KS) turned them and the situation lists into
    // science collected per subject; nothing else changed in it.
    const { recorded: _r, returned: _t, ...kept } = before.world['career'] as Record<string, unknown>;
    // Format 19 (2026-12-01) put the solid-motor start first and kept the old start's long tanks (liquidBasics).
    const researched = (kept['researched'] as string[]) ?? [];
    expect(again.world['career']).toEqual({ ...kept, researched: ['start', ...researched, 'liquidBasics'], scienceCollected: {} });
    // Save format 8 (Milestone 7) gave vessels an RCS input and a list of nodes in place of the one node, format 9
    // docked partners and a control part, format 10 switched-off engines; the rest is as saved.
    // Save format 11 (Milestone 5b) made the blueprints format 3, which changes only their version number; format 12 gave each part a place.
    // Design format 5 (2026-11-30) scaled old blueprints by 0.8, and version 19 clamped propellant to the new tanks: both have
    // their own tests, so blueprint sizes and propellant are compared as those migrations leave them.
    const asSaved = (again.world.vessels as any[]).map(({ translate: _t, nodes, docked: _d, controlPartId: _c, disabledEngines: _e, science: _sc, propellant: _pr, ...vessel }: any) => ({ ...vessel, node: nodes[0] ?? null, blueprint: { ...vessel.blueprint, formatVersion: 2, parts: vessel.blueprint.parts.map(({ place: _p, ...part }: any) => part) } }));
    const scaled = (before.world.vessels as any[]).map(({ propellant: _pr, ...vessel }: any) => ({ ...vessel, blueprint: { ...scaleBlueprintMetres(vessel.blueprint, 0.8), formatVersion: 2 } }));
    expect(asSaved).toEqual(scaled);
    const career = loaded.world.career!;
    expect(career.researched).toEqual(['start', 'basics', 'staging', 'sas', 'tankage', 'liquidBasics']);
    const rules = allowed(career, sim.catalog);
    for (const part of ['radial-decoupler', 'landing-leg', 'nose-cone']) expect(rules.parts!.has(part)).toBe(false);
  });

  it('offers the new nodes once their requirements are met', () => {
    const career = deserializeSave(careerSave(), sim.catalog, 'save-v6-career-before-3b.json').world.career!;
    // Side boosters needs heavy tanks first; landing legs needs the lander engine.
    expect(researchBlocker(career, 'sideBoosters', sim.catalog)).toMatch(/Heavy tanks/);
    expect(researchBlocker(career, 'landingLegs', sim.catalog)).toMatch(/Lander engine/);
    const later = { ...career, science: 1000, researched: [...career.researched, 'heavyTankage', 'deepThrottle', 'landerEngine'], milestones: [...career.milestones, 'lumenFlyby' as const] };
    expect(researchBlocker(later, 'sideBoosters', sim.catalog)).toBeNull();
    expect(researchBlocker(later, 'landingLegs', sim.catalog)).toBeNull();
  });
});
