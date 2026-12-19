import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { getBody } from '../bodies/system';
import { terrainHeightM } from '../bodies/terrain';
import { angleDelta } from '../math/angles';
import { vesselKinematics } from '../world/kinematics';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 25 (2026-12-12): a landed vessel may store `heightM`, the height of its center of mass above the ground under it at
 * the moment it came to rest, so it stays exactly where it stopped (landing is only a status and moves it not at all). It is
 * optional: a version 24 save has none, and its landed vessels stand exactly where they did, worked out as before.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('save format 25', () => {
  it('was followed by format 26 (landed is only a label over live physics, 2026-12-13)', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(26);
  });

  it('loads a version 24 save with its landed vessel exactly where version 24 put it, and saves it unchanged but for the version', () => {
    const raw = fixture('save-v24-landed.json') as { world: { vessels: unknown[] } };
    const loaded = deserializeSave(raw, catalog, 'v24');
    const vessel = loaded.world.vessels[0]!;
    expect(vessel.motion).toEqual({ kind: 'landed', longitudeRad: expect.any(Number), tiltRad: 0.12 });
    // Where the version 24 code placed it, recorded with that code. Re-recorded 2026-12-19 after the KSP-style rebalance: the
    // vessel stands on the same spot, but its heavier engine and tank moved its center of mass about 0.29 m along it.
    const { r, angleRad } = vesselKinematics(vessel, loaded.world.timeS, sim);
    expect(r.x).toBeCloseTo(-172003.0817391451, 6);
    expect(r.y).toBeCloseTo(-53205.65806871583, 6);
    expect(angleRad).toBeCloseTo(3.561586656833713, 9);
    const saved = serializeSave(loaded, catalog);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(JSON.parse(JSON.stringify(saved.world.vessels))).toEqual(raw.world.vessels);
  });

  it('keeps a landed vessel’s height and tilt through a save and load', () => {
    const base = deserializeSave(fixture('save-v24-landed.json'), catalog, 'v24');
    const vessel = base.world.vessels[0]!;
    const motion = { ...(vessel.motion as { kind: 'landed'; longitudeRad: number }), tiltRad: -0.07, heightM: 2.71828 };
    const saved = serializeSave({ ...base, world: { ...base.world, vessels: [{ ...vessel, motion }] } }, catalog);
    const again = deserializeSave(JSON.parse(JSON.stringify(saved)), catalog, 'again');
    expect(again.world.vessels[0]!.motion).toEqual(motion);
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r, angleRad } = vesselKinematics(again.world.vessels[0]!, again.world.timeS, sim);
    expect(Math.hypot(r.x, r.y) - body.radiusM - terrainHeightM(body, motion.longitudeRad)).toBeCloseTo(2.71828, 6);
    expect(angleDelta(Math.atan2(r.y, r.x), angleRad)).toBeCloseTo(-0.07, 12);
  });

  it('refuses a height that is not a number', () => {
    const raw = JSON.parse(JSON.stringify(serializeSave(deserializeSave(fixture('save-v24-landed.json'), catalog, 'v24'), catalog)));
    raw.world.vessels[0].motion.heightM = 'tall';
    expect(() => deserializeSave(raw, catalog, 'bad')).toThrow();
  });
});
