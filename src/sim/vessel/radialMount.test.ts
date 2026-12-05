import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { isStageable } from '../data/partSchema';
import { testCatalog } from '../testing/catalog';
import { assemble } from './assemble';
import { defaultParams, setCrossfeed } from './builder';
import { designIssues } from './blueprint';
import { fireableEngines } from './feed';
import { mergePiece, newPiece, turned } from './freeBuilder';
import { autoStage } from './staging';

/** The Radial Mount (2026-12-04): holds a part out from a side, upright or lying, and never separates. */
describe('the radial mount', () => {
  const catalog = testCatalog();
  const mount = catalog.parts['radial-mount']!;
  const capsule = catalog.parts['capsule']!;
  const TANK = { diameterM: 1, lengthM: 2 };
  const piece = (partId: string, params?: Record<string, number>, turns = 0) => {
    let p = newPiece(catalog, partId, params ?? defaultParams(catalog, partId));
    for (let i = 0; i < turns; i += 1) p = turned(p);
    return p;
  };
  const put = (rocket: Blueprint, p: Blueprint, x: number, y: number): Blueprint => {
    const merged = mergePiece(rocket, p, catalog, x, y);
    if (!merged.ok) throw new Error(merged.reason);
    return merged.rocket;
  };
  // Capsule, a tank under it and an engine under that; a mount on the tank's right holds a tank lying on its side.
  const tankY = -(capsule.heightM / 2 + TANK.lengthM / 2);
  let rocket: Blueprint = { ...piece('capsule'), name: 'Mounted' };
  rocket = put(rocket, piece('tank', TANK), 0, tankY);
  const engine = catalog.parts['engine-a']!;
  rocket = put(rocket, piece('engine-a'), 0, tankY - TANK.lengthM / 2 - engine.heightM / 2);
  rocket = put(rocket, piece('radial-mount'), TANK.diameterM / 2 + mount.diameterM / 2, tankY);
  rocket = put(rocket, piece('tank', TANK, 1), TANK.diameterM / 2 + mount.diameterM + TANK.lengthM / 2, tankY);
  const ids = rocket.parts.map((part) => part.id);

  it('holds a lying tank on a vertical one, with no issues', () => {
    expect(designIssues(rocket, catalog)).toEqual([]);
    const lying = rocket.parts[ids.length - 1]!;
    expect(lying.attachedTo!.instanceId).toBe('radial-mount-1');
    expect(assemble(rocket, catalog).allParts.find((part) => part.instanceId === lying.id)!.turns).toBe(1);
  });

  it('is never staged and is not a booster', () => {
    expect(isStageable(mount)).toBe(false);
    expect(autoStage(rocket, catalog).parts.find((part) => part.id === 'radial-mount-1')!.stage).toBeUndefined();
  });

  it('lets fuel through by default, so the core engine draws on the mounted tank; crossfeed can be turned off', () => {
    const reach = (design: Blueprint) => fireableEngines(assemble(design, catalog)).find((e) => e.part.instanceId === 'engine-a-1')!.reach.map((tank) => tank.instanceId);
    expect(reach(rocket)).toContain('tank-2');
    expect(reach(setCrossfeed(rocket, catalog, 'radial-mount-1', false))).not.toContain('tank-2');
  });
});
