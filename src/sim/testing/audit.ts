import type { Catalog } from '../data/catalog';
import type { MilestoneId } from '../data/careerSchema';
import { parseExperimentKey, scienceList } from '../career/experiments';
import { situationValue } from '../career/science';

/**
 * Test support for the Milestone 18 balance audit: sums over the catalog that several audit tests share.
 * Static figures only (no flying): what can be earned and what it costs.
 */

/** A node, every node it needs, and their total cost in science. */
export function costWithPrerequisites(catalog: Catalog, ...nodeIds: string[]): number {
  return nodesWithPrerequisites(catalog, ...nodeIds).reduce((sum, id) => sum + catalog.tech.find((node) => node.id === id)!.costScience, 0);
}

export function nodesWithPrerequisites(catalog: Catalog, ...nodeIds: string[]): string[] {
  const seen = new Set<string>();
  const visit = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const required of catalog.tech.find((node) => node.id === id)!.requires) visit(required);
  };
  for (const id of nodeIds) visit(id);
  return [...seen];
}

/** Every instrument result in the game, with its body and instrument. */
export function instrumentRows(catalog: Catalog, homeBodyId: string): { bodyId: string; partId: string; band: string; worth: number }[] {
  return scienceList({ experiments: [], experimentsReturned: [] }, catalog, homeBodyId).map((row) => {
    const { bodyId, partId, band } = parseExperimentKey(row.key);
    return { bodyId, partId, band, worth: row.worth };
  });
}

/** The capsule's situation science of one body: every band (landed only away from home). */
export function situationScience(catalog: Catalog, bodyId: string, homeBodyId: string): number {
  return Object.keys(catalog.career.science.bands)
    .filter((band) => !(band === 'landed' && bodyId === homeBodyId))
    .reduce((sum, band) => sum + situationValue(`${bodyId}:${band}`, catalog), 0);
}

export const milestoneScience = (catalog: Catalog, ids: readonly MilestoneId[]): number => ids.reduce((sum, id) => sum + catalog.career.milestones[id].science, 0);
export const milestoneFunds = (catalog: Catalog, ids: readonly MilestoneId[]): number => ids.reduce((sum, id) => sum + catalog.career.milestones[id].funds, 0);

/** The nodes open (requirements and milestone gates met) once `milestones` are reached, assuming every cheaper prerequisite is bought. */
export function nodesOpenAfter(catalog: Catalog, milestones: readonly string[]): string[] {
  const open = new Set<string>();
  for (const node of catalog.tech) {
    const gatesMet = (node.requiresMilestones ?? []).every((id) => milestones.includes(id));
    if (gatesMet && node.requires.every((id) => open.has(id))) open.add(node.id);
  }
  return [...open];
}
