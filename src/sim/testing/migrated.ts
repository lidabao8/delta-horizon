import { expect } from 'vitest';
import { BLUEPRINT_FORMAT_VERSION, type Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { stackPlaces } from '../vessel/placement';

/**
 * Test support only. Checks that `loaded` is the old blueprint `raw` (format 1 to 4) as format 5 made it: the same parts,
 * links and parameters, every explicit size (`diameterM`, `lengthM`) and `alongM`/`acrossM` 0.8 times the old one (the
 * 2026-11-30 scale), and every part at the place the stacking rules give it.
 */
export function expectScaledFromOld(raw: { parts: readonly any[] }, loaded: Blueprint, catalog: Catalog): void {
  expect(loaded.formatVersion).toBe(BLUEPRINT_FORMAT_VERSION);
  expect(loaded.parts.map((part) => part.id)).toEqual(raw.parts.map((part) => part.id));
  const scaled = (value: unknown): unknown => (typeof value === 'number' ? value * 0.8 : value);
  loaded.parts.forEach((part, index) => {
    const old = raw.parts[index]!;
    expect(part.partId).toBe(old.partId);
    const params = old.params ? { ...old.params } : undefined;
    if (params && 'diameterM' in params) params.diameterM = scaled(params.diameterM);
    if (params && 'lengthM' in params) params.lengthM = scaled(params.lengthM);
    expect(part.params).toEqual(params);
    const link = old.attachedTo ? { ...old.attachedTo } : null;
    if (link && 'alongM' in link) link.alongM = scaled(link.alongM);
    if (link && 'acrossM' in link) link.acrossM = scaled(link.acrossM);
    expect(part.attachedTo).toEqual(link);
  });
  const places = stackPlaces({ ...loaded, parts: loaded.parts.map(({ place: _p, ...part }) => part) }, catalog);
  for (const part of loaded.parts) expect(part.place).toEqual(places.get(part.id));
}
