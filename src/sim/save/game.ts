import { z } from 'zod';
import type { Catalog } from '../data/catalog';
import { DataError, parseData } from '../data/errors';
import { MILESTONE_IDS } from '../data/careerSchema';
import { BLUEPRINT_FORMAT_VERSION, BlueprintSchema } from '../data/blueprintSchema';
import { stackIssues, stagingIssues } from '../vessel/blueprint';
import { activeEngine, autoStage } from '../vessel/staging';
import { assemble } from '../vessel/assemble';
import type { WorldState } from '../world/state';
import { warpLevels } from '../world/warp';
import { WorldSchema } from './worldSchema';

/**
 * The save format: the whole world, plus the two earlier worlds the revert
 * buttons go back to. Every change to what is saved bumps the version and
 * adds a step to `MIGRATIONS`, with a fixture of the old version kept in
 * `fixtures/` so that it goes on loading.
 */
export const SAVE_FORMAT_VERSION = 6;
const SAVE_KIND = 'delta-horizon-save';

/** What a save holds besides its envelope. */
export interface SaveContents {
  readonly world: WorldState;
  /** The world "revert to launch" restores, if a flight is in progress. */
  readonly revertToLaunch: WorldState | null;
  /** The world "revert to builder" restores, if the flight was launched from the builder. */
  readonly revertToBuilder: WorldState | null;
}

export interface SaveFile extends SaveContents {
  readonly kind: typeof SAVE_KIND;
  readonly formatVersion: number;
}

const EnvelopeSchema = z.looseObject({
  kind: z.literal(SAVE_KIND, { error: 'this is not a Delta Horizon save' }),
  formatVersion: z.number().int().positive(),
});

const ContentsSchema = z.strictObject({
  kind: z.literal(SAVE_KIND),
  formatVersion: z.literal(SAVE_FORMAT_VERSION),
  world: WorldSchema,
  revertToLaunch: WorldSchema.nullable(),
  revertToBuilder: WorldSchema.nullable(),
});

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Applies `change` to each world in a save: the current one and the two revert points. */
const eachWorld = (file: Raw, change: (world: Raw) => Raw): Raw => ({
  ...file,
  world: isRecord(file['world']) ? change(file['world']) : file['world'],
  revertToLaunch: isRecord(file['revertToLaunch']) ? change(file['revertToLaunch']) : (file['revertToLaunch'] ?? null),
  revertToBuilder: isRecord(file['revertToBuilder']) ? change(file['revertToBuilder']) : (file['revertToBuilder'] ?? null),
});

/**
 * Version 6 (Milestone 3) stores staging on the parts. Each vessel's
 * blueprint becomes format 2 and gets the automatic stage numbers of what is
 * left of it; `engineIgnited` becomes `nextStage`: past the stage of the
 * engine at the bottom if it was lit, and past the parachutes' stage if they
 * are no longer stowed. Debris gets 0. Legs are out. A blueprint that cannot
 * be read is left alone, so the full validation afterwards reports it.
 */
function migrateVesselTo6(vessel: Raw, catalog: Catalog): Raw {
  const { engineIgnited, ...rest } = vessel;
  const base: Raw = { ...rest, nextStage: 0, legs: { deployed: true, changedAtS: null } };
  if (!isRecord(vessel['blueprint'])) return base;
  const parsed = BlueprintSchema.safeParse({ ...vessel['blueprint'], formatVersion: BLUEPRINT_FORMAT_VERSION });
  if (!parsed.success || stackIssues(parsed.data, catalog).length > 0) {
    return { ...base, blueprint: { ...vessel['blueprint'], formatVersion: BLUEPRINT_FORMAT_VERSION } };
  }
  const blueprint = autoStage(parsed.data, catalog);
  if (vessel['isDebris'] === true) return { ...base, blueprint };
  const stageOf = (id: string) => blueprint.parts.find((part) => part.id === id)?.stage ?? -1;
  let nextStage = 0;
  const engine = activeEngine(assemble(blueprint, catalog));
  if (engineIgnited === true && engine) nextStage = stageOf(engine.instanceId) + 1;
  const parachute = vessel['parachute'];
  if (isRecord(parachute) && parachute['status'] !== 'stowed') {
    for (const part of blueprint.parts) {
      if (catalog.parts[part.partId]?.parachute) nextStage = Math.max(nextStage, stageOf(part.id) + 1);
    }
  }
  return { ...base, blueprint, nextStage };
}

/** Each entry upgrades a save from the version of its key to the next one. */
const MIGRATIONS: Readonly<Record<number, (file: Raw, catalog: Catalog) => Raw>> = {
  // Version 1 had no record of first landings, no maneuver nodes, and held only the current world.
  1: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      landedOn: world['landedOn'] ?? [],
      vessels: Array.isArray(world['vessels'])
        ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? { ...vessel, node: vessel['node'] ?? null } : vessel))
        : world['vessels'],
    })),
  // Version 3 added the armed parachute. Nothing in a version 2 save needs to change.
  2: (file) => file,
  // Version 4 added careers: games saved before it are Sandbox games, and no vessel carries science yet.
  3: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      career: world['career'] ?? null,
      vessels: Array.isArray(world['vessels'])
        ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? { ...vessel, records: vessel['records'] ?? [] } : vessel))
        : world['vessels'],
    })),
  // Version 5 records how much of each vessel's launch was paid from the career's own funds; before it, all of it was.
  4: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      vessels: Array.isArray(world['vessels'])
        ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? { ...vessel, fundedShare: vessel['fundedShare'] ?? 1 } : vessel))
        : world['vessels'],
    })),
  5: (file, catalog) =>
    eachWorld(file, (world) => ({
      ...world,
      vessels: Array.isArray(world['vessels'])
        ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? migrateVesselTo6(vessel, catalog) : vessel))
        : world['vessels'],
    })),
};

export const serializeSave = (contents: SaveContents): SaveFile => ({
  kind: SAVE_KIND,
  formatVersion: SAVE_FORMAT_VERSION,
  world: contents.world,
  revertToLaunch: contents.revertToLaunch,
  revertToBuilder: contents.revertToBuilder,
});

/** Checks a world against the catalog: every body and part it names must exist. */
function worldIssues(world: WorldState, label: string, catalog: Catalog): string[] {
  const issues: string[] = [];
  world.vessels.forEach((vessel, index) => {
    const where = `${label}.vessels[${index}] (${vessel.name})`;
    if (!catalog.bodies[vessel.bodyId]) issues.push(`${where}.bodyId: unknown body "${vessel.bodyId}"`);
    for (const issue of [...stackIssues(vessel.blueprint, catalog), ...stagingIssues(vessel.blueprint, catalog)]) {
      issues.push(`${where}.blueprint.${issue}`);
    }
  });
  for (const bodyId of world.landedOn) {
    if (!catalog.bodies[bodyId]) issues.push(`${label}.landedOn: unknown body "${bodyId}"`);
  }
  const career = world.career;
  if (career) {
    for (const id of career.researched) {
      if (!catalog.tech.some((node) => node.id === id)) issues.push(`${label}.career.researched: unknown research "${id}"`);
    }
    for (const id of career.milestones) {
      if (!(MILESTONE_IDS as readonly string[]).includes(id)) issues.push(`${label}.career.milestones: unknown milestone "${id}"`);
    }
    if (career.launchpadLevel >= catalog.career.launchpad.length) {
      issues.push(`${label}.career.launchpadLevel: there is no launchpad level ${career.launchpadLevel}`);
    }
  }
  if (world.warpIndex >= warpLevels(catalog.tuning).length) {
    issues.push(`${label}.warpIndex: there is no warp level ${world.warpIndex}`);
  }
  return issues;
}

/**
 * Reads a save: checks the envelope, upgrades older versions step by step,
 * validates the result in full, and checks it against the catalog. Throws a
 * DataError naming `source` if anything is wrong; nothing is half-loaded.
 */
export function deserializeSave(raw: unknown, catalog: Catalog, source: string): SaveContents {
  const envelope = parseData(EnvelopeSchema, raw, source);
  if (envelope.formatVersion > SAVE_FORMAT_VERSION) {
    throw new DataError(source, [
      `it was saved by a newer version of the game (save format ${envelope.formatVersion}; this version reads up to ${SAVE_FORMAT_VERSION})`,
    ]);
  }
  let file: Raw = envelope;
  for (let version = envelope.formatVersion; version < SAVE_FORMAT_VERSION; version += 1) {
    const migrate = MIGRATIONS[version];
    if (!migrate) throw new DataError(source, [`save format ${version} can no longer be read`]);
    file = { ...migrate(file, catalog), formatVersion: version + 1 };
  }

  const parsed = parseData(ContentsSchema, file, source);
  const contents: SaveContents = {
    world: parsed.world,
    revertToLaunch: parsed.revertToLaunch,
    revertToBuilder: parsed.revertToBuilder,
  };
  const issues = [
    ...worldIssues(contents.world, 'world', catalog),
    ...(contents.revertToLaunch ? worldIssues(contents.revertToLaunch, 'revertToLaunch', catalog) : []),
    ...(contents.revertToBuilder ? worldIssues(contents.revertToBuilder, 'revertToBuilder', catalog) : []),
  ];
  if (issues.length > 0) throw new DataError(source, issues);
  return contents;
}
