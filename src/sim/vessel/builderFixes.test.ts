import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { testCatalog } from '../testing/catalog';
import { defaultParams } from './builder';
import { deletePart, mergePiece, newPiece } from './freeBuilder';
import { assemble } from './assemble';
import { designIssues } from './blueprint';
import { closeChuteGaps } from './placement';
import { shroudsOf } from '../../render/flightView/shrouds';
import { leanOf } from '../../render/flightView/lean';

/** The builder fixes of 2026-12-01: shields under decouplers, parts held by struts, deleting a part, chutes and leaning side parts. */
const catalog = testCatalog();
const piece = (partId: string, params?: Record<string, number>) => newPiece(catalog, partId, params ?? defaultParams(catalog, partId));
function put(rocket: Blueprint, partId: string, x: number, y: number, params?: Record<string, number>): Blueprint {
  const merged = mergePiece(rocket, piece(partId, params), catalog, x, y);
  if (!merged.ok) throw new Error(merged.reason);
  return merged.rocket;
}
const capsule = (): Blueprint => ({ ...piece('capsule'), name: 'Free' });
const TANK = { diameterM: 1, lengthM: 2 };

describe('builder fixes', () => {
  it('a decoupler under a heat shield shrouds the shield', () => {
    let rocket = put(capsule(), 'heat-shield', 0, -0.625);
    rocket = put(rocket, 'decoupler', 0, -0.875);
    rocket = put(rocket, 'tank', 0, -2, TANK);
    const shrouds = shroudsOf(assemble(rocket, catalog), false);
    expect(shrouds).toHaveLength(1);
    expect(shrouds[0]!.heightM).toBeCloseTo(catalog.parts['heat-shield']!.heightM);
  });

  it('a part touching only a strut is part of the rocket and launches', () => {
    let rocket = put(capsule(), 'tank', 0, -1.5, TANK);
    const strut: Blueprint = { formatVersion: 5, name: 'Piece', parts: [{ id: 'strut-1', partId: 'strut', params: { strutDx: -1.4, strutDy: 0 }, attachedTo: null, place: { x: 0, y: 0, rot: 0, flip: false } }] };
    const withStrut = mergePiece(rocket, strut, catalog, -0.6, -1.5);
    if (!withStrut.ok) throw new Error(withStrut.reason);
    rocket = withStrut.rocket;
    const held = mergePiece(rocket, piece('tank', TANK), catalog, -1.75, -1.75);
    expect(held.ok).toBe(true);
    if (held.ok) {
      expect(held.rocket.parts.some((part) => part.id === 'tank-2')).toBe(true);
      expect(designIssues(held.rocket, catalog)).toEqual([]);
    }
  });

  it('parts join a radial decoupler on a tank of any width', () => {
    let rocket = put(capsule(), 'tank', 0, -1.125, { diameterM: 1.25, lengthM: 1.25 });
    rocket = put(rocket, 'radial-decoupler', -(0.625 + 0.125), -1.125);
    const booster = mergePiece(rocket, piece('tank', TANK), catalog, -(0.875 + 0.5), -1.125);
    expect(booster.ok).toBe(true);
  });

  it('deleting a part leaves what hung from it loose', () => {
    let rocket = put(capsule(), 'tank', 0, -1.5, TANK);
    rocket = put(rocket, 'engine-a', 0, -2.5 - catalog.parts['engine-a']!.heightM / 2);
    const result = deletePart(rocket, catalog, 'tank-1')!;
    expect(result.rocket.parts.map((part) => part.id)).toEqual(['capsule-1']);
    expect(result.loose.flatMap((entry) => entry.blueprint.parts.map((part) => part.id))).toEqual(['engine-a-1']);
  });

  it('a chute stored at its old height is moved back flush', () => {
    const rocket = put(capsule(), 'parachute', 0, 0.5 + catalog.parts['parachute']!.heightM / 2);
    const old = { ...rocket, parts: rocket.parts.map((part) => (part.id === 'parachute-1' ? { ...part, place: { ...part.place!, y: part.place!.y + 0.125 } } : part)) };
    const fixed = closeChuteGaps(old, catalog);
    expect(fixed.parts.find((part) => part.id === 'parachute-1')!.place!.y).toBeCloseTo(0.5 + catalog.parts['parachute']!.heightM / 2);
  });

  it('a side part on the capsule leans against its slanted wall; one on a tank does not', () => {
    let rocket = put(capsule(), 'drogue-chute', 0.75, 0.1);
    rocket = put(rocket, 'tank', 0, -1.5, TANK);
    rocket = put(rocket, 'landing-leg', -(0.5 + catalog.parts['landing-leg']!.diameterM / 2), -1.5);
    const assembly = assemble(rocket, catalog);
    const drogue = leanOf(assembly, assembly.allParts.find((part) => part.instanceId === 'drogue-chute-1')!);
    expect(drogue).not.toBeNull();
    expect(drogue!.shiftX).toBeLessThan(0);
    expect(drogue!.angleRad).toBeGreaterThan(0.1);
    expect(leanOf(assembly, assembly.allParts.find((part) => part.instanceId === 'landing-leg-1')!)).toBeNull();
  });
});
