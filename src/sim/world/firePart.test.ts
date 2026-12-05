import { describe, expect, it } from 'vitest';
import { orbiter } from '../testing/designs';
import { probeInOrbit } from '../testing/probes';
import { simWithRootBody } from '../testing/sim';
import { partMenuModel } from '../../ui/partMenu';
import { applyCommand, type Command } from './commands';
import { activeVessel, type WorldState } from './state';

/** The flight part menu's own actions (2026-12-05): firing one part out of the staging order. */
const sim = simWithRootBody({ atmosphere: null });
const apply = (world: WorldState, ...commands: Command[]) => commands.reduce((current, command) => applyCommand(current, command, sim).world, world);

describe('firing one part from its menu', () => {
  const start = (): WorldState => probeInOrbit(sim, orbiter, sim.bodies.homeId, 200_000).world;

  it('lights the upper engine out of order, leaving the rest of the staging as it was', () => {
    const world = start();
    const before = activeVessel(world)!;
    const stageOf = (w: WorldState, id: string) => activeVessel(w)!.blueprint.parts.find((part) => part.id === id)!.stage;
    const order = ['stage-engine', 'decoupler', 'lander-engine'].map((id) => stageOf(world, id)!);
    expect(order[0]).toBeLessThan(order[1]!);
    const fired = apply(world, { type: 'firePart', partId: 'lander-engine' });
    const after = activeVessel(fired)!;
    expect(after.nextStage).toBe(before.nextStage + 1);
    expect(stageOf(fired, 'lander-engine')).toBe(before.nextStage);
    // The others keep their order, after it.
    expect(stageOf(fired, 'stage-engine')!).toBeLessThan(stageOf(fired, 'decoupler')!);
    expect(stageOf(fired, 'stage-engine')!).toBeGreaterThan(stageOf(fired, 'lander-engine')!);
  });

  it('decouples now: the vessel loses what lay beyond the decoupler', () => {
    const world = start();
    const fired = apply(world, { type: 'firePart', partId: 'decoupler' });
    expect(fired.vessels.length).toBe(world.vessels.length + 1);
    expect(activeVessel(fired)!.blueprint.parts.some((part) => part.id === 'stage-engine')).toBe(false);
  });

  it('refuses a part already fired, and the menu offers Decouple and Activate engine', () => {
    const world = apply(start(), { type: 'stage' });
    const vessel = activeVessel(world)!;
    const again = apply(world, { type: 'firePart', partId: 'stage-engine' });
    expect(activeVessel(again)!.nextStage).toBe(vessel.nextStage);
    const labels = (id: string) => partMenuModel(world, vessel, id, sim)!.actions.map((action) => action.label);
    expect(labels('decoupler')).toContain('Decouple');
    expect(labels('lander-engine')).toContain('Activate engine');
    expect(labels('stage-engine')).toContain('Shut down engine');
  });
});
