import { describe, expect, it } from 'vitest';
import { GALLERY_SCENARIOS, scenarioById } from './galleryScenarios';

describe('3D gallery scenarios', () => {
  it('has unique ids and falls back to the plain view', () => {
    const ids = GALLERY_SCENARIOS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(scenarioById('nope').id).toBe('studio');
    expect(scenarioById('moon').name).toContain('Lumen');
  });

  it('keeps the heat and the plume in their own moments', () => {
    for (const s of GALLERY_SCENARIOS) {
      expect(s.heat).toBeGreaterThanOrEqual(0);
      expect(s.heat).toBeLessThanOrEqual(1);
      if (s.engineLight) expect(s.plume).not.toBeNull();
      if (s.sky) for (const c of s.sky) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
