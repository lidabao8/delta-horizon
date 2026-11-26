import { describe, expect, it } from 'vitest';
import { testSim } from '../sim/testing/sim';
import { deltaVBudget } from '../sim/vessel/budget';
import { bodyFacts } from './bodyFacts';
import { deltaVMapBranches } from './deltaVMap';

const sim = testSim();
const legs = deltaVBudget(sim.bodies);
const name = (id: string) => sim.bodies.bodies[id]!.name;

describe('the map’s body panel and the Δv map (Milestone UX)', () => {
  it('give Cradle real gravity, air and the pad-to-orbit Δv, and Rust a landing figure', () => {
    const cradle = bodyFacts(sim.bodies.bodies['cradle']!, legs);
    expect(cradle.find((row) => row.label === 'Surface gravity')!.value).toMatch(/^9\.8/);
    expect(cradle.some((row) => row.label === 'Δv from the pad to orbit')).toBe(true);
    expect(bodyFacts(sim.bodies.bodies['rust']!, legs).some((row) => row.label === 'Δv from the pad to land')).toBe(true);
    expect(bodyFacts(sim.bodies.bodies['lumen']!, legs).find((row) => row.label === 'Air')!.value).toBe('none');
  });

  it('branch to Lumen and the three planets, totals rising along each branch', () => {
    const branches = deltaVMapBranches(legs, name);
    expect(branches.map((branch) => branch.title)).toEqual(['Lumen', 'Ember', 'Vesper', 'Rust']);
    for (const branch of branches) {
      const totals = branch.steps.map((step) => step.totalMS).filter(Number.isFinite);
      expect(totals).toEqual([...totals].sort((a, b) => a - b));
    }
  });
});
