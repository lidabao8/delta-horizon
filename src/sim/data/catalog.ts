import { BodiesFileSchema, type BodyDef } from './bodySchema';
import { parseData } from './errors';
import { PartsFileSchema, type PartDef } from './partSchema';
import { TuningSchema, type Tuning } from './tuningSchema';

/** The raw contents of the data files, as parsed JSON. The app reads the files; the sim never does. */
export interface RawCatalog {
  readonly parts: unknown;
  readonly bodies: unknown;
  readonly tuning: unknown;
}

/** Every piece of validated game data. Read-only: the sim receives it as an argument. */
export interface Catalog {
  readonly parts: Readonly<Record<string, PartDef>>;
  /** Parts in file order, for the builder's palette. */
  readonly partList: readonly PartDef[];
  readonly bodies: Readonly<Record<string, BodyDef>>;
  /** Bodies ordered so that every parent comes before its children. */
  readonly bodyList: readonly BodyDef[];
  readonly rootBodyId: string;
  readonly tuning: Tuning;
}

/** Validates the three data files and builds the catalog, or throws a DataError. */
export function loadCatalog(raw: RawCatalog): Catalog {
  const partList = parseData(PartsFileSchema, raw.parts, 'data/parts.json').parts;
  const bodies = parseData(BodiesFileSchema, raw.bodies, 'data/bodies.json').bodies;
  const tuning = parseData(TuningSchema, raw.tuning, 'data/tuning.json');

  const bodyList = parentsFirst(bodies);
  const root = bodyList[0]!;

  return {
    parts: Object.fromEntries(partList.map((part) => [part.id, part])),
    partList,
    bodies: Object.fromEntries(bodyList.map((body) => [body.id, body])),
    bodyList,
    rootBodyId: root.id,
    tuning,
  };
}

function parentsFirst(bodies: readonly BodyDef[]): BodyDef[] {
  const ordered: BodyDef[] = [];
  const placed = new Set<string>();
  // The schema guarantees one root and no loops, so this always finishes.
  while (ordered.length < bodies.length) {
    for (const body of bodies) {
      if (placed.has(body.id)) continue;
      if (body.parent === null || placed.has(body.parent)) {
        ordered.push(body);
        placed.add(body.id);
      }
    }
  }
  return ordered;
}
