import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { capsuleParts, lumenRocket, orbiter, sounder, spaceHopper, stack } from '../testing/designs';
import { testSim } from '../testing/sim';
import { probeDesign } from './probeDesign';
import { launchChecklist } from './launchChecklist';

const sim = testSim();
const home = sim.bodies.bodies[sim.bodies.homeId]!;
const check = (design: Parameters<typeof launchChecklist>[0], looseSections?: number) => launchChecklist(design, sim.catalog, home, looseSections);

describe('the pre-launch checklist (Milestone UX)', () => {
  it('says nothing about the starter rocket or the career’s rockets', () => {
    for (const design of [starterRocket(), sounder, spaceHopper, orbiter, lumenRocket('Lumen', 0.1)]) expect(check(design), design.name).toEqual([]);
  });

  it('warns of no engine, no parachute on a capsule, a probe with no power, and too little thrust', () => {
    expect(check(stack('Pod', capsuleParts))).toEqual(expect.arrayContaining([expect.stringMatching(/No engine/)]));
    expect(check(stack('Bare', [['capsule', 'capsule'], ['tank', 'tank', { diameterM: 1, lengthM: 1 }], ['engine', 'engine-a']])).join(' ')).toMatch(/No parachute/);
    expect(check(probeDesign(sim)).join(' ')).toMatch(/No power source/);
    expect(check(probeDesign(sim, ['solar-cells'])).join(' ')).not.toMatch(/No power source/);
    const heavy = stack('Heavy', [...capsuleParts, ['tank', 'tank', { diameterM: 2.5, lengthM: 12 }], ['engine', 'engine-l']]);
    expect(check(heavy).join(' ')).toMatch(/less than the rocket's weight/);
  });

  it('warns when loose sections are left unattached on the table', () => {
    const rocket = starterRocket();
    expect(check(rocket, 0)).toEqual([]);
    expect(check(rocket, 1)).toEqual(['1 part is not attached to the rocket and will stay behind.']);
    expect(check(rocket, 3)).toEqual(['3 parts are not attached to the rocket and will stay behind.']);
  });
});
