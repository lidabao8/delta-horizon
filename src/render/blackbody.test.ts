import { describe, expect, it } from 'vitest';
import { blackbodyHue, emittedColor, glowWeight, GLOW_FULL_K, GLOW_START_K } from './blackbody';

describe('hot-object colours (2026-12-12)', () => {
  it('runs red, orange, yellow, white with temperature', () => {
    const [, g800, b800] = blackbodyHue(800);
    const [, g1500, b1500] = blackbodyHue(1500);
    const [, g3000, b3000] = blackbodyHue(3000);
    const [r6600, g6600, b6600] = blackbodyHue(6600);
    expect(g800).toBeLessThan(60);
    expect(b800).toBe(0);
    expect(g1500).toBeGreaterThan(g800);
    expect(b1500).toBe(0);
    expect(g3000).toBeGreaterThan(g1500);
    expect(b3000).toBeGreaterThan(50);
    expect(Math.min(r6600, g6600, b6600)).toBeGreaterThan(240);
  });

  it('glows brighter as it heats', () => {
    expect(emittedColor(1500) >> 16).toBeGreaterThan(emittedColor(850) >> 16);
  });

  it('fades the glow in with no step', () => {
    expect(glowWeight(GLOW_START_K)).toBe(0);
    expect(glowWeight(GLOW_FULL_K)).toBe(1);
    for (let k = GLOW_START_K; k < GLOW_FULL_K; k += 1) expect(glowWeight(k + 1) - glowWeight(k)).toBeLessThan(0.01);
  });
});
