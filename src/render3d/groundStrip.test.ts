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
import { groundHeightM, stripCentreLon, stripIndices, stripSpec, stripVertices } from './groundStrip';

const catalog = loadCatalog({ parts: partsJson, bodies: bodiesJson, tuning: tuningJson, career: careerJson, tech: techJson });
const sim = createSimContext(catalog);
const cradle = getBody(sim.bodies, 'cradle');

describe('3D ground strip', () => {
  it('is the sim terrain exactly in the plane', () => {
    for (const lon of [0.3, 1.1, 2.9]) expect(groundHeightM(cradle, lon, 0)).toBe(terrainHeightM(cradle, lon));
  });

  it('puts its middle row on the sim ground, in the body frame around its anchor', () => {
    const spec = stripSpec(500, cradle.radiusM);
    const centre = stripCentreLon(spec, 2.2);
    const { positions, anchor } = stripVertices(cradle, centre, spec);
    const mid = (spec.across - 1) / 2;
    for (const i of [0, 37, 110, 159]) {
      const k = (mid * spec.along + i) * 3;
      const x = positions[k]! + anchor.x;
      const y = positions[k + 1]! + anchor.y;
      expect(positions[k + 2]).toBe(0);
      const lon = Math.atan2(y, x);
      expect(Math.hypot(x, y)).toBeCloseTo(cradle.radiusM + terrainHeightM(cradle, lon), 1);
    }
  });

  it('keeps its span and centre while the focus moves a little', () => {
    const a = stripSpec(500, cradle.radiusM);
    const b = stripSpec(520, cradle.radiusM);
    expect(b.halfAlongRad).toBe(a.halfAlongRad);
    expect(stripCentreLon(a, 1.0)).toBe(stripCentreLon(a, 1.0 + 1e-7));
  });

  it('makes two triangles per cell', () => {
    const spec = stripSpec(500, cradle.radiusM, 5, 3);
    expect(stripIndices(spec).length).toBe(4 * 2 * 6);
  });
});
