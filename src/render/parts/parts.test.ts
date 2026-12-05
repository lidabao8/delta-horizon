import { describe, expect, it } from 'vitest';
import { testSim } from '../../sim/testing/sim';
import { BELLS, ENGINE_BODIES, engineKind, engineProfile, nozzleExitWidthM, solidHeights, swings } from './engines';
import { lod, tierFor, withTier } from './kit';

const { catalog } = testSim();

describe('the part-art kit (Milestone PA)', () => {
  it('picks the detail tier from the screen scale and gates details by it', () => {
    expect(tierFor(4)).toBe(0);
    expect(tierFor(12)).toBe(1);
    expect(tierFor(80)).toBe(2);
    expect(withTier(0, () => [lod(0), lod(1), lod(2)])).toEqual([true, false, false]);
    expect(withTier(1, () => [lod(1), lod(2)])).toEqual([true, false]);
  });
});

describe('engine forms', () => {
  const engines = catalog.partList.filter((part) => part.engine && !part.retired);

  it('every engine in the game has a form of its own', () => {
    const kinds = engines.map((part) => engineKind(part));
    expect(new Set(kinds).size).toBe(engines.length);
  });

  it('each lit profile runs from the exit to the top without gaps and stays inside the part', () => {
    for (const kind of Object.keys(BELLS) as (keyof typeof BELLS)[]) {
      const pieces = engineProfile(kind);
      expect(pieces[0]!.t0).toBe(0);
      expect(pieces.at(-1)!.t1).toBe(1);
      for (let i = 1; i < pieces.length; i += 1) expect(pieces[i]!.t0, `${kind} piece ${i}`).toBeCloseTo(pieces[i - 1]!.t1, 9);
      for (const piece of pieces) expect(Math.max(piece.r0, piece.r1), kind).toBeLessThanOrEqual(0.5);
      expect(ENGINE_BODIES[kind][0]!.t0, kind).toBeCloseTo(BELLS[kind].joint, 9);
    }
  });

  it('a resized solid motor keeps its nozzle and skirt sized by its diameter, and its catalog size is unchanged', () => {
    const nominal = solidHeights(1, 2);
    expect(nominal.joint).toBeCloseTo(BELLS.solid.joint, 9);
    expect(nominal.skirtTop).toBeCloseTo(ENGINE_BODIES.solid[0]!.t1, 9);
    expect(nominal.ringBottom).toBeCloseTo(ENGINE_BODIES.solid[2]!.t0, 9);
    for (const [d, h] of [[1, 9.5], [4, 1], [0.5, 1], [2, 6]] as const) {
      const pieces = engineProfile('solid', d, h);
      expect(pieces[0]!.t0).toBe(0);
      expect(pieces.at(-1)!.t1).toBe(1);
      for (let i = 1; i < pieces.length; i += 1) expect(pieces[i]!.t0, `${d}×${h} piece ${i}`).toBeCloseTo(pieces[i - 1]!.t1, 9);
      for (const piece of pieces) expect(piece.t1, `${d}×${h}`).toBeGreaterThan(piece.t0);
    }
    expect(solidHeights(1, 9.5).joint * 9.5).toBeCloseTo(0.24, 9);
  });

  it('the silhouettes differ: no two forms share both nozzle exit width and joint height', () => {
    const keys = (Object.keys(BELLS) as (keyof typeof BELLS)[]).map((kind) => `${BELLS[kind].exitHalf}/${BELLS[kind].joint}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('assigns distinct gimbaling fusion forms to Fusion Drive and Fusion Torch', () => {
    const drive = catalog.partList.find((part) => part.id === 'fusion-drive');
    const torch = catalog.partList.find((part) => part.id === 'fusion-torch');
    expect(drive).toBeDefined();
    expect(torch).toBeDefined();
    expect(engineKind(drive!)).toBe('fusion');
    expect(engineKind(torch!)).toBe('torch');
    expect(swings(drive!)).toBe(true);
    expect(swings(torch!)).toBe(true);
    expect(nozzleExitWidthM(torch!, 1)).toBeGreaterThan(nozzleExitWidthM(drive!, 1));
  });
});
