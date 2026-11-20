import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { scienceList } from './experiments';
import { situationValue } from './science';

/**
 * Milestone 8g: the balance guard. Instruments are extra science, but they
 * must never buy out the tree on their own, and what a body offers before the
 * player gets there must stay small.
 */
const sim = testSim();
const catalog = sim.catalog;
const rows = scienceList({ experiments: [], experimentsReturned: [] }, catalog, sim.bodies.homeId);
const sum = (pick: (row: (typeof rows)[number]) => boolean): number => rows.filter(pick).reduce((total, row) => total + row.worth, 0);
const treeCost = catalog.tech.reduce((total, node) => total + node.costScience, 0);
const milestoneScience = (ids: readonly string[]): number => ids.reduce((total, id) => total + (catalog.career.milestones as Record<string, { science: number }>)[id]!.science, 0);

describe('the science budget', () => {
  it('every instrument at Cradle and Lumen together cannot pay for the whole tree', () => {
    expect(sum((row) => row.where.includes('Cradle') || row.where.includes('Lumen'))).toBeLessThan(treeCost * 0.75);
  });

  // Milestone 11d: six more worlds. No single world's instruments can buy the tree, and all of them together stay within
  // three times it: the tree itself grows in Milestone 18, so this bound is to be set again then.
  it.each(['Halcyon', 'Ember', 'Vesper', 'Rust', 'Pip', 'Flint', 'Ash'])('the instruments of %s alone cannot pay for the tree', (world) => {
    expect(sum((row) => new RegExp(`${world}(,|$)`).test(row.where))).toBeLessThan(treeCost * 0.75);
  });

  it('every instrument on every world together stays within three times the tree for now', () => {
    expect(sum(() => true)).toBeLessThan(treeCost * 3);
  });

  it('at home, instruments are a small extra beside the capsule (under a fifth of the tree)', () => {
    expect(sum((row) => row.where.includes('Cradle'))).toBeLessThan(treeCost * 0.2);
  });

  it('everything at Cradle (capsule situations, home milestones, instruments) cannot buy the tree: Lumen is still needed', () => {
    const capsule = ['lowAir', 'highAir', 'lowSpace', 'highSpace'].reduce((total, band) => total + situationValue(`cradle:${band}`, catalog), 0);
    const homeMilestones = milestoneScience(['reach10km', 'reachSpace', 'orbit', 'returnFromSpace']);
    const atCradle = capsule + homeMilestones + sum((row) => row.where.includes('Cradle'));
    expect(atCradle).toBeLessThan(treeCost * 0.5);
  });

  it('no single instrument run is worth more than two thirds of the most expensive node', () => {
    const dearest = Math.max(...catalog.tech.map((node) => node.costScience));
    expect(Math.max(...rows.map((row) => row.worth))).toBeLessThan(dearest / 1.5);
  });

  it('a better region always pays more than a poorer one, and more is paid at Lumen than at Cradle for the same run', () => {
    const regions = catalog.career.science.bodies['lumen']!.regions!;
    const multipliers = regions.map((region) => region.multiplier);
    expect(Math.max(...multipliers)).toBeGreaterThan(Math.min(...multipliers));
    expect(catalog.career.science.bodies['lumen']!.multiplier).toBeGreaterThan(catalog.career.science.bodies['cradle']!.multiplier);
  });
});
