import { describe, expect, it } from 'vitest';
import { testCatalog } from '../sim/testing/catalog';
import { ERA_BRANCHES, eraLabels, layoutTree } from './techTree';

describe('the tech tree layout', () => {
  it('places every node once, each to the right of everything it needs', () => {
    const nodes = testCatalog().tech;
    const places = layoutTree(nodes);
    expect(places).toHaveLength(nodes.length);
    const at = new Map(places.map((p) => [p.id, p]));
    for (const node of nodes) {
      for (const need of node.requires) {
        if (at.has(need)) expect(at.get(need)!.column).toBeLessThan(at.get(node.id)!.column);
      }
    }
    // No two nodes in a column closer than a whole row (rows may be fractional: it is a tree, not a grid).
    for (const a of places) for (const b of places) if (a !== b && a.column === b.column) expect(Math.abs(a.row - b.row)).toBeGreaterThanOrEqual(1);
  });

  it('hangs each node from its nearest requirement, with the parent centred beside its children (2026-12-01)', () => {
    const nodes = testCatalog().tech;
    const places = layoutTree(nodes);
    const at = new Map(places.map((p) => [p.id, p]));
    // The free Sounding rockets node is the root since 2026-12-01.
    expect(at.get('start')!.parent).toBeNull();
    expect(at.get('basics')!.parent).toBe('start');
    expect(at.get('launchpad3')!.parent).toBe('launchpad2');
    expect(at.get('launchpad2')!.branch).toBe('launchpad2');
    for (const place of places) {
      const kids = places.filter((p) => p.parent === place.id);
      if (kids.length === 0) continue;
      const rows = kids.map((k) => k.row);
      expect(place.row).toBeCloseTo((Math.min(...rows) + Math.max(...rows)) / 2, 9);
    }
  });
});

describe('the interstellar-era branches on the tree (Milestone X)', () => {
  const nodes = testCatalog().tech;
  const places = layoutTree(nodes);
  const at = new Map(places.map((p) => [p.id, p]));

  it('every era branch lays out with no two nodes on one spot, and each gets one label', () => {
    for (const branch of Object.keys(ERA_BRANCHES)) {
      const mine = places.filter((p) => nodes.find((n) => n.id === p.id)!.branch === branch);
      expect(mine.length).toBeGreaterThan(0);
      for (const a of mine) for (const b of mine) if (a !== b && a.column === b.column) expect(Math.abs(a.row - b.row)).toBeGreaterThanOrEqual(1);
    }
    const labels = eraLabels(nodes, places);
    expect(labels.map((l) => l.branch)).toEqual(Object.keys(ERA_BRANCHES));
  });

  it('puts each label on the branch’s leftmost node, the topmost on a tie, with no node in the row gap above it', () => {
    for (const label of eraLabels(nodes, places)) {
      const first = at.get(label.id)!;
      for (const node of nodes.filter((n) => n.branch === label.branch)) {
        const place = at.get(node.id)!;
        expect(place.column > first.column || (place.column === first.column && place.row >= first.row)).toBe(true);
      }
      for (const other of places) if (other !== first && other.column === first.column) expect(other.row < first.row - 0.999 || other.row > first.row).toBe(true);
    }
    expect(eraLabels(nodes, places).find((l) => l.branch === 'fusion-era')!.id).toBe('fusion');
  });
});
