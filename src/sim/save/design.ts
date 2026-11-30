import { z } from 'zod';
import { upgradeBlueprint, type Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { DataError, parseData } from '../data/errors';
import { parseDesign } from '../vessel/blueprint';

/**
 * The design file format: a rocket design as it is stored in the library and
 * exported to a file. Version 1 wraps a format 1 blueprint; version 2 wraps a
 * format 2 blueprint (side nodes, mirror twins, stage numbers). A later format
 * bumps the version and adds a step to `MIGRATIONS`.
 */
export const DESIGN_FORMAT_VERSION = 5;
const DESIGN_KIND = 'delta-horizon-design';

export interface DesignFile {
  readonly kind: typeof DESIGN_KIND;
  readonly formatVersion: number;
  readonly blueprint: Blueprint;
}

const EnvelopeSchema = z.looseObject({
  kind: z.literal(DESIGN_KIND, { error: 'this is not a Delta Horizon design' }),
  formatVersion: z.number().int().positive(),
});

/** Each entry upgrades a file from the version of its key to the next one. */
const MIGRATIONS: Readonly<Record<number, (file: Record<string, unknown>) => Record<string, unknown>>> = {
  // A format 1 blueprint is a valid format 2 one: only its version changes. Stage numbers stay optional in designs.
  1: (file) => {
    const blueprint = file['blueprint'];
    return {
      ...file,
      formatVersion: 2,
      blueprint:
        typeof blueprint === 'object' && blueprint !== null && !Array.isArray(blueprint)
          ? { ...blueprint, formatVersion: 2 }
          : blueprint,
    };
  },
  // A format 2 blueprint is a valid format 3 one: only its version changes (Milestone 5b).
  2: (file) => ({ ...file, formatVersion: 3, blueprint: upgradeBlueprint(file['blueprint']) }),
  // A format 3 blueprint is a valid format 4 one: only its version changes; the places are written on loading, where the catalog is (Milestone SFS).
  3: (file) => ({ ...file, formatVersion: 4, blueprint: upgradeBlueprint(file['blueprint']) }),
  // Format 5 (2026-11-30): every length in the blueprint is 0.8 of what it was, which `upgradeBlueprint` does by the blueprint's own version.
  4: (file) => ({ ...file, formatVersion: 5, blueprint: upgradeBlueprint(file['blueprint']) }),
};

export const serializeDesign = (blueprint: Blueprint): DesignFile => ({
  kind: DESIGN_KIND,
  formatVersion: DESIGN_FORMAT_VERSION,
  blueprint,
});

/**
 * Reads a stored or imported design: checks the envelope, upgrades older
 * versions, then validates the blueprint against the catalog. Throws a
 * DataError naming `source` if anything is wrong.
 */
export function deserializeDesign(raw: unknown, catalog: Catalog, source: string, piece = false): Blueprint {
  return parseDesign(migratedBlueprint(raw, source), catalog, source, piece);
}

/** The envelope checked and the file upgraded to the current version; the blueprint inside is returned unvalidated. */
export function migratedBlueprint(raw: unknown, source: string): unknown {
  const envelope = parseData(EnvelopeSchema, raw, source);
  if (envelope.formatVersion > DESIGN_FORMAT_VERSION) {
    throw new DataError(source, [
      `it was saved by a newer version of the game (design format ${envelope.formatVersion}; this version reads up to ${DESIGN_FORMAT_VERSION})`,
    ]);
  }
  let file: Record<string, unknown> = envelope;
  for (let version = envelope.formatVersion; version < DESIGN_FORMAT_VERSION; version += 1) {
    const migrate = MIGRATIONS[version];
    if (!migrate) throw new DataError(source, [`design format ${version} can no longer be read`]);
    file = migrate(file);
  }
  return file['blueprint'];
}
