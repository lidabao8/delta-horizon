import { describe, expect, it } from 'vitest';
import { testSim } from '../../sim/testing/sim';
import { BELLS, bellHalfWidth, engineKind } from './engineGraphic';

const { catalog } = testSim();

describe('engine forms', () => {
  it('give every engine in the catalog its own look, by kind', () => {
    const kinds = Object.fromEntries(['engine-a', 'engine-g', 'engine-v', 'engine-l', 'solid-motor'].map((id) => [id, engineKind(catalog.parts[id]!)]));
    expect(kinds).toEqual({ 'engine-a': 'standard', 'engine-g': 'gimbal', 'engine-v': 'vacuum', 'engine-l': 'lander', 'solid-motor': 'solid' });
  });

  it('have different silhouettes: no two bells share a width profile', () => {
    const profiles = (Object.keys(BELLS) as (keyof typeof BELLS)[]).map((kind) => [0, 0.25, 0.5, 0.75, 1].map((t) => bellHalfWidth(kind, 1, t).toFixed(3)).join());
    expect(new Set(profiles).size).toBe(profiles.length);
  });

  it('flare from the joint to the exit: narrow at the joint, widest at the exit', () => {
    for (const kind of Object.keys(BELLS) as (keyof typeof BELLS)[]) {
      expect(bellHalfWidth(kind, 1, 1)).toBeCloseTo(BELLS[kind].topHalf, 9);
      expect(bellHalfWidth(kind, 1, 0)).toBeCloseTo(BELLS[kind].exitHalf, 9);
    }
  });
});
