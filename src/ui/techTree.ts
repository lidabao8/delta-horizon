import type { TechNode } from '../sim/data/careerSchema';

/** A node's place in the drawn tree: its column (depth from the start) and its row within the column. */
export interface TreePlace {
  readonly id: string;
  readonly column: number;
  readonly row: number;
}

/**
 * Lays out the tech tree for the research screen (Milestone LF, A5.4): each node's column is the length of the longest
 * chain of requirements leading to it, so every line runs left to right; within a column, nodes are ordered by the mean row
 * of what they need, so lines cross as little as a simple pass allows. Pure, so it can be tested.
 */
export function layoutTree(nodes: readonly TechNode[]): TreePlace[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const depth = new Map<string, number>();
  const depthOf = (id: string, seen: Set<string> = new Set()): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    seen.add(id);
    const node = byId.get(id);
    const d = node && node.requires.length > 0 ? 1 + Math.max(...node.requires.map((r) => (byId.has(r) ? depthOf(r, seen) : -1))) : 0;
    depth.set(id, Math.max(0, d));
    return Math.max(0, d);
  };
  for (const node of nodes) depthOf(node.id);
  const columns = new Map<number, TechNode[]>();
  for (const node of nodes) {
    const c = depth.get(node.id)!;
    columns.set(c, [...(columns.get(c) ?? []), node]);
  }
  const row = new Map<string, number>();
  const places: TreePlace[] = [];
  for (const c of [...columns.keys()].sort((a, b) => a - b)) {
    const list = columns.get(c)!;
    const key = (node: TechNode): number => {
      const parents = node.requires.filter((r) => row.has(r)).map((r) => row.get(r)!);
      return parents.length > 0 ? parents.reduce((s, v) => s + v, 0) / parents.length : nodes.indexOf(node);
    };
    const sorted = [...list].sort((a, b) => key(a) - key(b));
    sorted.forEach((node, i) => {
      row.set(node.id, i);
      places.push({ id: node.id, column: c, row: i });
    });
  }
  return places;
}
