import { describe, expect, it } from 'vitest';
import bodiesJson from '../../data/bodies.json';
import careerJson from '../../data/career.json';
import partsJson from '../../data/parts.json';
import techJson from '../../data/tech.json';
import tuningJson from '../../data/tuning.json';
import { loadCatalog } from '../sim/data/catalog';
import { createSimContext } from '../sim/world/context';
import { getBody } from '../sim/bodies/system';
import { terrainHeightM } from '../sim/bodies/terrain';
import { groundHeightM, stripIndices, stripSpec, stripVertices } from './groundStrip';

const catalog = loadCatalog({ parts: partsJson, bodies: bodiesJson, tuning: tuningJson, career: careerJson, tech: techJson });
const sim = createSimContext(catalog);
const cradle = getBody(sim.bodies, 'cradle');

describe('3D ground strip', () => {
  it('is the sim terrain exactly in the plane', () => {
    for (const lon of [0.3, 1.1, 2.9]) expect(groundHeightM(cradle, lon, 0)).toBe(terrainHeightM(cradle, lon));
  });

  it('puts its middle row on the sim ground, relative to the focus', () => {
    const rot = 0.7;
    const focus = { x: Math.cos(2.2) * 640300, y: Math.sin(2.2) * 640300 };
    const spec = stripSpec(500, cradle.radiusM);
    const { positions } = stripVertices(cradle, rot, focus, spec);
    const mid = (spec.across - 1) / 2;
    for (const i of [0, 37, 110, 219]) {
      const k = (mid * spec.along + i) * 3;
      const x = positions[k]! + focus.x;
      const y = positions[k + 1]! + focus.y;
      expect(positions[k + 2]).toBe(0);
      const lon = Math.atan2(y, x) - rot;
      expect(Math.hypot(x, y)).toBeCloseTo(cradle.radiusM + terrainHeightM(cradle, lon), 1);
    }
  });

  it('makes two triangles per cell', () => {
    const spec = stripSpec(500, cradle.radiusM, 5, 3);
    expect(stripIndices(spec).length).toBe(4 * 2 * 6);
  });
});
