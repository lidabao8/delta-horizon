import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { angleDelta } from '../math/angles';
import { vesselKinematics } from '../world/kinematics';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 24 (2026-12-12): a landed vessel keeps the tilt it touched down with (`tiltRad` in its landed motion). A version 23
 * save, where every landed vessel stood upright, loads with no tilt, so its vessels stand exactly as they did.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 24', () => {
  it('was followed by format 25 (landed height, 2026-12-12)', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(25);
  });

  it('loads a version 23 save with its landed vessel upright, as it stood, and saves it unchanged but for the version', () => {
    const raw = fixture('save-v23-landed.json') as { world: { vessels: unknown[] } };
    const loaded = deserializeSave(raw, catalog, 'v23');
    const vessel = loaded.world.vessels[0]!;
    expect(vessel.motion).toEqual({ kind: 'landed', longitudeRad: expect.any(Number) });
    const { r, angleRad } = vesselKinematics(vessel, loaded.world.timeS, sim);
    expect(angleDelta(Math.atan2(r.y, r.x), angleRad)).toBe(0);
    const saved = serializeSave(loaded, catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(JSON.parse(JSON.stringify(saved.world.vessels))).toEqual(raw.world.vessels);
  });

  it('keeps a landed vessel’s tilt through a save and load', () => {
    const base = deserializeSave(fixture('save-v23-landed.json'), catalog, 'v23');
    const vessel = base.world.vessels[0]!;
    const motion = { ...(vessel.motion as { kind: 'landed'; longitudeRad: number }), tiltRad: -0.21 };
    const saved = serializeSave({ ...base, world: { ...base.world, vessels: [{ ...vessel, motion }] } }, catalog);
    const again = deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again');
    expect(again.world.vessels[0]!.motion).toEqual(motion);
    const { r, angleRad } = vesselKinematics(again.world.vessels[0]!, again.world.timeS, sim);
    expect(angleDelta(Math.atan2(r.y, r.x), angleRad)).toBeCloseTo(-0.21, 12);
  });

  it('refuses a tilt that is not a number', () => {
    const raw = JSON.parse(JSON.stringify(serializeSave(deserializeSave(fixture('save-v23-landed.json'), catalog, 'v23'), catalog)));
    raw.world.vessels[0].motion.tiltRad = 'level';
    expect(() => deserializeSave(raw, catalog, 'bad')).toThrow();
  });
});
