import { describe, expect, it } from 'vitest';
import { isOtherStarsBody } from '../bodies/system';
import { rulesFor } from '../career/rules';
import { newCareer } from '../career/state';
import { pairInOrbit } from '../testing/pairs';
import { testSim } from '../testing/sim';
import { eventMessage } from '../../ui/eventMessages';
import { applyCommand } from './commands';
import type { WorldState } from './state';

// Milestone X (question 6): another star, or a body of its system, can be the map target only after Stellar cartography,
// in Science and Career. Sandbox has no career and is unchanged.
const sim = testSim();
const catalog = sim.catalog;

const withCareer = (world: WorldState, researched: readonly string[], careerMode: boolean): WorldState => ({
  ...world,
  career: { ...newCareer(catalog), researched: [...researched] },
  rules: rulesFor('standard', catalog, !careerMode),
});
const target = (world: WorldState, id: string) => applyCommand(world, { type: 'setTarget', kind: 'body', id }, sim);

describe('which bodies belong to another star', () => {
  it('Halcyon and its planets do not; other stars and their planets do; the space between the stars does not', () => {
    for (const id of ['halcyon', 'cradle', 'lumen']) expect(isOtherStarsBody(sim.bodies, id)).toBe(false);
    for (const id of ['cinder', 'gloam', 'lantern', 'maw']) expect(isOtherStarsBody(sim.bodies, id)).toBe(true);
    expect(isOtherStarsBody(sim.bodies, sim.bodies.rootId)).toBe(false);
  });
});

describe('choosing another star as the target (Milestone X)', () => {
  for (const [mode, careerMode] of [['Science', false], ['Career', true]] as const) {
    it(`${mode}: refused without Stellar cartography, with a message; home-system bodies still allowed`, () => {
      const world = withCareer(pairInOrbit(sim), ['start'], careerMode);
      const refused = target(world, 'lantern');
      expect(refused.world.target ?? null).toBeNull();
      expect(refused.events).toHaveLength(1);
      const event = refused.events[0]!;
      expect(event.type).toBe('targetRefused');
      const message = eventMessage(event, true, () => 'Lantern');
      expect(message?.text).toBe('Choosing Lantern as the target needs the Stellar cartography research');
      expect(target(world, 'gloam').world.target ?? null).toBeNull();
      expect(target(world, 'lumen').world.target?.id).toBe('lumen');
    });

    it(`${mode}: allowed once Stellar cartography is researched`, () => {
      const world = withCareer(pairInOrbit(sim), ['start', 'stellar-cartography'], careerMode);
      expect(target(world, 'lantern').world.target?.id).toBe('lantern');
      expect(target(world, 'maw').world.target?.id).toBe('maw');
    });
  }

  it('Sandbox (no career): every star can be the target', () => {
    const world = pairInOrbit(sim);
    expect(world.career ?? null).toBeNull();
    expect(target(world, 'lantern').world.target?.id).toBe('lantern');
    expect(target(world, 'gloam').world.target?.id).toBe('gloam');
  });
});
