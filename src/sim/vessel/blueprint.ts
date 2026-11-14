import {
  BLUEPRINT_FORMAT_VERSION,
  parseBlueprint,
  type Blueprint,
  type PartInstance,
  type PartParams,
} from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { hasSideNodes, isStageable } from '../data/partSchema';
import { DataError } from '../data/errors';

/**
 * The core column of a blueprint in stack order, top first: the root and
 * everything stacked on its top and bottom nodes, but nothing on side nodes.
 * For a vessel with no side parts this is every part.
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
  readonly stage?: number;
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
      ...(entry.stage !== undefined ? { stage: entry.stage } : {}),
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
    if (params.crossfeed !== undefined && !def.radialDecoupler) {
      issues.push(`${where}.params.crossfeed: only radial decouplers have crossfeed, and "${def.name}" is not one`);
    }
    if (part.stage !== undefined && !isStageable(def)) {
      issues.push(`${where}.stage: "${def.name}" is not fired by the stage key, so it has no stage`);
    }

    const link = part.attachedTo;
    if (!link) {
      if (def.sideMount) issues.push(`${where}.attachedTo: a side part cannot be the root of a design`);
      return;
    }
    const parent = byId.get(link.instanceId);
    const parentDef = parent ? catalog.parts[parent.partId] : undefined;
    if (!parent || !parentDef) return;
    const onSide = link.node === 'left' || link.node === 'right';

    if (def.sideMount) {
      // A side part sits on a side node of a tank or capsule, at a height within it.
      if (!onSide || !hasSideNodes(parentDef)) {
        issues.push(`${where}.attachedTo: a side part goes on the left or right of a tank or capsule`);
      } else if (link.alongM === undefined) {
        issues.push(`${where}.attachedTo.alongM: a side part needs its height along "${parent.id}"`);
      } else {
        const parentHeightM = parentDef.tank ? (parent.params?.lengthM ?? parentDef.heightM) : parentDef.heightM;
        if (link.alongM > parentHeightM) {
          issues.push(`${where}.attachedTo.alongM: must be within "${parent.id}" (0 to ${parentHeightM} m, got ${link.alongM})`);
        }
      }
      return;
    }

    if (link.alongM !== undefined) issues.push(`${where}.attachedTo.alongM: only side parts on a tank or capsule have a height`);
    if (onSide) {
      // A main part on a side node hangs from a radial decoupler's outer face, facing the way the decoupler does.
      if (!parentDef.radialDecoupler) {
        issues.push(`${where}.attachedTo: only a radial decoupler holds a part on its side`);
      } else if (parent.attachedTo?.node !== link.node) {
        issues.push(`${where}.attachedTo: "${parent.id}" faces ${parent.attachedTo?.node ?? 'nowhere'}, so its outer node is ${parent.attachedTo?.node ?? 'none'}`);
      }
      return;
    }
    if (parentDef.sideMount) {
      issues.push(`${where}.attachedTo: nothing stacks on the ${link.node} of side part "${parent.id}"`);
      return;
    }
    // A part hanging below its parent is joined by its own top, so anything
    // attached to it must go on its bottom, and the reverse above the root.
    // A part held on its side (by a radial decoupler) takes parts on both ends.
    const parentLink = parent.attachedTo;
    if (parentLink && (parentLink.node === 'top' || parentLink.node === 'bottom') && parentLink.node !== link.node) {
      issues.push(`${where}.attachedTo: the ${link.node} node of "${parent.id}" is where it joins "${parentLink.instanceId}"`);
    }
  });

  return issues;
}

/**
 * Every part the stage key fires has a stage number, or none has. A flying
 * vessel always has them (spawning gives them; see `autoStage`).
 */
export function stagingIssues(blueprint: Blueprint, catalog: Catalog): string[] {
  const stageable = blueprint.parts.filter((part) => {
    const def = catalog.parts[part.partId];
    return def !== undefined && isStageable(def);
  });
  const missing = stageable.filter((part) => part.stage === undefined);
  return missing.length === 0 ? [] : [`stage: ${missing.map((part) => `"${part.id}"`).join(', ')} has no stage number`];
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
