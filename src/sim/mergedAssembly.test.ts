import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Milestone 7b: a flying vessel's parts are those of its merged vessel (its
 * own and its docked partners'), so code outside the vessel module reads them
 * through `vesselAssembly`, never `assemble(vessel.blueprint, …)`. This test
 * finds every `assemble(` call in the world, career, app and render code and
 * fails for one not on the list below: places that assemble a design (the
 * builder, launch costs, spawning, scenarios), or that B2b and the drawing
 * step still move over.
 */

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Files allowed to call `assemble(`, and how many times. Each is a design, not a flying vessel, or noted. */
const ALLOWED: Readonly<Record<string, number>> = {
  'sim/world/spawn.ts': 2, // a new vessel from its design
  'sim/world/scenarios.ts': 1, // a design's first stage, for a developer scenario
  'sim/world/separation.ts': 3, // B2b: separation of a merged vessel
  'sim/world/commands.ts': 1, // B2b: the stage key's look at the kept half
  'sim/career/costs.ts': 2, // a design's price
  'sim/career/tech.ts': 2, // a design's parts, for research and for the loaned starter's allowances
  'render/builderView/thumbnails.ts': 1, // a single part's picture, a design
  'render/menuScenes/homeScenes.ts': 1, // the menu backdrop's starter rocket, a design
  'render/menuScenes/menuShip.ts': 1, // a menu backdrop ship drawn from its design
  'app/builderScene.ts': 3, // the builder's design (one cached helper)
  'app/game.ts': 1, // the design library's cards (Milestone UX): designs, not flying vessels
  'app/dev/partGallery.ts': 5, // the developer part gallery: single parts and sample designs
  'app/dev/partGallery3d.ts': 3, // the 3D part gallery (3D look plan, L0): single parts and sample designs
};

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'testing' ? [] : sources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('every flying vessel is read through its merged assembly', () => {
  it('calls assemble( only where a design is meant', () => {
    const found: Record<string, number> = {};
    for (const area of ['sim/world', 'sim/career', 'app', 'render', 'ui']) {
      for (const file of sources(join(SRC, area))) {
        const count = (readFileSync(file, 'utf8').match(/\bassemble\(/g) ?? []).length;
        if (count > 0) found[relative(SRC, file).split(sep).join('/')] = count;
      }
    }
    expect(found).toEqual(ALLOWED);
  });
});
