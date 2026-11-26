import { describe, expect, it } from 'vitest';
import { starterRocket } from '../sim/testing/catalog';
import { testSim } from '../sim/testing/sim';
import { assemble } from '../sim/vessel/assemble';
import { designOutlineSvg } from './designCard';

describe('design cards (Milestone UX)', () => {
  it('draw a rectangle for each part but the overlays, taller than wide for the starter rocket', () => {
    const { catalog } = testSim();
    const assembly = assemble(starterRocket(), catalog);
    const svg = designOutlineSvg(assembly);
    expect(svg.match(/<rect /g)).toHaveLength(assembly.allParts.filter((part) => !part.def.overlay).length);
    const [, , width, height] = /viewBox="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg)!.slice(1).map(Number);
    expect(height!).toBeGreaterThan(width! * 3);
  });
});
