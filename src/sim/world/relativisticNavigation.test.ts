import { describe, expect, it } from 'vitest';
import { allowed } from '../career/tech';
import { rulesFor } from '../career/rules';
import { newCareer } from '../career/state';
import { pairInOrbit } from '../testing/pairs';
import { testSim } from '../testing/sim';
import { burnProgramEndedMessage } from '../../ui/eventMessages';
import { applyCommand } from './commands';
import { activeVessel, type WorldState } from './state';

// 2026-12-19 (plan-interstellar, Interstellar branch): Relativistic navigation gives the trip planner to other stars and the
// ship clock. In Science and Career a flip and burn to another star is refused without it; Sandbox has no career and is unchanged.
const sim = testSim();
const catalog = sim.catalog;

const withCareer = (world: WorldState, researched: readonly string[], careerMode: boolean): WorldState => ({
  ...world,
  career: { ...newCareer(catalog), researched: [...researched] },
  rules: rulesFor('standard', catalog, !careerMode),
});
const flipTo = (world: WorldState, bodyId: string) => applyCommand(world, { type: 'setBurnProgram', program: { kind: 'flipBurn', bodyId } }, sim);

describe('Relativistic navigation', () => {
  it('the node unlocks it; Sandbox always has it', () => {
    expect(allowed(null, catalog).relativisticNavigation).toBe(true);
    expect(allowed({ ...newCareer(catalog), researched: ['start'] }, catalog).relativisticNavigation).toBe(false);
    expect(allowed({ ...newCareer(catalog), researched: ['start', 'relativistic-navigation'] }, catalog).relativisticNavigation).toBe(true);
  });

  for (const [mode, careerMode] of [['Science', false], ['Career', true]] as const) {
    it(`${mode}: a flip and burn to another star is refused without it, with a message; one in the home system is not`, () => {
      const world = withCareer(pairInOrbit(sim), ['start'], careerMode);
      const refused = flipTo(world, 'gloam');
      expect(activeVessel(refused.world)?.burnProgram ?? null).toBeNull();
      expect(refused.events).toEqual([expect.objectContaining({ type: 'burnProgramEnded', kind: 'flipBurn', reason: 'noNavigation' })]);
      expect(burnProgramEndedMessage('flipBurn', 'noNavigation').text).toBe('Flip and burn: a trip to another star needs the Relativistic navigation research');
      expect(activeVessel(flipTo(world, 'lumen').world)?.burnProgram?.kind).toBe('flipBurn');
    });

    it(`${mode}: allowed once it is researched`, () => {
      const world = withCareer(pairInOrbit(sim), ['start', 'relativistic-navigation'], careerMode);
      expect(activeVessel(flipTo(world, 'gloam').world)?.burnProgram?.kind).toBe('flipBurn');
    });
  }

  it('Sandbox (no career): a trip to another star can start', () => {
    const world = pairInOrbit(sim);
    expect(activeVessel(flipTo(world, 'gloam').world)?.burnProgram?.kind).toBe('flipBurn');
  });
});
