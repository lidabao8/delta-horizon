import {
  BLUEPRINT_FORMAT_VERSION,
  parseBlueprint,
  type Blueprint,
  type PartInstance,
  type PartParams,
} from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { DataError } from '../data/errors';

/**
 * The parts of a blueprint in stack order, top first. Milestone 1 vessels are
 * a single vertical stack, so this order is all the sim needs to know about
 * how the parts are joined.
 */
export function stackOrder(blueprint: Blueprint): PartInstance[] {
  const root = blueprint.parts.find((part) => part.attachedTo === null);
  if (!root) return [];
  const childOn = (parentId: string, node: 'top' | 'bottom'): PartInstance | undefined =>
    blueprint.parts.find(
      (part) => part.attachedTo?.instanceId === parentId && part.attachedTo.node === node,
    );

  const above: PartInstance[] = [];
  for (let part = childOn(root.id, 'top'); part; part = childOn(part.id, 'top')) above.unshift(part);
  const below: PartInstance[] = [];
  for (let part = childOn(root.id, 'bottom'); part; part = childOn(part.id, 'bottom')) below.push(part);
  return [...above, root, ...below];
}

/** One entry of a stack being turned into a blueprint. */
export interface StackEntry {
  readonly id: string;
  readonly partId: string;
  readonly params?: PartParams;
}

/** Builds a blueprint from parts listed top first. The top part is the root; each other part hangs below the one before. */
export function blueprintFromStack(name: string, entries: readonly StackEntry[]): Blueprint {
  return {
    formatVersion: BLUEPRINT_FORMAT_VERSION,
    name,
    parts: entries.map((entry, index) => ({
      id: entry.id,
      partId: entry.partId,
      ...(entry.params ? { params: entry.params } : {}),
      attachedTo: index === 0 ? null : { instanceId: entries[index - 1]!.id, node: 'bottom' as const },
    })),
  };
}

/**
 * Checks a structurally valid blueprint against the catalog and the stacking
 * rules. Returns readable problems; an empty list means any vessel or piece
 * of debris built from it is sound.
 */
export function stackIssues(blueprint: Blueprint, catalog: Catalog): string[] {
  const issues: string[] = [];
  const byId = new Map(blueprint.parts.map((part) => [part.id, part]));

  blueprint.parts.forEach((part, index) => {
    const where = `parts[${index}] (${part.id})`;
    const def = catalog.parts[part.partId];
    if (!def) {
      issues.push(`${where}.partId: unknown part "${part.partId}"`);
      return;
    }

    const params = part.params ?? {};
    if (def.tank) {
      const { minDiameterM, maxDiameterM, minLengthM, maxLengthM } = def.tank;
      const diameterM = params.diameterM ?? def.diameterM;
      const lengthM = params.lengthM ?? def.heightM;
      if (diameterM < minDiameterM || diameterM > maxDiameterM) {
        issues.push(
          `${where}.params.diameterM: must be between ${minDiameterM} and ${maxDiameterM} m (got ${diameterM})`,
        );
      }
      if (lengthM < minLengthM || lengthM > maxLengthM) {
        issues.push(
          `${where}.params.lengthM: must be between ${minLengthM} and ${maxLengthM} m (got ${lengthM})`,
        );
      }
    } else if (params.diameterM !== undefined || params.lengthM !== undefined) {
      issues.push(`${where}.params: only tanks can be resized, and "${def.name}" is not a tank`);
    }
    if (params.thrustLimit !== undefined && !def.engine) {
      issues.push(`${where}.params.thrustLimit: only engines have a thrust limit, and "${def.name}" is not an engine`);
    }

    // A part hanging below its parent is joined by its own top, so anything
    // attached to it must go on its bottom, and the reverse above the root.
    const link = part.attachedTo;
    const parent = link ? byId.get(link.instanceId) : undefined;
    if (link && parent?.attachedTo && parent.attachedTo.node !== link.node) {
      issues.push(
        `${where}.attachedTo: the ${link.node} node of "${parent.id}" is where it joins "${parent.attachedTo.instanceId}"`,
      );
    }
  });

  return issues;
}

/** The extra rule for something the player can launch: exactly one capsule. */
export function designIssues(blueprint: Blueprint, catalog: Catalog): string[] {
  const issues = stackIssues(blueprint, catalog);
  const capsules = blueprint.parts.filter((part) => catalog.parts[part.partId]?.command).length;
  if (capsules !== 1) {
    issues.push(`a rocket needs exactly one capsule, and this one has ${capsules === 0 ? 'none' : capsules}`);
  }
  return issues;
}

/**
 * Validates raw data as a launchable design: the blueprint structure, then
 * the catalog and stacking rules, then the capsule rule. Throws a DataError
 * naming `source` if anything is wrong.
 */
export function parseDesign(raw: unknown, catalog: Catalog, source: string): Blueprint {
  const blueprint = parseBlueprint(raw, source);
  const issues = designIssues(blueprint, catalog);
  if (issues.length > 0) throw new DataError(source, issues);
  return blueprint;
}
