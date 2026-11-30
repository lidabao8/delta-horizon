import { z } from 'zod';
import { parseBlueprint, SIZE_SCALE_V5, type Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { DataError, parseData } from '../data/errors';
import { stackIssues } from '../vessel/blueprint';
import { migratedBlueprint, serializeDesign, type DesignFile } from './design';

/**
 * The workbench: what is on the builder's table. The rocket being designed,
 * and any *loose* pieces: sections the player let go away from the rocket,
 * which stay where they were let go (drawn grayed out) and are not part of
 * the rocket. Loose pieces are never saved in a design, a launch or a vessel;
 * only the workbench record keeps them.
 *
 * Version 1 of the record was the design file alone (a bare design). Version 2
 * adds the loose pieces. Reading a version 1 record gives a workbench with
 * none.
 */
export const WORKBENCH_FORMAT_VERSION = 3;
const WORKBENCH_KIND = 'delta-horizon-workbench';

/**
 * A loose piece: a section as a blueprint of its own (one root, whose
 * attachment is null), with the table position of its root part's centre, in
 * builder drawing metres (x across as drawn, y up from the floor). Table
 * positions, not positions relative to the rocket: the rocket grows and
 * slides, and a loose piece stays where it was let go.
 */
export interface LoosePiece {
  readonly blueprint: Blueprint;
  readonly xM: number;
  readonly yM: number;
}

export interface Workbench {
  readonly design: Blueprint;
  readonly loose: readonly LoosePiece[];
  /** Where the whole rocket sits on the table, relative to where it is drawn by default (builder drawing metres). */
  readonly rocket: { readonly xM: number; readonly yM: number };
  /** A table with no rocket on it yet: `design` is only a stand-in that is never drawn, counted or launched. The first part dropped on the grid becomes the rocket. */
  readonly blank?: true;
}

export interface WorkbenchFile {
  readonly kind: typeof WORKBENCH_KIND;
  readonly formatVersion: number;
  readonly design: DesignFile;
  readonly loose: readonly LoosePiece[];
  readonly rocket: { readonly xM: number; readonly yM: number };
  readonly blank?: true;
}

export const emptyWorkbench = (design: Blueprint): Workbench => ({ design, loose: [], rocket: { xM: 0, yM: 0 } });

/** A bare table: nothing but the grid. `standIn` is any valid design (it is hidden until a part is placed). */
export const blankWorkbench = (standIn: Blueprint): Workbench => ({ design: standIn, loose: [], rocket: { xM: 0, yM: 0 }, blank: true });

export function serializeWorkbench(workbench: Workbench): WorkbenchFile {
  return { kind: WORKBENCH_KIND, formatVersion: WORKBENCH_FORMAT_VERSION, design: serializeDesign(workbench.design), loose: workbench.loose, rocket: workbench.rocket, ...(workbench.blank ? { blank: true as const } : {}) };
}

const FileSchema = z.looseObject({
  kind: z.literal(WORKBENCH_KIND),
  formatVersion: z.number().int().positive(),
  design: z.unknown(),
  loose: z.array(z.unknown()),
  rocket: z.object({ xM: z.number().finite(), yM: z.number().finite() }).optional(),
  blank: z.boolean().optional(),
});

/**
 * The rocket on the table, read leniently: the structure and the stacking
 * rules are checked, but not the launch rules (a capsule, no overlaps), so a
 * half-built rocket survives a reload.
 */
function readRocket(raw: unknown, catalog: Catalog, source: string): Blueprint {
  const blueprint = parseBlueprint(migratedBlueprint(raw, source), source);
  const issues = stackIssues(blueprint, catalog);
  if (issues.length > 0) throw new DataError(source, issues);
  return blueprint;
}

/**
 * Reads a stored workbench record. A version 1 record (a bare design file)
 * becomes a workbench with nothing loose. A loose piece that cannot be read is
 * dropped on its own. Throws a DataError naming `source` if the rocket is
 * corrupt or the record was saved by a newer version.
 */
export function deserializeWorkbench(raw: unknown, catalog: Catalog, source: string): Workbench {
  const kind = typeof raw === 'object' && raw !== null ? (raw as { kind?: unknown }).kind : undefined;
  if (kind !== WORKBENCH_KIND) return emptyWorkbench(readRocket(raw, catalog, source));
  const file = parseData(FileSchema, raw, source);
  if (file.formatVersion > WORKBENCH_FORMAT_VERSION) {
    throw new DataError(source, [`it was saved by a newer version of the game (workbench format ${file.formatVersion}; this version reads up to ${WORKBENCH_FORMAT_VERSION})`]);
  }
  const design = readRocket(file.design, catalog, source);
  // Format 3 (2026-11-30): parts are 0.8 of their old size, and so are the table positions that came before it.
  const lengthScale = file.formatVersion < 3 ? SIZE_SCALE_V5 : 1;
  const loose: LoosePiece[] = [];
  for (const entry of file.loose) {
    try {
      const piece = entry as { blueprint?: unknown; xM?: unknown; yM?: unknown };
      if (typeof piece.xM !== 'number' || typeof piece.yM !== 'number' || !Number.isFinite(piece.xM) || !Number.isFinite(piece.yM)) continue;
      const blueprint = parseBlueprint(piece.blueprint, source);
      if (stackIssues(blueprint, catalog).length === 0) loose.push({ blueprint, xM: piece.xM * lengthScale, yM: piece.yM * lengthScale });
    } catch {
      // A piece that cannot be read is left out; the rest of the table stays.
    }
  }
  return { design, loose, rocket: file.rocket ? { xM: file.rocket.xM * lengthScale, yM: file.rocket.yM * lengthScale } : { xM: 0, yM: 0 }, ...(file.blank ? { blank: true as const } : {}) };
}
