import { buildBodySystem } from '../bodies/system';
import type { Catalog } from '../data/catalog';
import { deltaVBudget } from '../vessel/budget';
import { BAND_WORDS, experimentDefs, scienceList, subjectValues, transmitShare } from './experiments';

/**
 * Science balance as spreadsheets (CSV), for checking Science-mode balance outside the game (2026-12-03, `npm run science-table`).
 * Every number comes from the same functions the game pays with, so a spreadsheet reads the game as it is. Pure: the script that
 * writes the files lives in `scripts/science-table.mjs`.
 */

const cell = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) return '';
  const text = typeof value === 'number' ? String(Math.round(value * 100) / 100) : value;
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const csv = (header: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string =>
  [header, ...rows].map((row) => row.map(cell).join(',')).join('\n') + '\n';

/** One row per subject: experiment × body × situation (× biome). Values are unscaled (the game's reward slider multiplies them). */
export function subjectsCsv(catalog: Catalog): string {
  const partsByExperiment = new Map<string, string[]>();
  for (const part of catalog.partList) {
    if (!part.instrument || part.retired) continue;
    const list = partsByExperiment.get(part.instrument.id) ?? [];
    list.push(part.name);
    partsByExperiment.set(part.instrument.id, list);
  }
  const nodeOf = (partName: string): string => {
    const part = catalog.partList.find((candidate) => candidate.name === partName);
    return part ? (catalog.tech.find((node) => node.unlocks.parts?.includes(part.id))?.name ?? '') : '';
  };
  const rows = scienceList({ scienceCollected: {} }, catalog).map((row) => {
    const { cap, base } = subjectValues(row.key, catalog);
    const share = transmitShare(row.key, catalog);
    const parts = partsByExperiment.get(row.experimentId) ?? [];
    const [band = '', region = ''] = row.where.split(', ');
    return [
      row.key,
      row.experiment,
      catalog.bodies[row.bodyId]?.name ?? row.bodyId,
      band,
      region,
      base,
      cap,
      base * share,
      share,
      parts.join(' / '),
      [...new Set(parts.map(nodeOf))].join(' / '),
    ];
  });
  return csv(
    ['subject_key', 'experiment', 'body', 'situation', 'biome', 'first_result_brought_home', 'cap_total', 'first_result_sent', 'transmit_share', 'parts', 'tech_node'],
    rows,
  );
}

/** One row per experiment: its base, cap, transmit share, where it works and what carries it. */
export function experimentsCsv(catalog: Catalog): string {
  const rows = [...experimentDefs(catalog).values()].map((experiment) => {
    const parts = catalog.partList.filter((part) => part.instrument?.id === experiment.id && !part.retired);
    return [
      experiment.id,
      experiment.name,
      experiment.base,
      experiment.cap,
      experiment.transmit,
      experiment.bands.map((band) => BAND_WORDS[band] ?? band).join(' / '),
      experiment.biomeBands.map((band) => BAND_WORDS[band] ?? band).join(' / '),
      experiment.needsAir ? 'yes' : 'no',
      parts.map((part) => part.name).join(' / '),
      parts.map((part) => part.dryMassKg).join(' / '),
    ];
  });
  return csv(['experiment_id', 'experiment', 'base', 'cap', 'transmit_share', 'situations', 'biome_situations', 'needs_air', 'parts', 'part_mass_kg'], rows);
}

/** One row per tech node: price, requirements and what it unlocks. */
export function techCsv(catalog: Catalog): string {
  const name = (id: string): string => catalog.tech.find((node) => node.id === id)?.name ?? id;
  const partName = (id: string): string => catalog.parts[id]?.name ?? id;
  const rows = catalog.tech.map((node) => {
    const { parts = [], ...other } = node.unlocks;
    return [
      node.id,
      node.name,
      node.costScience,
      node.requires.map(name).join(' / '),
      [...(node.requiresMilestones ?? []), ...(node.requiresAnyMilestone ? [`any of ${node.requiresAnyMilestone.join(' or ')}`] : [])].join(' / '),
      parts.map(partName).join(' / '),
      Object.keys(other).length > 0 ? JSON.stringify(other) : '',
    ];
  });
  return csv(['node_id', 'node', 'cost_science', 'requires_nodes', 'requires_milestones', 'unlocks_parts', 'unlocks_other'], rows);
}

/**
 * One row per body: its science multipliers by situation and, where the game's Δv map has them, the Δv from Cradle's pad to orbit
 * and to land there (Hohmann transfers, no steering losses beyond the ascent's). Blank where the Δv map has no leg.
 */
export function bodiesCsv(catalog: Catalog): string {
  const legs = deltaVBudget(buildBodySystem(catalog.bodyList));
  const total = (id: string): number | null => legs.find((leg) => leg.id === id)?.cumulativeMS ?? null;
  const dv: Record<string, { orbit: number | null; land: number | null }> = {
    cradle: { orbit: total('cradleOrbit'), land: 0 },
    lumen: { orbit: total('lumenOrbit'), land: total('lumenLanding') },
  };
  for (const planet of ['ember', 'vesper', 'rust']) dv[planet] = { orbit: total(`${planet}Orbit`), land: total(`${planet}Landing`) };
  const rows = Object.entries(catalog.career.science.bodies).map(([bodyId, science]) => [
    bodyId,
    catalog.bodies[bodyId]?.name ?? bodyId,
    catalog.bodies[bodyId]?.parent ?? '',
    science.situations.landed,
    science.situations.lowAir,
    science.situations.highAir,
    science.situations.lowSpace,
    science.situations.highSpace,
    (science.regions ?? []).map((region) => region.name).join(' / '),
    dv[bodyId]?.orbit,
    dv[bodyId]?.land,
  ]);
  return csv(
    ['body_id', 'body', 'orbits', 'mult_landed', 'mult_flying_low', 'mult_flying_high', 'mult_space_low', 'mult_space_high', 'biomes', 'dv_pad_to_orbit_ms', 'dv_pad_to_landed_ms'],
    rows,
  );
}

/** Every file, by name. */
export function scienceTables(catalog: Catalog): Record<string, string> {
  return {
    'subjects.csv': subjectsCsv(catalog),
    'experiments.csv': experimentsCsv(catalog),
    'tech.csv': techCsv(catalog),
    'bodies.csv': bodiesCsv(catalog),
  };
}
