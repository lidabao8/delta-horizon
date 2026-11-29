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
    // No two nodes share a cell.
    expect(new Set(places.map((p) => `${p.column}:${p.row}`)).size).toBe(places.length);
  });
});
