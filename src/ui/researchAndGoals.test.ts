import { describe, expect, it } from 'vitest';
import { MILESTONE_IDS } from '../sim/data/careerSchema';
import { newCareer } from '../sim/career/state';
import { testSim } from '../sim/testing/sim';
import { updatedNewParts } from '../app/storage/newParts';
import { nodeState, treeLinePath } from './careerScreens';
import { GOAL_ORDER, MILESTONE_HOW, nextGoal } from './milestoneGuide';

/** 2026-12-01: the next goal, milestone descriptions, the research screen's node states and lines, new-part marks. */

const catalog = testSim().catalog;
const node = (id: string) => catalog.tech.find((candidate) => candidate.id === id)!;

describe('goals', () => {
  it('every milestone has a description and a place in the goal order', () => {
    for (const id of MILESTONE_IDS) {
      expect(MILESTONE_HOW[id].length).toBeGreaterThan(10);
      expect(GOAL_ORDER).toContain(id);
    }
  });
  it('the next goal is the first not reached; none when all are', () => {
    expect(nextGoal([])).toBe('reach10km');
    expect(nextGoal(['reach10km'])).toBe('reachSpace');
    expect(nextGoal([...MILESTONE_IDS])).toBeNull();
  });
});

describe('research node states', () => {
  const career = newCareer(catalog);
  it('tells apart researched, short of science, waiting for a milestone and waiting for research', () => {
    // A new career starts with the free Sounding rockets node (2026-12-01); Liquid engines is the first to buy.
    expect(nodeState(career, node('start'))).toBe('done');
    expect(nodeState(career, node('basics'))).toBe('needsScience');
    expect(nodeState({ ...career, science: 100 }, node('basics'))).toBe('ready');
    expect(nodeState({ ...career, science: 1000, researched: ['start', 'basics', 'sas'] }, node('navigation'))).toBe('needsMilestone');
    expect(nodeState({ ...career, science: 1000, researched: ['start', 'basics', 'sas'], milestones: ['orbit'] }, node('navigation'))).toBe('ready');
    expect(nodeState(career, node('heavyTankage'))).toBe('needsResearch');
  });
});

describe('tree lines', () => {
  const size = { nodeW: 150, nodeH: 74, gapX: 70, gapY: 22 };
  it('next-door columns turn in their shared gap', () => {
    expect(treeLinePath({ x: 10, y: 10 }, { x: 230, y: 106 }, size)).toBe('M160 47 H195 V143 H230');
  });
  it('a line skipping columns runs along the gap above the target row, never through a column', () => {
    const path = treeLinePath({ x: 10, y: 10 }, { x: 450, y: 106 }, size);
    expect(path).toBe('M160 47 H195 V95 H415 V143 H450');
  });
});

describe('new parts', () => {
  it('adds researched parts and drops used ones; unchanged lists are the same array', () => {
    const list = updatedNewParts([], ['decoupler'], new Set());
    expect(list).toEqual(['decoupler']);
    expect(updatedNewParts(list, [], new Set())).toBe(list);
    expect(updatedNewParts(list, ['engine-v'], new Set(['decoupler']))).toEqual(['engine-v']);
  });
});
