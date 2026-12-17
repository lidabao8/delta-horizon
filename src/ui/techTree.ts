import type { TechBranch, TechNode } from '../sim/data/careerSchema';

/** A node's place in the drawn tree: its column (depth from the start) and its row (may be fractional: the tree is not a grid). */
export interface TreePlace {
  readonly id: string;
  readonly column: number;
  readonly row: number;
  /** The node it hangs from in the drawing (the requirement in the nearest column), or null for the start. */
  readonly parent: string | null;
  /** Which first-level branch it belongs to (the start's child it descends from), for colouring; null for the start. */
  readonly branch: string | null;
}

/**
 * Lays out the tech tree for the research screen as a tree (2026-12-01; a grid of packed columns before). Each node's column
 * is the length of the longest chain of requirements to it, so every line runs left to right. Each node hangs from one parent
 * (its requirement in the nearest column); leaves take the next free row, in the order the data lists them, and a parent sits
 * centred beside its children, so branches fan out from the start. Other requirements are still drawn, as lighter lines. Pure.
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

  // The drawing parent: the requirement in the nearest column (the deepest one), the first listed on a tie.
  const parentOf = new Map<string, string | null>();
  for (const node of nodes) {
    const known = node.requires.filter((r) => byId.has(r));
    let best: string | null = null;
    for (const r of known) if (best === null || depth.get(r)! > depth.get(best)!) best = r;
    parentOf.set(node.id, best);
  }
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    const parent = parentOf.get(node.id);
    if (parent) children.set(parent, [...(children.get(parent) ?? []), node.id]);
  }

  const row = new Map<string, number>();
  let nextRow = 0;
  const place = (id: string): void => {
    const kids = children.get(id) ?? [];
    if (kids.length === 0) {
      row.set(id, nextRow);
      nextRow += 1;
      return;
    }
    for (const kid of kids) place(kid);
    row.set(id, (row.get(kids[0]!)! + row.get(kids[kids.length - 1]!)!) / 2);
  };
  for (const node of nodes) if (parentOf.get(node.id) === null) place(node.id);

  const branchOf = (id: string): string | null => {
    let at = id;
    let parent = parentOf.get(at) ?? null;
    if (parent === null) return null;
    while (parentOf.get(parent) !== null && parentOf.get(parent) !== undefined) {
      at = parent;
      parent = parentOf.get(at)!;
    }
    return at;
  };

  return nodes.map((node) => ({ id: node.id, column: depth.get(node.id)!, row: row.get(node.id)!, parent: parentOf.get(node.id) ?? null, branch: branchOf(node.id) }));
}

/**
 * A curved line from the right edge of one node to the left edge of another (2026-12-01): an S-curve that leaves and arrives
 * level, like a branch.
 */
export function treeCurve(from: { x: number; y: number }, to: { x: number; y: number }, size: { nodeW: number; nodeH: number }): string {
  const x1 = from.x + size.nodeW;
  const y1 = from.y + size.nodeH / 2;
  const x2 = to.x;
  const y2 = to.y + size.nodeH / 2;
  const bend = Math.max(30, (x2 - x1) * 0.5);
  return `M${x1} ${y1} C${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
}

/** Milestone X: the names and colours of the interstellar-era branches (the `branch` field on a tech node). */
export const ERA_BRANCHES: Readonly<Record<TechBranch, { readonly name: string; readonly color: string }>> = {
  'fusion-era': { name: 'Fusion era', color: '#e8963c' },
  'deep-space': { name: 'Deep space', color: '#4fa3e0' },
  antimatter: { name: 'Antimatter', color: '#d46ab0' },
  interstellar: { name: 'Interstellar', color: '#5fc8c0' },
};

/**
 * Milestone X: where each era branch's name goes on the tree: above its first node (the leftmost column, then the topmost
 * row). Pure; one entry per branch that has nodes, in the order of `ERA_BRANCHES`.
 */
export function eraLabels(nodes: readonly TechNode[], places: readonly TreePlace[]): { readonly branch: TechBranch; readonly id: string }[] {
  const at = new Map(places.map((p) => [p.id, p]));
  const labels: { branch: TechBranch; id: string }[] = [];
  for (const branch of Object.keys(ERA_BRANCHES) as TechBranch[]) {
    let first: TreePlace | null = null;
    for (const node of nodes) {
      const place = at.get(node.id);
      if (node.branch !== branch || !place) continue;
      if (!first || place.column < first.column || (place.column === first.column && place.row < first.row)) first = place;
    }
    if (first) labels.push({ branch, id: first.id });
  }
  return labels;
}
