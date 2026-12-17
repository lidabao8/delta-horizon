import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { PALETTE, mixColor } from '../palette';
import { drawPlume, plumeColors, spoolEffect } from './plume';

function fakeGraphics(): { g: Graphics; readonly fills: number[]; readonly cleared: number } {
  const state = { fills: [] as number[], cleared: 0 };
  const record = {
    fill(style: { color: number; alpha: number }) {
      state.fills.push(style.color);
      return record;
    },
  };
  const g = {
    clear() {
      state.cleared += 1;
      return g;
    },
    poly() {
      return record;
    },
    ellipse() {
      return record;
    },
  } as unknown as Graphics;
  return {
    g,
    get fills() {
      return state.fills;
    },
    get cleared() {
      return state.cleared;
    },
  };
}

describe('exhaust plumes', () => {
  it('returns chemical orange-yellow colors by default and blue-white colors for fusion', () => {
    expect(plumeColors()).toEqual({ outer: PALETTE.plumeOuter, core: PALETTE.plumeCore, throat: 0xffffff });
    const fusion = plumeColors(true);
    expect(fusion.outer).not.toBe(PALETTE.plumeOuter);
    expect(fusion.core).not.toBe(PALETTE.plumeCore);
    expect(fusion.throat).toBe(0xffffff);
  });

  it('draws chemical plumes with palette flame colors and fusion plumes with blue-white colors', () => {
    const base = { output: 1, vacuum: 1, nozzleWidthM: 2, timeS: 0, clearanceM: Infinity, flicker: false };

    const chem = fakeGraphics();
    drawPlume(chem.g, base);
    expect(chem.fills).toContain(PALETTE.plumeOuter);
    expect(chem.fills).toContain(PALETTE.plumeCore);

    const fusion = fakeGraphics();
    drawPlume(fusion.g, { ...base, fusion: true });
    const expected = plumeColors(true);
    expect(fusion.fills).toContain(expected.outer);
    expect(fusion.fills).toContain(expected.core);
    expect(fusion.fills).toContain(expected.throat);
    expect(fusion.fills).not.toContain(PALETTE.plumeOuter);
  });

  it('starts a spooling fusion plume violet, with no rings, and turns blue-white at full power (2026-12-12)', () => {
    expect(plumeColors(true, 1)).toEqual(plumeColors(true));
    expect(plumeColors(true, 0).outer).not.toBe(plumeColors(true).outer);
    expect(plumeColors(false, 0)).toEqual(plumeColors());
    expect(spoolEffect({ fusion: true, spool: 0.25 })).toBeCloseTo(0.75, 9);
    expect(spoolEffect({ fusion: true, spool: 1 })).toBe(0);
    expect(spoolEffect({ fusion: true })).toBe(0);
    expect(spoolEffect({ spool: 0 })).toBe(0);

    const base = { output: 0.2, vacuum: 1, nozzleWidthM: 2, timeS: 0.1, clearanceM: Infinity, flicker: false, fusion: true };
    const spooling = fakeGraphics();
    drawPlume(spooling.g, { ...base, spool: 0.2 });
    const full = fakeGraphics();
    drawPlume(full.g, { ...base, spool: 1 });
    // No shockwave rings while spooling (the user, 2026-12-12): the same flame shapes as at full power, only in other colors.
    expect(spooling.fills.length).toBe(full.fills.length);
    expect(spooling.fills).toContain(plumeColors(true, 0.2).outer);
  });

  it('mixes colors channel by channel', () => {
    expect(mixColor(0x000000, 0xffffff, 0)).toBe(0x000000);
    expect(mixColor(0x000000, 0xffffff, 1)).toBe(0xffffff);
    expect(mixColor(0xff0000, 0x0000ff, 0.5)).toBe(0x800080);
  });
});

describe('the beam-core drive (2026-12-17)', () => {
  it('draws a white exhaust at full power, and spools from the same violet as the fusion drives', () => {
    const full = plumeColors(true, 1, false, true);
    expect(full.core).toBe(0xffffff);
    expect(full.throat).toBe(0xffffff);
    expect(full.outer).not.toBe(plumeColors(true, 1).outer);
    expect(plumeColors(true, 0, false, true)).toEqual(plumeColors(true, 0));
  });
});
