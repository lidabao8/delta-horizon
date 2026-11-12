import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadCatalog, type Catalog, type RawCatalog } from '../data/catalog';

/**
 * Test support only. Reads the real data files from disk so tests exercise
 * the same numbers the game ships with. Sim code must never import this.
 */

const DATA_DIR = fileURLToPath(new URL('../../../data/', import.meta.url));

function readJson(name: string): unknown {
  return JSON.parse(readFileSync(DATA_DIR + name, 'utf8'));
}

/** A fresh copy of the raw data files, safe for a test to modify. */
export function readRawCatalog(): { parts: any; bodies: any; tuning: any } {
  return {
    parts: readJson('parts.json'),
    bodies: readJson('bodies.json'),
    tuning: readJson('tuning.json'),
  } satisfies RawCatalog;
}

let cached: Catalog | undefined;

/** The validated catalog built from the real data files. */
export function testCatalog(): Catalog {
  cached ??= loadCatalog(readRawCatalog());
  return cached;
}
