import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Blueprint } from '../data/blueprintSchema';
import { loadCatalog, type Catalog, type RawCatalog } from '../data/catalog';
import { parseDesign } from '../vessel/blueprint';

/**
 * Test support only. Reads the real data files from disk so tests exercise
 * the same numbers the game ships with. Sim code must never import this.
 */

const DATA_DIR = fileURLToPath(new URL('../../../data/', import.meta.url));

function readJson(name: string): unknown {
  return JSON.parse(readFileSync(DATA_DIR + name, 'utf8'));
}

/** A fresh copy of the raw data files, safe for a test to modify. */
export function readRawCatalog(): { parts: any; bodies: any; tuning: any; career: any; tech: any } {
  return {
    parts: readJson('parts.json'),
    bodies: readJson('bodies.json'),
    tuning: readJson('tuning.json'),
    career: readJson('career.json'),
    tech: readJson('tech.json'),
  } satisfies RawCatalog;
}

let cached: Catalog | undefined;

/** The validated catalog built from the real data files. */
export function testCatalog(): Catalog {
  cached ??= loadCatalog(readRawCatalog());
  return cached;
}

/** A fresh copy of the raw starter rocket file. */
export const readRawStarterRocket = (): any => readJson('starter-rocket.json');

let cachedStarter: Blueprint | undefined;

/** The starter rocket from the real data file, validated against the real catalog. */
export function starterRocket(): Blueprint {
  cachedStarter ??= parseDesign(readRawStarterRocket(), testCatalog(), 'data/starter-rocket.json');
  return cachedStarter;
}
