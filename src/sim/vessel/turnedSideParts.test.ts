import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { testCatalog } from '../testing/catalog';
import { assemble } from './assemble';
import { defaultParams } from './builder';
import { designIssues } from './blueprint';
import { dragProfile } from './drag';
import { mergePiece, newPiece, turned } from './freeBuilder';

/** Side parts turn a quarter either way (2026-12-04), joining by their turned faces; legs, clamps and side ports stay upright. */
describe('turned side parts', () => {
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
  // Capsule over a tank; a mount on the tank's right holds a lying tank; a mount turned a quarter on top of the lying tank
  // holds an upright tank above it.
  const tankY = -(capsule.heightM / 2 + TANK.lengthM / 2);
  const lyingX = TANK.diameterM / 2 + mount.diameterM + TANK.lengthM / 2;
  let rocket: Blueprint = { ...piece('capsule'), name: 'Turned' };
  rocket = put(rocket, piece('tank', TANK), 0, tankY);
  rocket = put(rocket, piece('radial-mount'), TANK.diameterM / 2 + mount.diameterM / 2, tankY);
  rocket = put(rocket, piece('tank', TANK, 1), lyingX, tankY);
  const lyingTop = tankY + TANK.diameterM / 2;
  rocket = put(rocket, piece('radial-mount', undefined, 1), lyingX, lyingTop + mount.diameterM / 2);
  rocket = put(rocket, piece('tank', TANK), lyingX, lyingTop + mount.diameterM + TANK.lengthM / 2);

  it('joins a turned mount by its turned face and holds a part above a lying tank', () => {
    expect(designIssues(rocket, catalog)).toEqual([]);
    const turnedMount = rocket.parts.find((part) => part.id === 'radial-mount-2')!;
    expect(turnedMount.place!.rot).toBe(1);
    expect(turnedMount.attachedTo!.instanceId).toBe('tank-2');
    expect(rocket.parts.find((part) => part.id === 'tank-3')!.attachedTo!.instanceId).toBe('radial-mount-2');
    const assembly = assemble(rocket, catalog);
    // Still a side part (not a column of its own), turned a quarter.
    expect(assembly.sideParts.find((part) => part.instanceId === 'radial-mount-2')!.turns).toBe(1);
    expect(assembly.allParts.find((part) => part.instanceId === 'tank-3')!.turns).toBeUndefined();
  });

  it('shows its whole side to air along the axis, as a lying tank does', () => {
    const lyingTanksOnly = 1 * 2;
    expect(dragProfile(assemble(rocket, catalog)).lyingAreaM2).toBeCloseTo(lyingTanksOnly + mount.diameterM * mount.heightM, 9);
  });

  it('turns clockwise as three counter-clockwise quarters', () => {
    expect(turned(piece('tank', TANK), true)).toEqual(piece('tank', TANK, 3));
  });

  it('keeps landing legs upright', () => {
    const result = mergePiece(rocket, piece('landing-leg', undefined, 1), catalog, -(TANK.diameterM / 2 + 0.3), tankY);
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? '' : result.reason).toContain('stays upright');
  });
});
