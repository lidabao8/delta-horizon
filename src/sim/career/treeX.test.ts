import { describe, expect, it } from 'vitest';
import { TECH_BRANCHES } from '../data/careerSchema';
import { instrumentRows, nodesWithPrerequisites } from '../testing/audit';
import { testSim } from '../testing/sim';

/**
 * Milestone X: the tree after the Fusion era split and the Deep space branch (docs/milestone-x.md). The pacing numbers are the
 * caps of every subject (no flying): each era's nodes, with everything they need, cost less than the science on offer before the
 * trips that need them.
 */
const catalog = testSim().catalog;
const node = (id: string) => catalog.tech.find((candidate) => candidate.id === id)!;
const costOf = (ids: readonly string[]): number => ids.reduce((sum, id) => sum + node(id).costScience, 0);
const tree = costOf(catalog.tech.map((n) => n.id));
const rows = instrumentRows(catalog, catalog.homeBodyId);
const scienceAt = (bodies: readonly string[], band?: (band: string) => boolean): number =>
  rows.filter((row) => bodies.includes(row.bodyId) && (!band || band(row.band))).reduce((sum, row) => sum + row.worth, 0);
const byBranch = (branch: string): string[] => catalog.tech.filter((n) => n.branch === branch).map((n) => n.id);

const INNER = ['cradle', 'lumen', 'pip', 'halcyon', 'ember', 'vesper', 'rust', 'flint', 'ash'];
const GIANT_MOONS = ['squall', 'gale', 'rime', 'veil', 'glint'];
const NEAR_SPACE = (band: string): boolean => band === 'lowSpace';
const FAR_SPACE = (band: string): boolean => band !== 'lowSpace';

describe('Milestone X: the tech tree', () => {
  it('has 60 nodes costing 68,543 science, with the four era branches', () => {
    expect(catalog.tech.length).toBe(60);
    expect(tree).toBe(68_543);
    expect(byBranch('fusion-era')).toEqual(['fusion', 'fusion-reactors', 'droplet-radiators', 'zero-boiloff-cryo']);
    expect(byBranch('deep-space')).toEqual(['deep-space-network', 'stellar-cartography', 'magnetic-sails', 'interstellar-probes']);
    expect(costOf(byBranch('antimatter'))).toBe(20_000);
    expect(costOf([...byBranch('interstellar'), 'magnetic-sails', 'interstellar-probes'])).toBe(32_700);
    for (const branch of TECH_BRANCHES) expect(byBranch(branch).length).toBeGreaterThan(0);
  });

  it('unlocks every part from exactly one node (known exception: the Radiator from Nuclear propulsion and Fission power)', () => {
    const from = new Map<string, string[]>();
    for (const n of catalog.tech) for (const part of n.unlocks.parts ?? []) from.set(part, [...(from.get(part) ?? []), n.id]);
    const live = catalog.partList.filter((part) => !part.retired).map((part) => part.id);
    expect(live.filter((id) => !from.has(id))).toEqual([]);
    expect([...from].filter(([, nodes]) => nodes.length > 1)).toEqual([['radiator', ['nuclear', 'fission']]]);
    expect(from.get('droplet-radiator')).toEqual(['droplet-radiators']);
    expect(from.get('deep-space-dish')).toEqual(['deep-space-network']);
    expect(from.get('fusion-power-plant')).toEqual(['fusion-reactors']);
    expect(from.get('cryo-cooler')).toEqual(['zero-boiloff-cryo']);
    expect(catalog.tech.filter((n) => n.unlocks.starTargets).map((n) => n.id)).toEqual(['stellar-cartography']);
  });

  it('reaches every node from the start', () => {
    const start = catalog.tech.find((n) => n.requires.length === 0)!.id;
    for (const n of catalog.tech) expect(nodesWithPrerequisites(catalog, n.id), n.id).toContain(start);
  });

  it('paces each era: its nodes and everything they need cost less than the science on offer before its trips', () => {
    const inner = scienceAt(INNER);
    const halcyonSystem = scienceAt([...INNER, ...GIANT_MOONS]);
    const beforeStars = halcyonSystem + scienceAt(['neighborhood'], NEAR_SPACE);
    const beforeFar = beforeStars + scienceAt(['neighborhood'], FAR_SPACE) + scienceAt(['cinder', 'gloam', 'kindle', 'spark', 'tinder', 'soot']);
    const all = rows.reduce((sum, row) => sum + row.worth, 0);
    // Due by each stage: the whole tree before it (not only the prerequisites), the strict reading.
    const preFusion = catalog.tech.filter((n) => n.branch === undefined).map((n) => n.id);
    const firstFusion = costOf([...preFusion, 'fusion']);
    const fusionEra = costOf([...preFusion, ...byBranch('fusion-era')]);
    const firstStarTrip = costOf([...preFusion, ...byBranch('fusion-era'), 'deep-space-network', 'stellar-cartography', ...byBranch('antimatter')]);
    console.log(
      [
        '| Stage | Science on offer | Tree due | Share |',
        '|---|---:|---:|---:|',
        ...[
          ['First fusion ship (inner system)', inner, firstFusion],
          ['Fusion era done (+ gas giant moons)', halcyonSystem, fusionEra],
          ['First star trip (+ near Neighborhood)', beforeStars, firstStarTrip],
          ['Before Lantern and the Maw', beforeFar, tree],
          ['Whole game', all, tree],
        ].map(([name, offer, due]) => `| ${name} | ${Math.round(offer as number)} | ${due} | ${Math.round((100 * (due as number)) / (offer as number))}% |`),
      ].join('\n'),
    );
    expect([firstFusion, fusionEra, firstStarTrip]).toEqual([7_343, 11_843, 35_843]);
    expect(costOf(nodesWithPrerequisites(catalog, 'fusion'))).toBeLessThan(firstFusion);
    expect(firstFusion).toBeLessThan(inner);
    expect(fusionEra).toBeLessThan(halcyonSystem);
    expect(firstStarTrip).toBeLessThan(beforeStars);
    expect(tree).toBeLessThan(beforeFar);
    expect(all).toBeGreaterThan(1.25 * tree);
  });
});
