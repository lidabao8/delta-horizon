import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { vesselKinematics } from '../world/kinematics';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 26 (2026-12-13): "landed" is only a label over continuing physics, as in KSP. A landed vessel near the player keeps
 * its live position `r` and velocity `v` (around the body's center, like a flying one), so saving and loading changes nothing about
 * its physics. Both are optional: a landed vessel pinned to the ground (in rails warp, out of physics range, on the pad, or from a
 * version 25 save) has neither, and stands exactly where version 25 put it.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 26', () => {
  it('is the current format or older', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(26);
  });

  it('loads a version 25 save with its landed vessel pinned exactly where version 25 put it, and saves it unchanged but for the version', () => {
    const raw = fixture('save-v25-landed.json') as { world: { vessels: unknown[] } };
    const loaded = deserializeSave(raw, catalog, 'v25');
    const vessel = loaded.world.vessels[0]!;
    expect(vessel.motion).toEqual({ kind: 'landed', longitudeRad: expect.any(Number), tiltRad: 0.12, heightM: 2.5 });
    // Where the version 25 code placed it, recorded with that code.
    const { r, angleRad } = vesselKinematics(vessel, loaded.world.timeS, sim);
    expect(r.x).toBeCloseTo(-172002.91368316603, 6);
    expect(r.y).toBeCloseTo(-53205.60608401376, 6);
    expect(angleRad).toBeCloseTo(3.561586656833713, 9);
    const saved = serializeSave(loaded, catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(JSON.parse(JSON.stringify(saved.world.vessels))).toEqual(raw.world.vessels);
  });

  it('keeps a live landed vessel’s position and velocity through a save and load', () => {
    const base = deserializeSave(fixture('save-v25-landed.json'), catalog, 'v25');
    const vessel = base.world.vessels[0]!;
    const motion = {
      ...(vessel.motion as { kind: 'landed'; longitudeRad: number; tiltRad: number; heightM: number }),
      r: { x: -172002.9, y: -53205.6 },
      v: { x: -2.73, y: 8.84 },
    };
    const saved = serializeSave({ ...base, world: { ...base.world, vessels: [{ ...vessel, motion }] } }, catalog);
    const again = deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again');
    expect(again.world.vessels[0]!.motion).toEqual(motion);
    // A live landed vessel is where its physics says, not where the label would put it.
    const { r, v } = vesselKinematics(again.world.vessels[0]!, again.world.timeS, sim);
    expect(r).toEqual(motion.r);
    expect(v).toEqual(motion.v);
  });

  it('refuses a landed position that is not a vector', () => {
    const raw = JSON.parse(JSON.stringify(serializeSave(deserializeSave(fixture('save-v25-landed.json'), catalog, 'v25'), catalog)));
    raw.world.vessels[0].motion.r = 'here';
    expect(() => deserializeSave(raw, catalog, 'bad')).toThrow();
  });
});
