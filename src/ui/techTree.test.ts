import { describe, expect, it } from 'vitest';
import { testCatalog } from '../sim/testing/catalog';
import { layoutTree } from './techTree';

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
