import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { PALETTE } from '../palette';
import { drawPlume, plumeColors } from './plume';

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
});
